import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { heldResult } from '../../../tests/support/map-library';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { GenerateError } from '../../contexts/map/domain/errors';
import type { AiStatus } from '../../contexts/map/domain/generate-source';
import type { TreeOp } from '../../contexts/map/domain/tree-op';
import type { MindMap } from '../../contexts/map/domain/types';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// Task 6.5 (design D9; fixture #681): the topic form's draft lives in the editor store, so
// 撤销并重试 can fill it, and the notice's 撤销并重试 button reaches the store through EditorView.
// Rendered through EditorSession and EditorView over a real store and the fake source.

failOnConsoleNoise();
afterEach(cleanup);

const TOPIC = '学习 TypeScript';
const NEW_MAP: MindMap = { ...mapOf(node('r', [], { text: '中心主题' })), title: '新导图' };
const child = (parentId: string, id: string): TreeOp => ({
  op: 'add_children',
  parentId,
  children: [{ id, text: id }],
});

function editor(map: MindMap = NEW_MAP, aiStatus?: AiStatus) {
  const source = new FakeAiSource();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  render(
    <EditorSession
      map={map}
      repository={new RecordingRepository()}
      generateSource={source}
      {...(aiStatus && { aiStatus })}
    >
      <Probe />
      <EditorView />
    </EditorSession>,
  );
  return { source, state: () => store.getState() };
}

function topicInput(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('textbox', { name: '主题' });
}

describe('the topic draft', () => {
  it('shows a draft the store receives after the form mounted', () => {
    const { state } = editor();
    expect(topicInput().value).toBe('');
    act(() => {
      state().setTopicDraft(TOPIC);
    });
    expect(topicInput().value).toBe(TOPIC);
  });

  it('writes what the user types to the store', () => {
    const { state } = editor();
    fireEvent.change(topicInput(), { target: { value: '读书笔记' } });
    expect(state().topicDraft).toBe('读书笔记');
    expect(topicInput().value).toBe('读书笔记');
  });

  it('is filled by 撤销并重试 in the notice after a generation failed past its first op', async () => {
    const { source, state } = editor();
    // Started through the store, so the form never held the topic.
    let done!: Promise<void>;
    act(() => {
      done = state().generate(TOPIC);
    });
    await act(async () => {
      await source.run(0).push(child('r', 'a'));
      await source.run(0).push(child('a', 'b'));
      source.run(0).fail(new GenerateError('provider-error'));
      await done;
    });
    expect(screen.queryByRole('textbox', { name: '主题' })).toBeNull();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('生成中断：AI 服务出错，请稍后重试');
    fireEvent.click(screen.getByRole('button', { name: '撤销并重试' }));
    expect(topicInput().value).toBe(TOPIC);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(state().map?.roots).toStrictEqual(NEW_MAP.roots);
    expect(state().map?.title).toBe('新导图');
    expect(source.runs).toHaveLength(1);
  });
});

describe('empty canvas guide', () => {
  const manual = '按 Tab 给根节点添加子节点，手动搭建';
  const heading = () => screen.queryByRole('heading', { name: '开始方式', level: 2 });

  function expectGuide(available: boolean) {
    const guide = screen.getByRole('heading', { name: '开始方式', level: 2 }).closest('section');
    if (!guide) throw Error('missing guide');
    const lines = within(guide).getAllByRole('listitem');
    expect(lines.map((line) => line.textContent)).toEqual(
      available ? ['输入主题，AI 生成导图骨架', '粘贴文本，AI 提炼成导图', manual] : [manual],
    );
    expect(guide.querySelectorAll('button, input, select, textarea, [role="button"]')).toHaveLength(
      0,
    );
    expect(within(guide).queryByText('AI 未配置')).toBeNull();
    expect(within(guide).queryAllByRole('link')).toHaveLength(available ? 0 : 1);
    if (!available) {
      const link = within(guide).getByRole('link', { name: '去模型设置' });
      expect(link.getAttribute('href')).toBe('/settings');
      expect(
        link.compareDocumentPosition(within(guide).getByText(manual)) &
          Node.DOCUMENT_POSITION_PRECEDING,
      ).toBeTruthy();
      expect(screen.getAllByText('AI 未配置')).toHaveLength(1);
    }
  }

  it('changes both modes to manual guidance when the pending status reports unavailable', async () => {
    const answer = heldResult<boolean>();
    editor(NEW_MAP, { read: () => answer.promise });
    expectGuide(true);
    fireEvent.click(screen.getByRole('radio', { name: '粘贴文本' }));
    expectGuide(true);
    await act(async () => {
      answer.resolve(false);
      await answer.promise;
    });
    expectGuide(false);
  });

  function beginGeneration() {
    const { state, source } = editor();
    let done!: Promise<void>;
    act(() => {
      done = state().generate(TOPIC);
    });
    expectGuide(true);
    expect(state().generating).toBe(true);
    return { state, run: source.run(0), done };
  }

  it('switches immediately on an unavailable generation, even without a status answer', async () => {
    const { run, done } = beginGeneration();
    await act(async () => {
      run.fail(new GenerateError('ai-unavailable'));
      await done;
    });
    expectGuide(false);
  });

  it('stays pending until the first op and comes back with the form after undo', async () => {
    const { state, run, done } = beginGeneration();
    await act(() => run.push(child('r', 'a')));
    expect(heading()).toBeNull();
    await act(async () => {
      run.finish();
      await done;
    });
    act(() => {
      state().undo();
    });
    expect(topicInput()).toBeTruthy();
    expectGuide(true);
  });

  it.each([
    ['a child', mapOf(node('r', [node('c')]))],
    ['a floating root', mapOf(node('r'), node('f', [], { position: { x: 300, y: 40 } }))],
  ])('stays hidden on a map with %s and reappears on loading an empty one', (_, map) => {
    const { state } = editor(map);
    expect(heading()).toBeNull();
    act(() => {
      state().load(NEW_MAP);
    });
    expectGuide(true);
  });
});
