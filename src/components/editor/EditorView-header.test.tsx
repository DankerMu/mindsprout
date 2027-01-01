import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeAiSource, type FakeRun } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// Task 6.4 (design D9, spec editor-chrome): the header's order, the reserved AI status place for
// every session kind and when idle, and the title's accessible name. The root has no children, so
// a Generate is admitted as well as a Grow, an Import and a Chat on it.

failOnConsoleNoise();

const LONG_TITLE = '一二三四五六七八九十'.repeat(20);

function setup(title = '标题A') {
  const source = new FakeAiSource();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return <span data-testid="header-content">会话内容</span>;
  }
  render(
    <EditorSession
      map={{ ...mapOf(node('r', [], { text: '根' })), title }}
      repository={new RecordingRepository()}
      generateSource={source}
    >
      <EditorView header={<Probe />} />
    </EditorSession>,
  );
  return { source, state: () => store.getState() };
}

const header = () => screen.getByRole('banner');
const aiStatus = () => within(header()).getByTestId('ai-status');

type Start = (
  state: EditorState,
  source: FakeAiSource,
) => { done: Promise<void>; run: () => FakeRun<unknown> };

const SESSIONS: { kind: string; start: Start }[] = [
  {
    kind: 'Generate',
    start: (state, source) => ({ done: state.generate('主题'), run: () => source.run(0) }),
  },
  {
    kind: 'Grow',
    start: (state, source) => ({ done: state.grow('expand', 'r'), run: () => source.growRun(0) }),
  },
  {
    kind: 'Import',
    start: (state, source) => ({
      done: state.importText('第一段', 'node', 'r'),
      run: () => source.importRun(0),
    }),
  },
  {
    kind: 'Chat',
    start: (state, source) => {
      state.setChatDraft('加一个');
      return { done: state.sendChat(), run: () => source.chatRun(0) };
    },
  },
];

function expectIdle(): void {
  expect(aiStatus().textContent).toBe('');
  expect(aiStatus().childElementCount).toBe(0);
  expect(screen.queryByRole('button', { name: '停止生成' })).toBeNull();
}

describe('EditorView header', () => {
  it('holds back link, title, save status, AI status, 导出, 版本, 视图与操作, 对话 and then the header content', () => {
    setup();
    const children = [...header().children];
    expect(children).toStrictEqual([
      within(header()).getByRole('link', { name: '返回导图列表' }),
      within(header()).getByTestId('editor-title'),
      within(header()).getByTestId('save-status'),
      aiStatus(),
      within(header()).getByRole('button', { name: '导出' }),
      within(header()).getByRole('button', { name: '版本' }),
      within(header()).getByRole('button', { name: '视图与操作' }),
      within(header()).getByRole('button', { name: '对话' }),
      within(header()).getByTestId('header-content'),
    ]);
    const saveStatus = within(header()).getByTestId('save-status');
    expect(saveStatus.textContent).toBe('已保存');
    expect(within(saveStatus).queryByRole('button')).toBeNull();
    expect(saveStatus.getAttribute('role')).toBeNull();
  });

  it('treats an unavailable versions port as a failed read', async () => {
    setup();
    fireEvent.click(within(header()).getByRole('button', { name: '版本' }));
    expect(await screen.findByText('读取版本失败')).toBeTruthy();
  });

  it('keeps the AI status place present and empty while no session runs', () => {
    setup();
    expectIdle();
  });

  it.each(SESSIONS)('shows AI 正在生成… and 停止生成 during a $kind session', async ({ start }) => {
    const { source, state } = setup();
    const versions = within(header()).getByRole<HTMLButtonElement>('button', { name: '版本' });
    const view = within(header()).getByRole<HTMLButtonElement>('button', { name: '视图与操作' });
    let session!: ReturnType<Start>;
    act(() => {
      session = start(state(), source);
      versions.click(); // The store is already busy before React disables the button.
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    const trigger = () => within(header()).getByRole<HTMLButtonElement>('button', { name: '导出' });
    expect(versions.disabled).toBe(true);
    expect(view.disabled).toBe(true);
    expect(trigger().disabled).toBe(true);
    expect(state().generating).toBe(true);
    expect(within(aiStatus()).getByText('AI 正在生成…').tagName).not.toBe('BUTTON');
    const stop = within(aiStatus()).getByRole('button', { name: '停止生成' });
    expect(stop.textContent).toBe('停止生成');
    expect(stop.contains(within(aiStatus()).getByText('AI 正在生成…'))).toBe(false);

    await act(async () => {
      session.run().finish();
      await session.done;
    });
    expect(trigger().disabled).toBe(false);
    expect(versions.disabled).toBe(false);
    expect(view.disabled).toBe(false);
    expect(state().generating).toBe(false);
    expectIdle();
  });

  it('names the title heading by the full 200-character title and offers it on hover', () => {
    setup(LONG_TITLE);
    expect(LONG_TITLE).toHaveLength(200);
    const title = within(header()).getByRole('heading', { name: LONG_TITLE });
    expect(title).toBe(within(header()).getByTestId('editor-title'));
    expect(title.textContent).toBe(LONG_TITLE);
    expect(title.getAttribute('title')).toBe(LONG_TITLE);
    expect(title.tabIndex).toBe(-1);
  });
});
