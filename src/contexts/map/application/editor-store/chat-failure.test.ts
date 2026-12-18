import { afterEach, describe, expect, it } from 'vitest';
import {
  collapsedMap,
  currentMap,
  NOW,
  RENAME_A,
  scriptedIds,
  type Store,
} from '../../../../../tests/support/editor-store';
import { FakeAiSource, type FakeRun } from '../../../../../tests/support/generate-source';
import { mapOf, node, sampleMap } from '../../../../../tests/support/map-domain';
import type { ChatChanges } from '../../domain/chat-history';
import { GenerateError, type GenerateErrorCode } from '../../domain/errors';
import type { ChatInput } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap } from '../../domain/types';
import { createEditorStore, type EditorState } from './editor-store';

// chat-panel 10.5 (design D11, "#580 triage" Revision 1): "A failed chat keeps what arrived", "A
// rejected chat op rolls the turn back", "Chat notices use fixed texts", "The panel shows when AI is
// unavailable" and the closed-panel failure, through the public editor store over the real History
// and reducer and the scripted AiSource. Notices, maps and entries are independent literals.

const MESSAGE = '  把 A 标红\n';
const NONE: ChatChanges = { added: 0, updated: 0, deleted: 0, moved: 0 };
const ADD_N: TreeOp = { op: 'add_children', parentId: 'r', children: [{ id: 'n', text: 'N' }] };
const MISSING: TreeOp = { op: 'delete_node', id: 'missing' };
const REJECTED = '对话失败：AI 返回的内容无法使用，请重试';

type GenericCode = Exclude<
  GenerateErrorCode,
  'ai-unavailable' | 'provider-settings-unavailable' | 'unauthenticated'
>;

// [nothing arrived, text or op arrived]
const NOTICES: Record<GenericCode, readonly [string, string]> = {
  timeout: ['对话失败：生成超时，请重试', '对话中断：生成超时，请重试'],
  'provider-error': ['对话失败：AI 服务出错，请稍后重试', '对话中断：AI 服务出错，请稍后重试'],
  'invalid-output': [REJECTED, '对话中断：AI 返回的内容无法使用，请重试'],
  refused: ['对话失败：AI 拒绝了这个请求，请换个说法', '对话中断：AI 拒绝了这个请求，请换个说法'],
  'context-too-large': [
    '对话失败：导图太大，超出模型的上下文长度',
    '对话中断：导图太大，超出模型的上下文长度',
  ],
  'summary-failed': [
    '对话失败：对话记录总结失败，请重试或清空对话',
    '对话中断：对话记录总结失败，请重试或清空对话',
  ],
  network: ['对话失败：网络连接失败，请检查网络后重试', '对话中断：网络连接失败，请检查网络后重试'],
  'too-large': ['对话失败：导图太大，无法发送给 AI', '对话中断：导图太大，无法发送给 AI'],
  'not-found': ['对话失败：导图不存在或已被删除', '对话中断：导图不存在或已被删除'],
};
const GENERIC = Object.entries(NOTICES) as [GenericCode, readonly [string, string]][];

// As in chat.test.ts (#579 Revision 1 item 5): the pending turn settles in the same set() that
// releases the lock; an entry is listed and the draft changes only with a lock flip or type().
const lockstepBreaks: string[] = [];
let typing = false;

function type(store: Store, draft: string): void {
  typing = true;
  store.getState().setChatDraft(draft);
  typing = false;
}

function endBreaks(state: EditorState, previous: EditorState): string[] {
  const breaks: string[] = [];
  const released = previous.generating && !state.generating;
  if (state.chatEntries !== previous.chatEntries && !released) breaks.push('listed apart');
  const flipped = state.generating !== previous.generating;
  if (state.chatDraft !== previous.chatDraft && !flipped && !typing) breaks.push('draft apart');
  return breaks;
}

function watchLockstep(store: Store): () => void {
  return store.subscribe((state, previous) => {
    if (state.chatPending !== null && !state.generating) lockstepBreaks.push('unlocked first');
    if (previous.chatPending !== null && state.chatPending === null && state.generating) {
      lockstepBreaks.push('settled first');
    }
    lockstepBreaks.push(...endBreaks(state, previous));
  });
}

interface Chatting {
  store: Store;
  source: FakeAiSource;
  unwatch: () => void;
}

function setup(map: MindMap = sampleMap()): Chatting {
  const source = new FakeAiSource();
  const store = createEditorStore({
    now: () => new Date(NOW),
    newId: scriptedIds('t1', 't2'),
    generateSource: source,
  });
  store.getState().load(map);
  return { store, source, unwatch: watchLockstep(store) };
}

function send({ store, source }: Chatting): { done: Promise<void>; run: FakeRun<ChatInput> } {
  type(store, MESSAGE);
  const done = store.getState().sendChat();
  return { done, run: source.chatRun(source.chatRuns.length - 1) };
}

function text(run: FakeRun<ChatInput>, delta: string): Promise<void> {
  return run.pushEvent({ type: 'text', delta });
}

function turn(assistantText: string, status: string) {
  return {
    id: 't1',
    kind: 'turn',
    userText: MESSAGE,
    assistantText,
    changes: null,
    status,
    createdAt: NOW,
  };
}

function expectUnlocked(store: Store, canUndo: boolean): void {
  expect(store.getState()).toMatchObject({
    canUndo,
    canRedo: false,
    groupOpen: false,
    generating: false,
    chatPending: null,
  });
}

// A rolled-back turn: map restored, no undo entry, request aborted, reply listed as stopped.
function expectRolledBack(
  { store }: Chatting,
  run: FakeRun<ChatInput>,
  before: MindMap,
  reply: string,
): void {
  expect(currentMap(store)).toStrictEqual(before);
  expectUnlocked(store, false);
  expect(run.abortedAtReturn).toBe(true);
  expect(store.getState()).toMatchObject({
    notice: REJECTED,
    chatEntries: [turn(reply, 'stopped')],
    chatDraft: '',
  });
}

afterEach(() => {
  expect(lockstepBreaks.splice(0)).toStrictEqual([]);
});

describe('a failed chat keeps what arrived', () => {
  it.each(GENERIC)(
    '%s with nothing arrived returns the message and changes nothing',
    async (code, [failed]) => {
      const chatting = setup();
      const { store } = chatting;
      const before = currentMap(store);
      const { done, run } = send(chatting);
      run.fail(new GenerateError(code));
      await done;
      expect(currentMap(store)).toBe(before);
      expectUnlocked(store, false);
      expect(store.getState()).toMatchObject({
        notice: failed,
        chatEntries: [],
        chatDraft: MESSAGE,
      });
    },
  );

  it.each(GENERIC)(
    '%s after text only lists the partial reply as failed',
    async (code, [, interrupted]) => {
      const chatting = setup();
      const { store } = chatting;
      const { done, run } = send(chatting);
      await text(run, '部分');
      run.fail(new GenerateError(code));
      await done;
      expect(currentMap(store)).toStrictEqual(sampleMap());
      expectUnlocked(store, false);
      expect(store.getState().chatEntries).toStrictEqual([turn('部分', 'failed')]);
      expect(store.getState()).toMatchObject({ notice: interrupted, chatDraft: '' });
    },
  );

  it('a failure after an op alone keeps it as one undo step and lists an empty failed reply', async () => {
    const chatting = setup();
    const { store } = chatting;
    const { done, run } = send(chatting);
    await run.push(ADD_N);
    run.fail(new GenerateError('provider-error'));
    await done;
    // r ─ (p ─ (a, b), n)          f1 @ (10, 20) ─ fc
    expect(currentMap(store)).toStrictEqual(
      mapOf(
        node('r', [node('p', [node('a'), node('b')]), node('n')]),
        node('f1', [node('fc')], { position: { x: 10, y: 20 } }),
      ),
    );
    expectUnlocked(store, true);
    expect(store.getState().notice).toBe('对话中断：AI 服务出错，请稍后重试');
    expect(store.getState().chatEntries).toStrictEqual([turn('', 'failed')]);
    store.getState().undo();
    expect(currentMap(store)).toStrictEqual(sampleMap());
    expect(store.getState().canUndo).toBe(false);
  });

  it.each([
    [false, '对话失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）'],
    [true, '对话中断：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）'],
  ])(
    'a source "user" failure (arrived: %s) ends with the settings suffix',
    async (arrived, notice) => {
      const chatting = setup();
      const { done, run } = send(chatting);
      if (arrived) await text(run, '部分');
      run.fail(new GenerateError('provider-error', 'user'));
      await done;
      expect(chatting.store.getState().notice).toBe(notice);
    },
  );

  it.each([
    ['ai-unavailable', '对话失败：AI 未配置', true],
    [
      'provider-settings-unavailable',
      '对话失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置',
      false,
    ],
    ['unauthenticated', '登录已过期，请在新标签页重新登录后继续编辑', false],
  ] as const)(
    '%s has its own answer and returns the message',
    async (code, notice, aiUnavailable) => {
      const chatting = setup();
      const { store } = chatting;
      store.getState().dispatch(RENAME_A);
      const before = currentMap(store);
      const { done, run } = send(chatting);
      run.fail(new GenerateError(code));
      await done;
      expect(currentMap(store)).toBe(before);
      expectUnlocked(store, true);
      expect(store.getState()).toMatchObject({
        notice,
        aiUnavailable,
        chatEntries: [],
        chatDraft: MESSAGE,
      });
      store.getState().undo();
      expect(currentMap(store)).toStrictEqual(sampleMap());
      expect(store.getState().canUndo).toBe(false);
    },
  );

  it('ai-unavailable latches for the visit: load and a later completed chat keep the flag', async () => {
    const chatting = setup();
    const { store } = chatting;
    const first = send(chatting);
    first.run.fail(new GenerateError('ai-unavailable'));
    await first.done;
    // load forgets the restored draft without a lock flip; it is not a chat end.
    chatting.unwatch();
    store.getState().load(mapOf(node('x')));
    watchLockstep(store);
    expect(store.getState().aiUnavailable).toBe(true);

    const second = send(chatting);
    await second.run.pushEvent({ type: 'changes', changes: NONE });
    await second.done;
    expect(store.getState()).toMatchObject({ aiUnavailable: true, generating: false });
  });

  it('a failure while the panel is closed still sets the notice and lists the turn', async () => {
    const chatting = setup();
    const { store } = chatting;
    store.getState().setChatOpen(true);
    const { done, run } = send(chatting);
    store.getState().setChatOpen(false);
    await run.push(ADD_N);
    run.fail(new GenerateError('provider-error'));
    await done;
    expectUnlocked(store, true);
    expect(store.getState()).toMatchObject({
      chatOpen: false,
      notice: '对话中断：AI 服务出错，请稍后重试',
      chatEntries: [turn('', 'failed')],
    });
  });

  it('a failure with nothing arrived while the panel is closed returns the message', async () => {
    const chatting = setup();
    const { store } = chatting;
    store.getState().setChatOpen(true);
    const { done, run } = send(chatting);
    store.getState().setChatOpen(false);
    run.fail(new GenerateError('provider-error'));
    await done;
    expect(store.getState()).toMatchObject({
      chatOpen: false,
      notice: '对话失败：AI 服务出错，请稍后重试',
      chatEntries: [],
      chatDraft: MESSAGE,
    });
  });
});

describe('a rejected chat op rolls the turn back', () => {
  it('after text and an earlier op: restores the map, aborts and lists the text as stopped', async () => {
    const chatting = setup();
    const { done, run } = send(chatting);
    await text(run, '先加');
    await run.push(ADD_N);
    await run.push(MISSING);
    await done;
    expectRolledBack(chatting, run, sampleMap(), '先加');
  });

  it('on the first op after text only', async () => {
    const chatting = setup();
    const { done, run } = send(chatting);
    await text(run, '只说了');
    await run.push(MISSING);
    await done;
    expectRolledBack(chatting, run, sampleMap(), '只说了');
  });

  it('on the first op with no text: the empty reply is listed and the input stays empty', async () => {
    const chatting = setup();
    const { done, run } = send(chatting);
    await run.push(MISSING);
    await done;
    expectRolledBack(chatting, run, sampleMap(), '');
  });

  it('collapses again a node an earlier op of the turn expanded', async () => {
    const chatting = setup(collapsedMap());
    const { done, run } = send(chatting);
    await run.push({ op: 'add_children', parentId: 'p', children: [{ id: 'n', text: 'N' }] });
    expect(currentMap(chatting.store).roots[0]?.children[0]?.collapsed).not.toBe(true);
    await run.push(MISSING);
    await done;
    expectRolledBack(chatting, run, collapsedMap(), '');
    expect(currentMap(chatting.store).roots[0]?.children[0]).toMatchObject({
      id: 'p',
      collapsed: true,
    });
  });

  it('collapses again a node the rejected op itself expanded', async () => {
    const chatting = setup(collapsedMap());
    const { done, run } = send(chatting);
    const published: (boolean | undefined)[] = [];
    chatting.store.subscribe(({ map }) => published.push(map?.roots[0]?.children[0]?.collapsed));
    // Child id `a` already exists: the destination p is expanded, then the reducer rejects the op.
    await run.push({ op: 'add_children', parentId: 'p', children: [{ id: 'a', text: '重复' }] });
    await done;
    expect(published.slice(0, -1).some((collapsed) => collapsed !== true)).toBe(true);
    expectRolledBack(chatting, run, collapsedMap(), '');
  });

  it('the next chat request carries the restored map', async () => {
    const chatting = setup();
    const first = send(chatting);
    await first.run.push(ADD_N);
    await first.run.push(MISSING);
    await first.done;
    const second = send(chatting);
    expect(second.run.input.roots).toStrictEqual(sampleMap().roots);
    await second.run.pushEvent({ type: 'changes', changes: NONE });
    await second.done;
  });
});

// chat-panel "Where the notice shows", "The notice inside the panel" and "Two exceptions" (task 8.3,
// design D7, fixture #696 Revision 1): the place is read from chatOpen when the failure happens.
const EXPIRED = '登录已过期，请在新标签页重新登录后继续编辑';
const UNAVAILABLE = '对话失败：AI 未配置';
const REFUSED = '对话失败：AI 拒绝了这个请求，请换个说法';
const TOO_LARGE = '对话失败：导图太大，无法发送给 AI';

function openPanel(store: Store): void {
  store.getState().setChatOpen(true);
}

// The editor notice and the panel notice after a failure, as [notice, chatPanelNotice].
function placed(store: Store): [string | null, string | null] {
  const { notice, chatPanelNotice } = store.getState();
  return [notice, chatPanelNotice];
}

async function failWith(chatting: Chatting, error: GenerateError): Promise<void> {
  const { done, run } = send(chatting);
  run.fail(error);
  await done;
}

describe('where a chat failure shows', () => {
  const CODES: [string, GenerateError, string][] = [
    ...GENERIC.map(([code, [failed]]): [string, GenerateError, string] => [
      code,
      new GenerateError(code),
      failed,
    ]),
    [
      'provider-error (user)',
      new GenerateError('provider-error', 'user'),
      '对话失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
    ],
    [
      'provider-settings-unavailable',
      new GenerateError('provider-settings-unavailable'),
      '对话失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置',
    ],
  ];

  it.each(CODES)('%s with the panel open shows in the panel only', async (_code, error, text) => {
    const chatting = setup();
    openPanel(chatting.store);
    await failWith(chatting, error);
    expect(placed(chatting.store)).toStrictEqual([null, text]);
    expect(chatting.store.getState().noticeLevel).toBeNull();
  });

  it.each(CODES)(
    '%s with the panel closed is an editor notice only',
    async (_code, error, text) => {
      const chatting = setup();
      await failWith(chatting, error);
      expect(placed(chatting.store)).toStrictEqual([text, null]);
      expect(chatting.store.getState().noticeLevel).toBe('error');
    },
  );

  it.each([true, false])('a rejected op (panel open: %s) reads the 对话失败 text', async (open) => {
    const chatting = setup();
    if (open) openPanel(chatting.store);
    const { done, run } = send(chatting);
    await run.push(ADD_N);
    await run.push(MISSING);
    await done;
    expect(placed(chatting.store)).toStrictEqual(open ? [null, REJECTED] : [REJECTED, null]);
  });

  it.each([true, false])('a failure after one op (panel open: %s) reads 对话中断', async (open) => {
    const chatting = setup();
    if (open) openPanel(chatting.store);
    const { done, run } = send(chatting);
    await run.push(ADD_N);
    run.fail(new GenerateError('provider-error'));
    await done;
    const interrupted = '对话中断：AI 服务出错，请稍后重试';
    expect(placed(chatting.store)).toStrictEqual(open ? [null, interrupted] : [interrupted, null]);
    expect(chatting.store.getState().chatEntries).toStrictEqual([turn('', 'failed')]);
  });

  it('session expiry with the panel open is the editor notice', async () => {
    const chatting = setup();
    openPanel(chatting.store);
    await failWith(chatting, new GenerateError('unauthenticated'));
    expect(placed(chatting.store)).toStrictEqual([EXPIRED, null]);
    expect(chatting.store.getState().noticeAction).toStrictEqual({ kind: 'relogin' });
  });

  it('ai-unavailable with the panel open sets only the unavailable flag', async () => {
    const chatting = setup();
    openPanel(chatting.store);
    await failWith(chatting, new GenerateError('ai-unavailable'));
    expect(placed(chatting.store)).toStrictEqual([null, null]);
    expect(chatting.store.getState()).toMatchObject({ aiUnavailable: true, chatDraft: MESSAGE });
  });

  it('ai-unavailable with the panel closed is the editor notice', async () => {
    const chatting = setup();
    await failWith(chatting, new GenerateError('ai-unavailable'));
    expect(placed(chatting.store)).toStrictEqual([UNAVAILABLE, null]);
    expect(chatting.store.getState().aiUnavailable).toBe(true);
  });

  it('a panel closed at send and open at the failure shows it in the panel', async () => {
    const chatting = setup();
    const { done, run } = send(chatting);
    openPanel(chatting.store);
    run.fail(new GenerateError('refused'));
    await done;
    expect(placed(chatting.store)).toStrictEqual([null, REFUSED]);
  });

  it('a failure with the panel closed stays an editor notice when the panel opens', async () => {
    const chatting = setup();
    await failWith(chatting, new GenerateError('refused'));
    openPanel(chatting.store);
    expect(placed(chatting.store)).toStrictEqual([REFUSED, null]);
  });

  // A refusal ends through endSession, a rejected op through rejectSession.
  it.each([
    ['a refusal', REFUSED],
    ['a rejected op', REJECTED],
  ])(
    '%s in the panel leaves an editor notice no AI session raised, also for the next session',
    async (_end, text) => {
      const chatting = setup();
      const { store } = chatting;
      openPanel(store);
      store.getState().select('r');
      store.getState().deleteSelection();
      const raised = { notice: '主根不能删除', noticeLevel: 'warning', noticeAction: null };
      expect(store.getState()).toMatchObject(raised);
      const failed = send(chatting);
      if (text === REFUSED) failed.run.fail(new GenerateError('refused'));
      else await failed.run.push(MISSING);
      await failed.done;
      expect(store.getState()).toMatchObject({ ...raised, chatPanelNotice: text });
      const next = send(chatting);
      expect(store.getState()).toMatchObject(raised);
      await next.run.pushEvent({ type: 'changes', changes: NONE });
      await next.done;
      expect(store.getState()).toMatchObject(raised);
    },
  );

  it.each([
    ['grow', 'provider-error', '生长失败：AI 服务出错，请稍后重试'],
    ['grow', 'ai-unavailable', '生长失败：AI 未配置'],
    ['import', 'provider-error', '导入失败：AI 服务出错，请稍后重试'],
    ['import', 'ai-unavailable', '导入失败：AI 未配置'],
  ] as const)(
    'a %s %s failure with the panel open stays an editor notice',
    async (mode, code, text) => {
      const chatting = setup();
      const { store, source } = chatting;
      openPanel(store);
      await failWith(chatting, new GenerateError('refused'));
      const done =
        mode === 'grow'
          ? store.getState().grow('expand', 'a')
          : store.getState().importText('正文', 'node', 'a');
      const run = mode === 'grow' ? source.growRun(0) : source.importRun(0);
      run.fail(new GenerateError(code));
      await done;
      expect(placed(store)).toStrictEqual([text, REFUSED]);
    },
  );
});

describe('the notice inside the panel', () => {
  async function shown(): Promise<Chatting> {
    const chatting = setup();
    openPanel(chatting.store);
    await failWith(chatting, new GenerateError('refused'));
    expect(placed(chatting.store)).toStrictEqual([null, REFUSED]);
    return chatting;
  }

  it('is cleared by dismissChatPanelNotice', async () => {
    const { store } = await shown();
    store.getState().dismissChatPanelNotice();
    expect(placed(store)).toStrictEqual([null, null]);
  });

  it('is replaced by a newer chat failure', async () => {
    const chatting = await shown();
    await failWith(chatting, new GenerateError('too-large'));
    expect(placed(chatting.store)).toStrictEqual([null, TOO_LARGE]);
  });

  it('is cleared in the publication that starts the next turn, before the stream answers', async () => {
    const chatting = await shown();
    const { store } = chatting;
    const published: [boolean, string | null][] = [];
    const unsubscribe = store.subscribe(({ chatPending, chatPanelNotice }) => {
      published.push([chatPending !== null, chatPanelNotice]);
    });
    const { done, run } = send(chatting);
    expect(published).toStrictEqual([
      [false, REFUSED],
      [true, null],
    ]);
    unsubscribe();
    await run.pushEvent({ type: 'changes', changes: NONE });
    await done;
    expect(placed(store)).toStrictEqual([null, null]);
  });

  it('stays across closing and reopening the panel, with no editor notice', async () => {
    const { store } = await shown();
    store.getState().setChatOpen(false);
    expect(placed(store)).toStrictEqual([null, REFUSED]);
    openPanel(store);
    expect(placed(store)).toStrictEqual([null, REFUSED]);
  });

  it('belongs to the loaded map: load clears it', async () => {
    const chatting = await shown();
    chatting.unwatch();
    chatting.store.getState().load(mapOf(node('x')));
    watchLockstep(chatting.store);
    expect(placed(chatting.store)).toStrictEqual([null, null]);
  });
});
