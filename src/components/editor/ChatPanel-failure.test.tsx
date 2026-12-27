import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeChatHistory } from '../../../tests/support/chat-history';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { heldResult } from '../../../tests/support/map-library';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { systemScheme } from '../../../tests/support/system-scheme';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { GenerateError, StorageUnauthorizedError } from '../../contexts/map/domain/errors';
import type { AiStatus } from '../../contexts/map/domain/generate-source';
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

function setup(narrow = false, aiStatus?: AiStatus) {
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
      {...(aiStatus && { aiStatus })}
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

const divider = { id: '71', kind: 'summary', createdAt: '2026-12-01T08:00:00.000Z' } as const;

const turn = (id: string) =>
  ({
    id,
    kind: 'turn',
    userText: id,
    assistantText: '好的',
    status: 'completed',
    changes: { added: 0, updated: 0, deleted: 0, moved: 0 },
    createdAt: divider.createdAt,
  }) as const;

describe('empty chat guide', () => {
  const examples = [
    '总结这张导图的要点',
    '这张导图还缺哪些方面？',
    '把选中的节点展开成三个子节点',
  ] as const;
  const label = '可以这样问：';

  function expectHidden() {
    expect(inHolder().queryByText(label)).toBeNull();
    for (const name of examples) expect(inHolder().queryByRole('button', { name })).toBeNull();
  }

  function expectExamples(disabled = false) {
    const group = inHolder().getByRole('group', { name: label });
    expect(within(group).getByText(label)).toBeTruthy();
    const buttons = within(group).getAllByRole<HTMLButtonElement>('button');
    expect(buttons.map((button) => button.textContent)).toStrictEqual(examples);
    expect(group.querySelectorAll('button, a, input, select, textarea, [tabindex]')).toHaveLength(
      3,
    );
    expect(message().disabled).toBe(disabled);
    for (const button of buttons) expect(button.disabled).toBe(disabled);
  }

  it('fills the empty input or replaces the draft, focusing the input without sending', async () => {
    const { history, source } = setup();
    await openDocked(history);
    for (const name of [examples[1], examples[0], examples[2]]) {
      if (message().value !== '') fireEvent.change(message(), { target: { value: '草稿' } });
      const button = inHolder().getByRole('button', { name });
      button.focus();
      fireEvent.click(button);
      await during(() => Promise.resolve());
      expect(message().value).toBe(name);
      expect(document.activeElement).toBe(message());
      expect(source.chatRuns).toHaveLength(0);
      expectExamples();
    }
  });

  it('waits for a successful read and returns when the first turn fails before any reply', async () => {
    const { history, source } = setup();
    fireEvent.click(toggle());
    expectHidden();
    await during(() => {
      history.listCall(0).reject(new TypeError('network'));
    });
    expectHidden();
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    await during(() => {
      history.listCall(1).resolve([]);
    });
    expectExamples();
    fireEvent.change(message(), { target: { value: 'mock:refused' } });
    fireEvent.click(inHolder().getByRole('button', { name: '发送' }));
    expectHidden();
    await during(() => {
      source.chatRun(0).fail(new GenerateError('refused'));
    });
    expect(inHolder().queryAllByRole('listitem')).toHaveLength(0);
    expect(message().value).toBe('mock:refused');
    expectExamples();
    await failChat(source, new GenerateError('ai-unavailable'), 1);
    expect(inHolder().getByText('AI 未配置')).toBeTruthy();
    expectHidden();
  });

  it('disappears on a negative status answer even without a chat request', async () => {
    const status = heldResult<boolean>();
    const { history, source } = setup(false, { read: () => status.promise });
    await openDocked(history);
    expectExamples();
    await during(() => {
      status.resolve(false);
    });
    expect(inHolder().getByText('AI 未配置')).toBeTruthy();
    expectHidden();
    expect(source.chatRuns).toHaveLength(0);
  });

  it('disables each example together with the input during Grow', async () => {
    const { history, source, state } = setup();
    await during(() => {
      void state().grow('expand', 'a');
    });
    await openDocked(history);
    expectExamples(true);
    await during(() => {
      source.growRun(0).finish();
    });
    expectExamples();
  });

  it.each([[turn('1'), turn('2')], [divider]].map((entries) => ({ entries })))(
    'replaces stored entries with the guide only after clearing: $entries.0.kind',
    async ({ entries }) => {
      const { history, state } = setup();
      fireEvent.click(toggle());
      await during(() => {
        history.listCall(0).resolve(entries);
      });
      expectHidden();
      await during(() => {
        void state().clearChat();
      });
      expectHidden();
      await during(() => {
        history.clearCall(0).resolve();
      });
      expectExamples();
    },
  );

  it('stays hidden after a turn settles and returns on a successful clear', async () => {
    const { history, source } = setup();
    await openDocked(history);
    fireEvent.click(inHolder().getByRole('button', { name: examples[0] }));
    fireEvent.click(inHolder().getByRole('button', { name: '发送' }));
    await during(() => {
      void source.chatRun(0).pushEvent({ type: 'changes', changes: turn('1').changes });
      source.chatRun(0).finish();
    });
    expect(inHolder().queryAllByRole('listitem')).toHaveLength(1);
    expectHidden();
    fireEvent.click(inHolder().getByRole('button', { name: '清空对话' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '清空' }));
    await during(() => {
      history.clearCall(0).resolve();
    });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expectExamples();
  });
});

describe('加载更早', () => {
  const error = '读取更早的对话失败，请重试';
  const older = (name = '加载更早') => inHolder().getByRole<HTMLButtonElement>('button', { name });
  async function openPaged() {
    const context = setup();
    fireEvent.click(toggle());
    expect(inHolder().queryByText('加载更早')).toBeNull();
    await during(() => {
      context.history.listCall(0).resolve([divider, turn('72')], true);
    });
    return context;
  }

  async function failedRead() {
    const context = await openPaged();
    fireEvent.click(older());
    await during(() => {
      context.history.listCall(1).reject(new Error());
    });
    expect(inHolder().getByText(error)).toBeTruthy();
    return context;
  }

  it('hands focus to the history before reading and keeps it there through failure and retry', async () => {
    const { history } = await openPaged();
    const list = inHolder().getByRole('list', { name: '对话记录' });
    const focus = vi.spyOn(list, 'focus');
    const readsAtFocus: number[] = [];
    list.addEventListener('focus', () => readsAtFocus.push(history.lists.length));
    const button = older();
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(list);
    expect(list.getAttribute('tabindex')).toBe('-1');
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    expect(older('正在加载…').disabled).toBe(true);
    await during(() => {
      history.listCall(1).reject(new Error());
    });
    expect(document.activeElement).toBe(list);
    expect(older().disabled).toBe(false);
    older().focus();
    fireEvent.click(older());
    expect(readsAtFocus).toEqual([1, 2]);
    expect(history.lists.map((call) => call.before)).toEqual([undefined, '71', '71']);
    await during(() => {
      history.listCall(2).resolve([turn('1')]);
    });
    expect(inHolder().queryByText(/加载更早|正在加载…/)).toBeNull();
    expect(document.activeElement).toBe(list);
    expect(list.hasAttribute('tabindex')).toBe(false);
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it('never takes focus from another control on activation or response', async () => {
    const { history } = await openPaged();
    toggle().focus();
    fireEvent.click(older());
    expect(document.activeElement).toBe(toggle());
    await during(() => {
      history.listCall(1).resolve([turn('21')], true);
    });
    expect(document.activeElement).toBe(toggle());
    older().focus();
    fireEvent.click(older());
    expect(document.activeElement).toBe(inHolder().getByRole('list', { name: '对话记录' }));
    message().focus();
    await during(() => {
      history.listCall(2).resolve([turn('1')]);
    });
    expect(document.activeElement).toBe(message());
  });

  it('reads once before the oldest divider during Grow and disappears on the last page', async () => {
    const { history, source, state } = await openPaged();
    const marker = inHolder().getByText('以上对话已总结');
    expect(older().compareDocumentPosition(marker)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await during(() => {
      void state().grow('expand', 'a');
    });
    expect(older().disabled).toBe(false);
    fireEvent.click(older());
    const busy = older('正在加载…');
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(history.lists.map((call) => call.before)).toEqual([undefined, '71']);
    await during(() => {
      history.listCall(1).resolve([turn('21')], true);
    });
    expect(older().disabled).toBe(false);
    fireEvent.click(older());
    expect(history.listCall(2).before).toBe('21');
    await during(() => {
      history.listCall(2).resolve([turn('1')]);
    });
    expect(inHolder().queryByText(/加载更早|正在加载…/)).toBeNull();
    expect(
      inHolder()
        .getAllByRole('listitem')
        .map((item) => item.firstChild?.textContent),
    ).toEqual(['1', '21', '以上对话已总结', '72']);
    await during(() => {
      source.growRun(0).finish();
    });
  });

  it('offers the same cursor again and removes its inline error on retry or close', async () => {
    const { history } = await failedRead();
    expect(editorNotices()).toHaveLength(0);
    expect(panelAlert()?.textContent).toBe(error);
    expect(panelAlert()?.querySelector('button, [role="button"], input, a')).toBeNull();
    expect(inHolder().getByText('72')).toBeTruthy();
    expect(panelAlert()?.compareDocumentPosition(message())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(older().disabled).toBe(false);
    fireEvent.click(older());
    expect(screen.queryByText(error)).toBeNull();
    expect(history.listCall(2).before).toBe('71');
    await during(() => {
      history.listCall(2).reject(new Error());
    });
    expect(inHolder().getByText(error)).toBeTruthy();
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(screen.queryByText(error)).toBeNull();
    expect(older().disabled).toBe(false);
    expect(history.lists).toHaveLength(3);
  });

  it('retains the error through a sent turn, chat failure and failed clear until cleared', async () => {
    const { history, source, state } = await failedRead();
    fireEvent.change(message(), { target: { value: '问' } });
    fireEvent.click(inHolder().getByRole('button', { name: '发送' }));
    expect(older().disabled).toBe(true);
    fireEvent.click(older());
    await during(() => {
      void source
        .chatRun(0)
        .pushEvent({ type: 'changes', changes: { added: 0, updated: 0, deleted: 0, moved: 0 } });
      source.chatRun(0).finish();
    });
    expect(older().disabled).toBe(false);
    expect(inHolder().getByText(error)).toBeTruthy();
    await failChat(source, new GenerateError('refused'), 1);
    expect(inHolder().getByText(error)).toBeTruthy();
    expect(inHolder().getByText(REFUSED)).toBeTruthy();
    await during(() => {
      void state().clearChat();
    });
    expect(older().disabled).toBe(true);
    fireEvent.click(older());
    expect(history.lists).toHaveLength(2);
    await during(() => {
      history.clearCall(0).reject(new Error());
    });
    expect(inHolder().getByText(error)).toBeTruthy();
    expect(older().disabled).toBe(false);
    await during(() => {
      void state().clearChat();
    });
    await during(() => {
      history.clearCall(1).resolve();
    });
    expect(inHolder().queryByText(error)).toBeNull();
    expect(inHolder().queryByText('加载更早')).toBeNull();
  });

  it('routes a 401 to the editor alone and keeps the page and button', async () => {
    const { history } = await openPaged();
    fireEvent.click(older());
    await during(() => {
      history.listCall(1).reject(new StorageUnauthorizedError('401'));
    });
    expect(editorNotices()[0]?.textContent).toContain('登录已过期，请在新标签页重新登录后继续编辑');
    expect(panelAlert()).toBeNull();
    expect(inHolder().getByText('以上对话已总结')).toBeTruthy();
    expect(older().disabled).toBe(false);
  });
});
