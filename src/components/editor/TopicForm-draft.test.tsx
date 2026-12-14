import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { GenerateError } from '../../contexts/map/domain/errors';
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

function editor() {
  const source = new FakeAiSource();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  render(
    <EditorSession map={NEW_MAP} repository={new RecordingRepository()} generateSource={source}>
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
