import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeChatHistory } from '../../../tests/support/chat-history';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { systemScheme } from '../../../tests/support/system-scheme';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { GenerateError } from '../../contexts/map/domain/errors';
import { DropdownMenuItem } from '../ui/dropdown-menu';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// chat-panel "Where the notice shows", "The notice inside the panel" and "Two exceptions" (task
// 8.3, design D7, fixture #696 Revision 1): a chat failure that happens while the panel is open is
// an alert above the message input, docked and in the drawer below 640 px, never an editor notice.
// The editor notice is the alert with a data-level; the panel's has none. jsdom's click moves no
// focus, so a test focuses the clicked control first where the browser would.

failOnConsoleNoise();
afterEach(() => {
  vi.unstubAllGlobals();
});

const MAP = { ...mapOf(node('r', [node('a')])), title: '对话失败' };
const REFUSED = '对话失败：AI 拒绝了这个请求，请换个说法';

function setup(narrow = false) {
  systemScheme('light', narrow);
  const source = new FakeAiSource();
  const history = new FakeChatHistory();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  render(
    <EditorSession
      map={MAP}
      repository={new RecordingRepository()}
      generateSource={source}
      chatHistory={history}
    >
      <EditorView
        header={<Probe />}
        overflowItems={<DropdownMenuItem>模型设置</DropdownMenuItem>}
      />
    </EditorSession>,
  );
  return { source, history, state: () => store.getState() };
}

// The docked panel or, below 640 px, the drawer: both are named 对话.
const holder = () =>
  screen.queryByRole('complementary', { name: '对话' }) ??
  screen.getByRole('dialog', { name: '对话' });
const inHolder = () => within(holder());
const message = () => inHolder().getByRole<HTMLTextAreaElement>('textbox', { name: '对话消息' });
const panelAlert = () => inHolder().queryByRole('alert');
const dismiss = () => within(holder()).getByRole('button', { name: '关闭提示' });
const editorNotices = () => document.querySelectorAll('[role="alert"][data-level]');
const toggle = () => screen.getByRole('button', { name: '对话' });

async function during(step: () => Promise<void> | void): Promise<void> {
  await act(async () => {
    await step();
  });
}

async function openDocked(history: FakeChatHistory): Promise<void> {
  fireEvent.click(toggle());
  await during(() => {
    history.listCall(0).resolve([]);
  });
}

async function openDrawer(history: FakeChatHistory): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: '更多' }));
  const menu = await screen.findByRole('menu', { name: '更多' });
  fireEvent.click(within(menu).getByRole('menuitem', { name: '对话' }));
  await during(() => {
    history.listCall(0).resolve([]);
  });
  await waitFor(() => {
    expect(holder().contains(document.activeElement)).toBe(true);
  });
}

async function failChat(source: FakeAiSource, error: GenerateError, run = 0): Promise<void> {
  fireEvent.change(message(), { target: { value: '问' } });
  fireEvent.click(inHolder().getByRole('button', { name: '发送' }));
  await during(() => {
    source.chatRun(run).fail(error);
  });
}

// The alert holds the text and its own 关闭提示, sits before the message input and is no editor
// notice.
function expectShown(text: string): void {
  const alert = panelAlert();
  expect(alert?.textContent).toContain(text);
  expect(alert?.hasAttribute('data-level')).toBe(false);
  expect(alert?.contains(dismiss())).toBe(true);
  expect(alert?.compareDocumentPosition(message()) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(editorNotices()).toHaveLength(0);
}

describe('a chat failure with the panel docked and open', () => {
  it('shows above the message input and raises no editor notice', async () => {
    const { source, history } = setup();
    await openDocked(history);
    await failChat(source, new GenerateError('refused'));
    expectShown(REFUSED);
    expect(message().value).toBe('问');
  });

  it('关闭提示 removes it and moves focus to the message input', async () => {
    const { source, history, state } = setup();
    await openDocked(history);
    await failChat(source, new GenerateError('refused'));
    dismiss().focus();
    fireEvent.click(dismiss());
    expect(panelAlert()).toBeNull();
    expect(state().chatPanelNotice).toBeNull();
    expect(document.activeElement).toBe(message());
  });

  it('关闭提示 moves focus to 关闭对话 while a session disables the input', async () => {
    const { source, history, state } = setup();
    await openDocked(history);
    await failChat(source, new GenerateError('refused'));
    await during(() => {
      void state().grow('expand', 'a');
    });
    expect(message().disabled).toBe(true);
    dismiss().focus();
    fireEvent.click(dismiss());
    expect(panelAlert()).toBeNull();
    expect(document.activeElement).toBe(inHolder().getByRole('button', { name: '关闭对话' }));
    await during(() => {
      source.growRun(0).finish();
    });
  });

  it('stays across closing and reopening the panel', async () => {
    const { source, history } = setup();
    await openDocked(history);
    await failChat(source, new GenerateError('refused'));
    fireEvent.click(toggle());
    expect(editorNotices()).toHaveLength(0);
    fireEvent.click(toggle());
    expectShown(REFUSED);
  });

  it('is replaced by a newer failure and cleared when the next message is sent', async () => {
    const { source, history } = setup();
    await openDocked(history);
    await failChat(source, new GenerateError('refused'));
    await failChat(source, new GenerateError('too-large'), 1);
    expectShown('对话失败：导图太大，无法发送给 AI');
    expect(inHolder().queryByText(REFUSED)).toBeNull();
    fireEvent.change(message(), { target: { value: '你好' } });
    fireEvent.click(inHolder().getByRole('button', { name: '发送' }));
    await during(() => Promise.resolve());
    expect(panelAlert()).toBeNull();
    await during(() => source.chatRun(2).pushEvent({ type: 'text', delta: '好' }));
    expect(panelAlert()).toBeNull();
    await during(() => {
      source.chatRun(2).finish();
    });
  });

  it('shows session expiry as the editor notice and nothing in the panel', async () => {
    const { source, history } = setup();
    await openDocked(history);
    await failChat(source, new GenerateError('unauthenticated'));
    expect(panelAlert()).toBeNull();
    expect(editorNotices()).toHaveLength(1);
    expect(editorNotices()[0]?.textContent).toContain('登录已过期，请在新标签页重新登录后继续编辑');
  });
});

describe('a chat failure in the drawer below 640 px', () => {
  it('shows above the message input, and 关闭提示 leaves focus in the input', async () => {
    const { source, history } = setup(true);
    await openDrawer(history);
    await failChat(source, new GenerateError('refused'));
    expectShown(REFUSED);
    dismiss().focus();
    fireEvent.click(dismiss());
    expect(panelAlert()).toBeNull();
    expect(document.activeElement).toBe(message());
  });
});
