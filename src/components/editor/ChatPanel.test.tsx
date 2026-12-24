import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { failOnConsoleNoise, nodeWrapper } from '../../../tests/support/canvas';
import { FakeChatHistory } from '../../../tests/support/chat-history';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import type {
  ChatChanges,
  ChatEntry,
  ChatTurnStatus,
} from '../../contexts/map/domain/chat-history';
import { GenerateError } from '../../contexts/map/domain/errors';
import type { TreeOp } from '../../contexts/map/domain/tree-op';
import type { Markdown as RealMarkdown } from '../Markdown';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// chat-panel 10.8 ("#583 triage" Revision 1): the 对话 toggle, the docked panel's entries, its
// composer, 停止 and 清空对话, rendered through a real EditorSession and EditorView over the
// scripted AiSource and ChatHistory fakes. The store refuses a busy action by throwing
// synchronously, so a missing guard shows as a window error. Expected texts are spec literals.

failOnConsoleNoise();

// Records the text of every Markdown render, then renders the real component.
const markdownRenders = vi.hoisted((): string[] => []);
vi.mock('../Markdown', async (importOriginal) => {
  const actual = await importOriginal<{ Markdown: typeof RealMarkdown }>();
  return {
    Markdown: ({ text }: { text: string }) => {
      markdownRenders.push(text);
      return <actual.Markdown text={text} />;
    },
  };
});

const errors: unknown[] = [];
function recordError(event: ErrorEvent): void {
  errors.push(event.error);
}
beforeEach(() => {
  errors.length = 0;
  window.addEventListener('error', recordError);
});
afterEach(() => {
  window.removeEventListener('error', recordError);
  expect(errors).toStrictEqual([]);
});

const MAP = { ...mapOf(node('r', [node('a')])), title: '对话导图' };
const AT = '2026-12-01T08:00:00.000Z';
const ZERO: ChatChanges = { added: 0, updated: 0, deleted: 0, moved: 0 };
const ADD_N: TreeOp = {
  op: 'add_children',
  parentId: 'r',
  children: [{ id: 'n', text: '新节点' }],
};

function stored(
  id: string,
  userText: string,
  assistantText: string,
  status: ChatTurnStatus = 'completed',
  changes: ChatChanges = ZERO,
): ChatEntry {
  return { id, kind: 'turn', userText, assistantText, status, changes, createdAt: AT };
}

function setup() {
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
      <EditorView header={<Probe />} />
    </EditorSession>,
  );
  return { source, history, state: () => store.getState() };
}

const toggle = () => screen.getByRole('button', { name: '对话' });
const panel = () => screen.getByRole('complementary', { name: '对话' });
const queryPanel = () => screen.queryByRole('complementary', { name: '对话' });
const inPanel = () => within(panel());
const message = () => inPanel().getByRole<HTMLTextAreaElement>('textbox', { name: '对话消息' });
const sendButton = () => inPanel().getByRole<HTMLButtonElement>('button', { name: '发送' });
const clearButton = () => inPanel().getByRole<HTMLButtonElement>('button', { name: '清空对话' });
const panelStop = () => inPanel().queryByRole('button', { name: '停止' });
const headerStop = () => screen.queryByRole('button', { name: '停止生成' });
const confirmation = () =>
  screen.queryByRole('alertdialog', { name: '确定清空这张导图的全部对话记录吗？' });
const openConfirmation = () =>
  screen.getByRole('alertdialog', { name: '确定清空这张导图的全部对话记录吗？' });
// The direct children of the entry list, oldest first; a reply's own lists stay inside its item.
const items = () => [
  ...inPanel().getByRole('list', { name: '对话记录' }).querySelectorAll<HTMLElement>(':scope > li'),
];
const itemTexts = () => items().map((item) => item.textContent);

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

async function during(step: () => Promise<void> | void): Promise<void> {
  await act(async () => {
    await step();
  });
}

async function openWith(history: FakeChatHistory, entries: ChatEntry[], call = 0): Promise<void> {
  fireEvent.click(toggle());
  await during(() => {
    history.listCall(call).resolve(entries);
  });
}

function type(text: string): void {
  fireEvent.change(message(), { target: { value: text } });
}

async function send(text: string): Promise<void> {
  type(text);
  fireEvent.click(sendButton());
  await flush();
}

describe('the 对话 toggle', () => {
  it('is closed by default, opens and closes the docked panel and reads the history once', async () => {
    const { history } = setup();
    expect(queryPanel()).toBeNull();
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(history.lists).toHaveLength(0);

    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(panel().tagName).toBe('ASIDE');
    expect(history.lists.map((call) => call.mapId)).toStrictEqual(['m1']);
    await during(() => {
      history.listCall(0).resolve([stored('t1', '问一', '答一'), stored('t2', '问二', '答二')]);
    });
    expect(items()).toHaveLength(2);

    fireEvent.click(toggle());
    expect(queryPanel()).toBeNull();
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle());
    expect(items()).toHaveLength(2);
    expect(history.lists).toHaveLength(1);
  });

  it('docks the panel beside the canvas area, which keeps the note card', () => {
    setup();
    fireEvent.click(nodeWrapper('a'));
    fireEvent.click(toggle());
    // The canvas and the note card share a box-less wrapper inside the canvas area (task 10.3a).
    const canvasArea = screen.getByRole('region', { name: '思维导图画布' }).parentElement
      ?.parentElement;
    const note = screen.getByRole('complementary', { name: '备注' });
    expect(canvasArea?.contains(note)).toBe(true);
    expect(canvasArea?.contains(panel())).toBe(false);
    expect(canvasArea?.nextElementSibling).toBe(panel());
  });
});

describe('the entry list', () => {
  it('lists two turns, the summary divider and the last turn, in that order', async () => {
    const { history } = setup();
    await openWith(history, [
      stored('t1', '问一', '答一'),
      stored('t2', '问二', '答二'),
      { id: 's1', kind: 'summary', createdAt: AT },
      stored('t3', '问三', '答三'),
    ]);
    expect(itemTexts()).toStrictEqual([
      '问一答一未改动导图',
      '问二答二未改动导图',
      '以上对话已总结',
      '问三答三未改动导图',
    ]);
  });

  it('labels only stopped and failed turns and shows every stored turn its counts', async () => {
    const { history } = setup();
    await openWith(history, [
      stored('t1', '问一', '答一', 'completed', { added: 2, updated: 1, deleted: 0, moved: 1 }),
      stored('t2', '问二', '答二', 'stopped', { added: 1, updated: 0, deleted: 0, moved: 0 }),
      stored('t3', '问三', '答三', 'failed'),
    ]);
    expect(itemTexts()).toStrictEqual([
      '问一答一改动：新增 2，修改 1，删除 0，移动 1',
      '问二答二已停止改动：新增 1，修改 0，删除 0，移动 0',
      '问三答三已中断未改动导图',
    ]);
  });

  it('shows the user message as plain text and renders the reply as Markdown', async () => {
    const { history } = setup();
    await openWith(history, [stored('t1', '**粗体**', '**要点**\n\n- 一\n- 二')]);
    const [item] = items();
    if (item === undefined) throw new Error('expected one entry');
    expect(within(item).getByText('**粗体**')).toBeTruthy();
    expect(within(item).getByText('要点').tagName).toBe('STRONG');
    expect(within(item).getAllByRole('strong')).toHaveLength(1);
    const reply = within(item).getByRole('list');
    expect(
      within(reply)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toStrictEqual(['一', '二']);
  });

  it('shows the load failure, keeps sending available and reads again on the next opening', async () => {
    const { history, source } = setup();
    fireEvent.click(toggle());
    await during(() => {
      history.listCall(0).reject(new TypeError('network disconnected'));
    });
    expect(inPanel().getByText('对话记录加载失败，请关闭面板后重新打开')).toBeTruthy();
    type('还能发吗');
    expect(sendButton().disabled).toBe(false);

    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(history.lists).toHaveLength(2);
    await during(() => {
      history.listCall(1).resolve([stored('t1', '问一', '答一')]);
    });
    expect(inPanel().queryByText('对话记录加载失败，请关闭面板后重新打开')).toBeNull();
    expect(itemTexts()).toStrictEqual(['问一答一未改动导图']);
    expect(source.chatRuns).toHaveLength(0);
  });
});

describe('the composer', () => {
  it('disables 发送 for a blank message and sends nothing', async () => {
    const { history, source } = setup();
    await openWith(history, []);
    expect(sendButton().disabled).toBe(true);
    type('  \n ');
    expect(sendButton().disabled).toBe(true);
    fireEvent.click(sendButton());
    await flush();
    expect(source.chatRuns).toHaveLength(0);
  });

  it('sends nothing while a node title is being edited', async () => {
    const { history, source, state } = setup();
    await openWith(history, []);
    fireEvent.doubleClick(nodeWrapper('a'));
    expect(state().editing).not.toBeNull();
    type('改一下');
    expect(sendButton().disabled).toBe(false);
    fireEvent.click(sendButton());
    await flush();
    expect(source.chatRuns).toHaveLength(0);
    expect(message().value).toBe('改一下');
  });

  it('streams the reply into the pending turn and lists it with its counts on changes', async () => {
    const { history, source } = setup();
    await openWith(history, [stored('t0', '旧问题', '旧回答')]);
    await send('你好');
    const run = source.chatRun(0);
    expect(run.input.message).toBe('你好');
    expect(message().value).toBe('');
    expect(itemTexts()).toStrictEqual(['旧问题旧回答未改动导图', '你好']);

    await during(() => run.pushEvent({ type: 'text', delta: '正在' }));
    expect(itemTexts().at(-1)).toBe('你好正在');
    await during(() => run.pushEvent({ type: 'text', delta: '添加' }));
    expect(itemTexts().at(-1)).toBe('你好正在添加');
    await during(() => run.push(ADD_N));
    expect(nodeWrapper('n').textContent).toBe('新节点');
    await during(() => {
      void run.pushEvent({ type: 'changes', changes: { ...ZERO, added: 1 } });
      run.finish();
    });
    expect(itemTexts()).toStrictEqual([
      '旧问题旧回答未改动导图',
      '你好正在添加改动：新增 1，修改 0，删除 0，移动 0',
    ]);
    expect(panelStop()).toBeNull();
    expect(headerStop()).toBeNull();
    expect(message().disabled).toBe(false);
  });

  it('locks the composer and 清空对话 during a chat session and offers 停止', async () => {
    const { history, source } = setup();
    await openWith(history, []);
    await send('问');
    expect(message().disabled).toBe(true);
    type('再问');
    expect(sendButton().disabled).toBe(true);
    expect(clearButton().disabled).toBe(true);
    expect(panelStop()).not.toBeNull();
    expect(headerStop()).not.toBeNull();

    await during(() => source.chatRun(0).pushEvent({ type: 'text', delta: '一半' }));
    fireEvent.click(inPanel().getByRole('button', { name: '停止' }));
    // Stop settles at once; finish() only models the aborted source returning.
    expect(source.chatRun(0).signal.aborted).toBe(true);
    expect(itemTexts()).toStrictEqual(['问一半已停止']);
    expect(panelStop()).toBeNull();
    expect(headerStop()).toBeNull();
    expect(message().disabled).toBe(false);
    await during(() => {
      source.chatRun(0).finish();
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lists a turn failed after text as 已中断 with no count line', async () => {
    const { history, source } = setup();
    await openWith(history, []);
    await send('问');
    await during(() => source.chatRun(0).pushEvent({ type: 'text', delta: '一半' }));
    await during(() => {
      source.chatRun(0).fail(new GenerateError('provider-error'));
    });
    expect(itemTexts()).toStrictEqual(['问一半已中断']);
    expect(inPanel().getByText('对话中断：AI 服务出错，请稍后重试')).toBeTruthy();
  });

  it('locks the composer and 清空对话 during a Grow session and offers no panel 停止', async () => {
    const { history, source, state } = setup();
    await openWith(history, []);
    type('问');
    await during(() => {
      void state().grow('expand', 'a');
    });
    expect(message().disabled).toBe(true);
    expect(sendButton().disabled).toBe(true);
    expect(clearButton().disabled).toBe(true);
    expect(panelStop()).toBeNull();
    fireEvent.click(sendButton());
    expect(source.chatRuns).toHaveLength(0);
    await during(() => {
      source.growRun(0).finish();
    });
    expect(sendButton().disabled).toBe(false);
  });

  it('shows AI 未配置 and disables only 发送 after a Grow answered ai-unavailable', async () => {
    const { history, source, state } = setup();
    await during(() => {
      void state().grow('expand', 'a');
    });
    await during(() => {
      source.growRun(0).fail(new GenerateError('ai-unavailable'));
    });
    await openWith(history, [stored('t1', '问一', '答一')]);
    expect(inPanel().getByText('AI 未配置')).toBeTruthy();
    type('问');
    expect(sendButton().disabled).toBe(true);
    expect(message().disabled).toBe(false);
    expect(clearButton().disabled).toBe(false);
    expect(items()).toHaveLength(1);
  });

  it('after a chat answered ai-unavailable in the open panel shows only AI 未配置 and the message back', async () => {
    const { history, source } = setup();
    await openWith(history, []);
    await send('你好');
    await during(() => {
      source.chatRun(0).fail(new GenerateError('ai-unavailable'));
    });
    const alerts = screen.queryAllByRole('alert').map((alert) => alert.textContent);
    expect(alerts.filter((text) => text.includes('对话失败：AI 未配置'))).toStrictEqual([]);
    expect(inPanel().getByText('AI 未配置')).toBeTruthy();
    expect(message().value).toBe('你好');
    expect(sendButton().disabled).toBe(true);
    expect(items()).toHaveLength(0);
  });
});

describe('清空对话', () => {
  async function openTwo() {
    const context = setup();
    await openWith(context.history, [stored('t1', '问一', '答一'), stored('t2', '问二', '答二')]);
    return context;
  }

  // The shared dialog is modal: while it is open the rest of the page is out of the
  // accessibility tree, and it moves focus in, and back to 清空对话, a tick later.
  async function ask(): Promise<HTMLElement> {
    fireEvent.click(clearButton());
    await waitFor(() => {
      expect(openConfirmation().contains(document.activeElement)).toBe(true);
    });
    return openConfirmation();
  }

  async function expectClosed(): Promise<void> {
    await waitFor(() => {
      expect(confirmation()).toBeNull();
    });
  }

  it('keeps Ctrl/Cmd+/ inert while confirming 清空对话', async () => {
    const { state, history } = await openTwo();
    const input = message();
    const chord = { key: '/', metaKey: true };
    const dialog = await ask();
    fireEvent.keyDown(within(dialog).getByRole('button', { name: '取消' }), chord);
    expect(fireEvent.keyDown(input, chord)).toBe(true);
    expect(confirmation()).toBe(dialog);
    expect(state().chatOpen).toBe(true);
    expect(history.clears).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await expectClosed();
    input.focus();
    expect(fireEvent.keyDown(input, chord)).toBe(false);
    expect(queryPanel()).toBeNull();
    expect(history.clears).toHaveLength(0);
  });

  it('asks first, and 取消 or Escape changes nothing and returns focus to 清空对话', async () => {
    const { history } = await openTwo();
    const dialog = await ask();
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toStrictEqual(['取消', '清空']);
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await expectClosed();
    await waitFor(() => {
      expect(document.activeElement).toBe(clearButton());
    });

    await ask();
    fireEvent.keyDown(openConfirmation(), { key: 'Enter' });
    expect(confirmation()).not.toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await expectClosed();
    await waitFor(() => {
      expect(document.activeElement).toBe(clearButton());
    });
    await flush();
    expect(history.clears).toHaveLength(0);
    expect(items()).toHaveLength(2);
  });

  it('clears the history after 清空 and empties the list', async () => {
    const { history } = await openTwo();
    await ask();
    fireEvent.click(within(openConfirmation()).getByRole('button', { name: '清空' }));
    await expectClosed();
    expect(history.clears.map((call) => call.mapId)).toStrictEqual(['m1']);
    expect(clearButton().disabled).toBe(true);
    await during(() => {
      history.clearCall(0).resolve();
    });
    expect(items()).toHaveLength(0);
    expect(clearButton().disabled).toBe(false);
  });

  it('keeps every turn and says so when clearing fails', async () => {
    const { history } = await openTwo();
    await ask();
    fireEvent.click(within(openConfirmation()).getByRole('button', { name: '清空' }));
    await expectClosed();
    await during(() => {
      history.clearCall(0).reject(new TypeError('network disconnected'));
    });
    expect(inPanel().getByText('清空失败，请稍后重试')).toBeTruthy();
    expect(itemTexts()).toStrictEqual(['问一答一未改动导图', '问二答二未改动导图']);
  });

  it('is disabled while the history loads', async () => {
    const { history } = setup();
    fireEvent.click(toggle());
    expect(clearButton().disabled).toBe(true);
    await during(() => {
      history.listCall(0).resolve([]);
    });
    expect(clearButton().disabled).toBe(false);
  });

  // The editor behind the modal dialog is not operable, so the session starts through the store.
  it('disables 清空 when a session starts while the confirmation is open', async () => {
    const { history, source, state } = await openTwo();
    await ask();
    await during(() => {
      void state().grow('expand', 'a');
    });
    const confirm = within(openConfirmation()).getByRole<HTMLButtonElement>('button', {
      name: '清空',
    });
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(history.clears).toHaveLength(0);
    await during(() => {
      source.growRun(0).finish();
    });
  });
});

describe('a chat session with the panel closed', () => {
  async function sendThenClose(text: string) {
    const context = setup();
    await openWith(context.history, []);
    await send(text);
    const run = context.source.chatRun(0);
    return { ...context, run };
  }

  it('keeps the header 停止生成 until changes and lists the turn with its counts on reopening', async () => {
    const { history, run } = await sendThenClose('加一个');
    await during(() => run.pushEvent({ type: 'text', delta: '好的' }));
    fireEvent.click(toggle());
    expect(queryPanel()).toBeNull();
    expect(headerStop()).not.toBeNull();
    await during(() => run.push(ADD_N));
    expect(nodeWrapper('n').textContent).toBe('新节点');
    expect(headerStop()).not.toBeNull();
    await during(() => {
      void run.pushEvent({ type: 'changes', changes: { ...ZERO, added: 1 } });
      run.finish();
    });
    expect(headerStop()).toBeNull();
    fireEvent.click(toggle());
    expect(itemTexts()).toStrictEqual(['加一个好的改动：新增 1，修改 0，删除 0，移动 0']);
    expect(history.lists).toHaveLength(1);
  });

  it('shows the pending turn with its text so far and 停止 on reopening, without a second read', async () => {
    const { history, run } = await sendThenClose('讲讲');
    await during(() => run.pushEvent({ type: 'text', delta: '第一' }));
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(itemTexts()).toStrictEqual(['讲讲第一']);
    expect(panelStop()).not.toBeNull();
    expect(history.lists).toHaveLength(1);
    await during(() => run.pushEvent({ type: 'text', delta: '第二' }));
    expect(itemTexts()).toStrictEqual(['讲讲第一第二']);
    await during(() => {
      void run.pushEvent({ type: 'changes', changes: ZERO });
      run.finish();
    });
    expect(itemTexts()).toStrictEqual(['讲讲第一第二未改动导图']);
  });

  it('stops from the header, keeps the edit and lists the partial reply as 已停止', async () => {
    const { run } = await sendThenClose('加一个');
    await during(() => run.push(ADD_N));
    await during(() => run.pushEvent({ type: 'text', delta: '加了' }));
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: '停止生成' }));
    expect(run.signal.aborted).toBe(true);
    expect(headerStop()).toBeNull();
    await during(() => {
      run.finish();
    });
    expect(nodeWrapper('n').textContent).toBe('新节点');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '撤销' }).disabled).toBe(false);
    fireEvent.click(toggle());
    expect(itemTexts()).toStrictEqual(['加一个加了已停止']);
  });

  it('shows the failure notice at once and lists the turn as 已中断 on reopening', async () => {
    const { run } = await sendThenClose('加一个');
    fireEvent.click(toggle());
    await during(() => run.push(ADD_N));
    await during(() => {
      run.fail(new GenerateError('provider-error'));
    });
    expect(queryPanel()).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('对话中断：AI 服务出错，请稍后重试');
    fireEvent.click(toggle());
    expect(itemTexts()).toStrictEqual(['加一个已中断']);
  });

  it('puts the message back in the input when a failure arrived before anything else', async () => {
    const { run } = await sendThenClose('加一个');
    fireEvent.click(toggle());
    await during(() => {
      run.fail(new GenerateError('provider-error'));
    });
    expect(screen.getByRole('alert').textContent).toContain('对话失败：AI 服务出错，请稍后重试');
    fireEvent.click(toggle());
    expect(items()).toHaveLength(0);
    expect(message().value).toBe('加一个');
  });
});

// chat-panel "A turn that ends in the open panel hands focus to the message input". jsdom's click
// moves no focus, so a test focuses the clicked control first where the browser would.
describe('focus when a session ends', () => {
  const region = () => screen.getByRole('region', { name: '思维导图画布' });
  const MISSING: TreeOp = { op: 'delete_node', id: 'missing' };
  type Run = ReturnType<FakeAiSource['chatRun']>;
  const ends: [string, (run: Run) => Promise<void>][] = [
    [
      'done, with focus on the disabled 发送',
      async (run) => {
        await during(() => run.push(ADD_N));
        await during(() => {
          void run.pushEvent({ type: 'changes', changes: { ...ZERO, added: 1 } });
          run.finish();
        });
      },
    ],
    [
      'the panel 停止, which unmounts under focus',
      async (run) => {
        await during(() => run.push(ADD_N));
        const stop = inPanel().getByRole('button', { name: '停止' });
        stop.focus();
        fireEvent.click(stop);
        await during(() => {
          run.finish();
        });
      },
    ],
    [
      'a failure after one op',
      async (run) => {
        await during(() => run.push(ADD_N));
        await during(() => {
          run.fail(new GenerateError('provider-error'));
        });
        expect(inPanel().getByRole('alert').textContent).toContain('对话中断');
      },
    ],
    [
      'the rollback of a rejected op, with focus on no element',
      async (run) => {
        await during(() => run.push(ADD_N));
        expect(document.activeElement).toBe(sendButton());
        sendButton().blur();
        await during(() => run.push(MISSING));
        expect(screen.queryByText('新节点')).toBeNull();
      },
    ],
    [
      'a stream without changes',
      async (run) => {
        await during(() => run.pushEvent({ type: 'text', delta: '答' }));
        await during(() => {
          run.finish();
        });
      },
    ],
    [
      'done in a panel reopened during the session',
      async (run) => {
        fireEvent.click(toggle());
        fireEvent.click(toggle());
        await during(() => {
          void run.pushEvent({ type: 'changes', changes: ZERO });
          run.finish();
        });
      },
    ],
  ];

  it.each(ends)('focuses the message input after %s', async (_, end) => {
    const { history, source } = setup();
    await openWith(history, []);
    type('问');
    sendButton().focus();
    fireEvent.click(sendButton());
    await flush();
    await end(source.chatRun(0));
    expect(document.activeElement).toBe(message());
  });

  it.each([true, false])('header Stop focuses the canvas, panel open: %s', async (open) => {
    const { history, source, state } = setup();
    await openWith(history, []);
    await send('加一个');
    await during(() => source.chatRun(0).push(ADD_N));
    if (!open) fireEvent.click(toggle());
    const stop = screen.getByRole('button', { name: '停止生成' });
    stop.focus();
    fireEvent.click(stop);
    await during(() => {
      source.chatRun(0).finish();
    });
    expect(document.activeElement).toBe(region());
    act(() => {
      fireEvent.keyDown(region(), { key: 'z', ctrlKey: true });
    });
    expect(state().map?.roots).toStrictEqual(MAP.roots);
  });

  it('focuses the canvas after a turn ends with the panel closed and focus on no element', async () => {
    const { history, source } = setup();
    await openWith(history, []);
    await send('问');
    fireEvent.click(toggle());
    await during(() => {
      void source.chatRun(0).pushEvent({ type: 'changes', changes: ZERO });
      source.chatRun(0).finish();
    });
    expect(document.activeElement).toBe(region());
  });

  it('focuses the canvas, not the input, after a Grow that follows a chat turn', async () => {
    const { history, source, state } = setup();
    await openWith(history, []);
    await send('问');
    await during(() => {
      source.chatRun(0).finish();
    });
    act(() => {
      (document.activeElement as HTMLElement).blur();
    });
    await during(() => {
      void state().grow('expand', 'a');
    });
    await during(() => {
      source.growRun(0).finish();
    });
    expect(document.activeElement).toBe(region());
  });

  it('leaves focus on the note input when the turn ends', async () => {
    const { history, source } = setup();
    fireEvent.click(nodeWrapper('a'));
    await openWith(history, []);
    await send('问');
    const note = screen.getByRole('textbox', { name: '节点备注' });
    note.focus();
    await during(() => {
      void source.chatRun(0).pushEvent({ type: 'changes', changes: ZERO });
      source.chatRun(0).finish();
    });
    expect(document.activeElement).toBe(note);
  });
});

describe('re-rendering', () => {
  it('re-renders no stored reply on a keystroke or a streamed delta, only the pending one', async () => {
    const { history, source } = setup();
    await openWith(history, [stored('t1', '问一', '答一'), stored('t2', '问二', '答二')]);
    markdownRenders.length = 0;
    type('你');
    type('你好');
    expect(markdownRenders).toStrictEqual([]);
    await send('你好');
    markdownRenders.length = 0;
    await during(() => source.chatRun(0).pushEvent({ type: 'text', delta: '正在' }));
    await during(() => source.chatRun(0).pushEvent({ type: 'text', delta: '添加' }));
    expect(markdownRenders).toStrictEqual(['正在', '正在添加']);
  });
});
