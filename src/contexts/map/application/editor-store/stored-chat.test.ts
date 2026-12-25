import { describe, expect, it } from 'vitest';
import { FakeChatHistory } from '../../../../../tests/support/chat-history';
import {
  currentMap,
  expectUnchanged,
  NOW,
  scriptedIds,
  type Store,
} from '../../../../../tests/support/editor-store';
import { FakeAiSource, type FakeRun } from '../../../../../tests/support/generate-source';
import { mapOf, node, sampleMap } from '../../../../../tests/support/map-domain';
import type { ChatChanges, ChatEntry } from '../../domain/chat-history';
import { StorageUnauthorizedError } from '../../domain/errors';
import type { ChatInput } from '../../domain/generate-source';
import type { MindMap } from '../../domain/types';
import { createEditorStore, EditorStoreError, type EditorStoreErrorCode } from './editor-store';

// chat-panel 10.6 ("The stored history loads when the panel first opens for a map", "清空对话
// clears the map's history after confirmation"; "#581 triage" Revision 1 tests 1-16) through the
// public editor store over the real History and reducer, the scripted AiSource and a ChatHistory
// fake whose calls stay pending until the test settles them. Texts are the spec's literals.

const LOAD_FAILED = '对话记录加载失败，请关闭面板后重新打开';
const CLEAR_FAILED = '清空失败，请稍后重试';
const SESSION_EXPIRED = '登录已过期，请在新标签页重新登录后继续编辑';

const COUNTS: ChatChanges = { added: 1, updated: 0, deleted: 0, moved: 0 };
const FIRST: ChatEntry = {
  id: 's-1',
  kind: 'turn',
  userText: '列出要点',
  assistantText: '好的',
  changes: { added: 2, updated: 0, deleted: 0, moved: 0 },
  status: 'completed',
  createdAt: '2026-12-01T08:00:00.000Z',
};
const SUMMARY: ChatEntry = { id: 's-2', kind: 'summary', createdAt: '2026-12-01T09:00:00.000Z' };
const SECOND: ChatEntry = {
  id: 's-3',
  kind: 'turn',
  userText: '停下',
  assistantText: '部分',
  changes: { added: 0, updated: 0, deleted: 0, moved: 0 },
  status: 'stopped',
  createdAt: '2026-12-01T10:00:00.000Z',
};
const STORED: ChatEntry[] = [FIRST, SUMMARY, SECOND];
const OTHER: ChatEntry[] = [{ ...FIRST, id: 'o-1', userText: '另一张图' }];
// The chat turn every test sends: one added child of r, settled as entry t1.
const SENT: ChatEntry = {
  id: 't1',
  kind: 'turn',
  userText: '你好',
  assistantText: '好',
  changes: COUNTS,
  status: 'completed',
  createdAt: NOW,
};
// r ─ (p ─ (a, b), n)          f1 @ (10, 20) ─ fc
const AFTER_ADD = mapOf(
  node('r', [node('p', [node('a'), node('b')]), node('n')]),
  node('f1', [node('fc')], { position: { x: 10, y: 20 } }),
);
const MAP_B: MindMap = { ...sampleMap(), id: 'm2' };

interface Panel {
  store: Store;
  source: FakeAiSource;
  history: FakeChatHistory;
}

function setup(withPort = true): Panel {
  const source = new FakeAiSource();
  const history = new FakeChatHistory();
  const store = createEditorStore({
    now: () => new Date(NOW),
    newId: scriptedIds('t1', 't2'),
    generateSource: source,
    ...(withPort ? { chatHistory: history } : {}),
  });
  store.getState().load(sampleMap());
  return { store, source, history };
}

// Every pending store reaction to a settled port call has run.
function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function open(store: Store): void {
  store.getState().setChatOpen(true);
}

function reopen(store: Store): void {
  store.getState().setChatOpen(false);
  store.getState().setChatOpen(true);
}

async function loadStored({ store, history }: Panel, entries = STORED): Promise<void> {
  open(store);
  history.listCall(history.lists.length - 1).resolve(entries);
  await flush();
}

// A running chat session whose reply has arrived; `end` lists it as SENT.
function startChat({ store, source }: Panel): {
  run: FakeRun<ChatInput>;
  end: () => Promise<void>;
} {
  store.getState().setChatDraft('你好');
  const done = store.getState().sendChat();
  const run = source.chatRun(source.chatRuns.length - 1);
  return {
    run,
    end: async () => {
      await run.pushEvent({ type: 'text', delta: '好' });
      await run.push({ op: 'add_children', parentId: 'r', children: [{ id: 'n', text: 'N' }] });
      await run.pushEvent({ type: 'changes', changes: COUNTS });
      await done;
    },
  };
}

function historyOf(store: Store) {
  const { chatEntries, chatHistoryStatus, chatClearing, chatHistoryNotice, notice } =
    store.getState();
  return { chatEntries, chatHistoryStatus, chatClearing, chatHistoryNotice, notice };
}

function expectStoreError(error: unknown, code: EditorStoreErrorCode): void {
  expect(error).toBeInstanceOf(EditorStoreError);
  expect((error as EditorStoreError).code).toBe(code);
}

describe('loading the stored history', () => {
  it('reads once on the first opening and lists two turns and a summary', async () => {
    const { store, history } = setup();
    expect(historyOf(store)).toStrictEqual({
      chatEntries: [],
      chatHistoryStatus: 'idle',
      chatClearing: false,
      chatHistoryNotice: null,
      notice: null,
    });
    open(store);
    expect(history.lists.map(({ mapId }) => mapId)).toStrictEqual(['m1']);
    expect(store.getState().chatHistoryStatus).toBe('loading');
    history.listCall(0).resolve(STORED);
    await flush();
    expect(historyOf(store)).toStrictEqual({
      chatEntries: STORED,
      chatHistoryStatus: 'loaded',
      chatClearing: false,
      chatHistoryNotice: null,
      notice: null,
    });
  });

  it('reads no more on reopening, during the read or after it', async () => {
    const panel = setup();
    const { store, history } = panel;
    open(store);
    reopen(store);
    expect(history.lists).toHaveLength(1);
    history.listCall(0).resolve(STORED);
    await flush();
    reopen(store);
    reopen(store);
    expect(history.lists).toHaveLength(1);
    expect(store.getState().chatEntries).toStrictEqual(STORED);
  });

  it('forgets the history when another map loads and reads it on the next opening', async () => {
    const panel = setup();
    const { store, history } = panel;
    await loadStored(panel);
    store.getState().load(MAP_B);
    expect(store.getState().chatOpen).toBe(true);
    expect(historyOf(store)).toMatchObject({ chatEntries: [], chatHistoryStatus: 'idle' });
    // The panel is still open: the load itself reads nothing until the next opening.
    expect(history.lists).toHaveLength(1);
    open(store);
    expect(history.lists.map(({ mapId }) => mapId)).toStrictEqual(['m1', 'm2']);
    history.listCall(1).resolve(OTHER);
    await flush();
    expect(store.getState().chatEntries).toStrictEqual(OTHER);
  });

  it('forgets a failed read and its text when another map loads', async () => {
    const { store, history } = setup();
    open(store);
    history.listCall(0).reject(new Error('network'));
    await flush();
    expect(store.getState().chatHistoryNotice).toBe(LOAD_FAILED);
    store.getState().load(MAP_B);
    expect(historyOf(store)).toStrictEqual({
      chatEntries: [],
      chatHistoryStatus: 'idle',
      chatClearing: false,
      chatHistoryNotice: null,
      notice: null,
    });
  });

  it.each([
    [
      'resolves',
      (panel: Panel) => {
        panel.history.listCall(0).resolve(STORED);
      },
    ],
    [
      'fails',
      (panel: Panel) => {
        panel.history.listCall(0).reject(new Error('network'));
      },
    ],
    [
      'answers 401',
      (panel: Panel) => {
        panel.history.listCall(0).reject(new StorageUnauthorizedError('401'));
      },
    ],
  ])('ignores a read of the previous map that %s late', async (_, settle) => {
    const panel = setup();
    const { store, history } = panel;
    open(store);
    store.getState().load(MAP_B);
    open(store);
    expect(store.getState().chatHistoryStatus).toBe('loading');
    settle(panel);
    await flush();
    expect(historyOf(store)).toStrictEqual({
      chatEntries: [],
      chatHistoryStatus: 'loading',
      chatClearing: false,
      chatHistoryNotice: null,
      notice: null,
    });
    history.listCall(1).resolve(OTHER);
    await flush();
    expect(historyOf(store)).toMatchObject({ chatEntries: OTHER, chatHistoryStatus: 'loaded' });
  });

  it.each([
    [
      'succeeds',
      (panel: Panel) => {
        panel.history.clearCall(0).resolve();
      },
    ],
    [
      'fails',
      (panel: Panel) => {
        panel.history.clearCall(0).reject(new Error('network'));
      },
    ],
    [
      'answers 401',
      (panel: Panel) => {
        panel.history.clearCall(0).reject(new StorageUnauthorizedError('401'));
      },
    ],
  ])('ignores a clear of the previous map that %s late', async (_, settle) => {
    const panel = setup();
    const { store, history } = panel;
    await loadStored(panel);
    const lateClear = store.getState().clearChat();
    store.getState().load(MAP_B);
    expect(historyOf(store)).toMatchObject({ chatClearing: false, chatHistoryStatus: 'idle' });
    await loadStored(panel, OTHER);
    const clearB = store.getState().clearChat();
    settle(panel);
    await lateClear;
    expect(historyOf(store)).toStrictEqual({
      chatEntries: OTHER,
      chatHistoryStatus: 'loaded',
      chatClearing: true,
      chatHistoryNotice: null,
      notice: null,
    });
    history.clearCall(1).resolve();
    await clearB;
    expect(history.clears.map(({ mapId }) => mapId)).toStrictEqual(['m1', 'm2']);
    expect(historyOf(store)).toMatchObject({ chatEntries: [], chatClearing: false });
  });

  it('shows the load failure in the panel, keeps sending and reads again on the next opening', async () => {
    const panel = setup();
    const { store, history } = panel;
    open(store);
    history.listCall(0).reject(new Error('network'));
    await flush();
    expect(historyOf(store)).toStrictEqual({
      chatEntries: [],
      chatHistoryStatus: 'failed',
      chatClearing: false,
      chatHistoryNotice: LOAD_FAILED,
      notice: null,
    });
    const chat = startChat(panel);
    expect(store.getState().generating).toBe(true);
    await chat.end();
    expect(store.getState().chatEntries).toStrictEqual([SENT]);
    reopen(store);
    expect(history.lists).toHaveLength(2);
    // The text stays while the next read runs and goes with its success.
    expect(historyOf(store)).toMatchObject({
      chatHistoryStatus: 'loading',
      chatHistoryNotice: LOAD_FAILED,
    });
    history.listCall(1).resolve([...STORED, SENT]);
    await flush();
    expect(historyOf(store)).toStrictEqual({
      chatEntries: [...STORED, SENT],
      chatHistoryStatus: 'loaded',
      chatClearing: false,
      chatHistoryNotice: null,
      notice: null,
    });
  });

  it('shows the session-expiry notice for a 401 read and reads again on the next opening', async () => {
    const { store, history } = setup();
    open(store);
    history.listCall(0).reject(new Error('network'));
    await flush();
    reopen(store);
    history.listCall(1).reject(new StorageUnauthorizedError('GET /api/maps/m1/chat returned 401'));
    await flush();
    expect(historyOf(store)).toStrictEqual({
      chatEntries: [],
      chatHistoryStatus: 'idle',
      chatClearing: false,
      chatHistoryNotice: null,
      notice: SESSION_EXPIRED,
    });
    reopen(store);
    expect(history.lists).toHaveLength(3);
  });

  it('does not read on reopening during a chat session, and reads on the next opening after it', async () => {
    const panel = setup();
    const { store, history } = panel;
    open(store);
    history.listCall(0).reject(new Error('network'));
    await flush();
    const chat = startChat(panel);
    reopen(store);
    expect(history.lists).toHaveLength(1);
    expect(store.getState().chatHistoryStatus).toBe('failed');
    await chat.end();
    reopen(store);
    expect(history.lists).toHaveLength(2);
  });

  it('reads on the first opening during a Grow session', async () => {
    const { store, source, history } = setup();
    const done = store.getState().grow('expand', 'p');
    expect(store.getState().generating).toBe(true);
    open(store);
    expect(history.lists).toHaveLength(1);
    source.growRun(0).finish();
    await done;
  });

  it('lists a turn settled during the read after the read entries', async () => {
    const panel = setup();
    const { store, history } = panel;
    open(store);
    await startChat(panel).end();
    history.listCall(0).resolve(STORED);
    await flush();
    expect(store.getState().chatEntries).toStrictEqual([...STORED, SENT]);
  });

  it('reads nothing and throws nothing without a ChatHistory', () => {
    const { store } = setup(false);
    open(store);
    reopen(store);
    expect(historyOf(store)).toMatchObject({ chatHistoryStatus: 'idle', chatHistoryNotice: null });
  });
});

describe('clearing the stored history', () => {
  it('clears through the port and leaves the map and undo alone', async () => {
    const panel = setup();
    const { store, history } = panel;
    await loadStored(panel);
    await startChat(panel).end();
    expect(currentMap(store)).toStrictEqual(AFTER_ADD);
    const cleared = store.getState().clearChat();
    expect(store.getState().chatClearing).toBe(true);
    expect(history.clears.map(({ mapId }) => mapId)).toStrictEqual(['m1']);
    history.clearCall(0).resolve();
    await expect(cleared).resolves.toBeUndefined();
    expect(historyOf(store)).toStrictEqual({
      chatEntries: [],
      chatHistoryStatus: 'loaded',
      chatClearing: false,
      chatHistoryNotice: null,
      notice: null,
    });
    expect(currentMap(store)).toStrictEqual(AFTER_ADD);
    expect(store.getState()).toMatchObject({ canUndo: true, canRedo: false });
    store.getState().undo();
    expect(currentMap(store)).toStrictEqual(sampleMap());
  });

  it('clears an unread history: the cleared list counts as read', async () => {
    const { store, history } = setup();
    const cleared = store.getState().clearChat();
    history.clearCall(0).resolve();
    await cleared;
    expect(historyOf(store)).toMatchObject({ chatEntries: [], chatHistoryStatus: 'loaded' });
    open(store);
    expect(history.lists).toHaveLength(0);
  });

  it('clears after a failed read and drops the load-failure text when it starts', async () => {
    const { store, history } = setup();
    open(store);
    history.listCall(0).reject(new Error('network'));
    await flush();
    const cleared = store.getState().clearChat();
    expect(historyOf(store)).toMatchObject({ chatClearing: true, chatHistoryNotice: null });
    history.clearCall(0).resolve();
    await cleared;
    expect(historyOf(store)).toMatchObject({
      chatHistoryStatus: 'loaded',
      chatHistoryNotice: null,
    });
    reopen(store);
    expect(history.lists).toHaveLength(1);
  });

  it('keeps the list and shows the clear failure, which the next clear drops when it starts', async () => {
    const panel = setup();
    const { store, history } = panel;
    await loadStored(panel);
    const failed = store.getState().clearChat();
    history.clearCall(0).reject(new Error('network'));
    await expect(failed).resolves.toBeUndefined();
    expect(historyOf(store)).toStrictEqual({
      chatEntries: STORED,
      chatHistoryStatus: 'loaded',
      chatClearing: false,
      chatHistoryNotice: CLEAR_FAILED,
      notice: null,
    });
    const retried = store.getState().clearChat();
    expect(store.getState().chatHistoryNotice).toBeNull();
    history.clearCall(1).resolve();
    await retried;
    expect(store.getState().chatEntries).toStrictEqual([]);
  });

  it('keeps the list and shows the session-expiry notice instead for a 401 clear', async () => {
    const panel = setup();
    const { store, history } = panel;
    await loadStored(panel);
    const cleared = store.getState().clearChat();
    history.clearCall(0).reject(new StorageUnauthorizedError('DELETE /api/maps/m1/chat 401'));
    await expect(cleared).resolves.toBeUndefined();
    expect(historyOf(store)).toStrictEqual({
      chatEntries: STORED,
      chatHistoryStatus: 'loaded',
      chatClearing: false,
      chatHistoryNotice: null,
      notice: SESSION_EXPIRED,
    });
  });

  it('keeps a turn settled during the clear', async () => {
    const panel = setup();
    const { store, history } = panel;
    await loadStored(panel);
    const cleared = store.getState().clearChat();
    await startChat(panel).end();
    expect(store.getState().chatEntries).toStrictEqual([...STORED, SENT]);
    history.clearCall(0).resolve();
    await cleared;
    expect(store.getState().chatEntries).toStrictEqual([SENT]);
  });

  it('refuses without a map before anything else', () => {
    const history = new FakeChatHistory();
    const store = createEditorStore({ chatHistory: history });
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.clearChat();
      }),
      'no-map',
    );
    expect(history.clears).toHaveLength(0);
  });

  it('refuses during a chat session, before a missing ChatHistory', async () => {
    const panel = setup(false);
    const chat = startChat(panel);
    expectStoreError(
      expectUnchanged(panel.store, (state) => {
        void state.clearChat();
      }),
      'generating',
    );
    await chat.end();
  });

  it('refuses during a chat session and during Grow with no clear request', async () => {
    const panel = setup();
    const { store, source, history } = panel;
    await loadStored(panel);
    const chat = startChat(panel);
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.clearChat();
      }),
      'generating',
    );
    await chat.end();
    const grown = store.getState().grow('expand', 'p');
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.clearChat();
      }),
      'generating',
    );
    source.growRun(0).finish();
    await grown;
    expect(history.clears).toHaveLength(0);
  });

  it('refuses without a ChatHistory', () => {
    const { store } = setup(false);
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.clearChat();
      }),
      'no-source',
    );
  });

  it('refuses while the history is read and while a clear runs', async () => {
    const { store, history } = setup();
    open(store);
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.clearChat();
      }),
      'history-busy',
    );
    history.listCall(0).resolve(STORED);
    await flush();
    const cleared = store.getState().clearChat();
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.clearChat();
      }),
      'history-busy',
    );
    expect(history.clears).toHaveLength(1);
    history.clearCall(0).resolve();
    await cleared;
  });

  it('reads nothing on an opening while a clear runs', async () => {
    const { store, history } = setup();
    const cleared = store.getState().clearChat();
    open(store);
    expect(history.lists).toHaveLength(0);
    history.clearCall(0).reject(new Error('network'));
    await cleared;
    reopen(store);
    expect(history.lists).toHaveLength(1);
  });
});

describe('loading older chat pages', () => {
  const latest = [SUMMARY, SECOND];

  function clearSuccessfully(store: Store, history: FakeChatHistory) {
    const clear = store.getState().clearChat();
    history.clearCall(0).resolve();
    return clear;
  }

  async function paged() {
    const panel = setup();
    const { store, history } = panel;
    const { loadOlderChat: older } = store.getState();
    open(store);
    older();
    expect(history.lists.map(({ before }) => before)).toStrictEqual([undefined]);
    history.listCall(0).resolve(latest, true);
    await flush();
    expect(store.getState()).toMatchObject({ chatEntries: latest, chatHasMore: true });
    return { ...panel, older };
  }

  it('prepends once before a divider, retaining settled turns and cached pages across openings', async () => {
    const panel = await paged();
    const { store, history, older } = panel;
    older();
    older();
    expect(history.lists).toHaveLength(2);
    expect(history.listCall(1)).toMatchObject({ before: 's-2', mapId: 'm1' });
    expect(store.getState().chatOlderStatus).toBe('loading');
    const page = [FIRST, { ...SUMMARY, id: 's-1a' }, { ...SECOND, id: 's-1b' }];
    const listed = [...page, SUMMARY, SECOND];
    history.listCall(1).resolve(page, true);
    await flush();
    reopen(store);
    expect(store.getState()).toMatchObject({ chatEntries: listed, chatHasMore: true });
    older();
    expect(history.listCall(2).before).toBe('s-1');
    await startChat(panel).end();
    const earliest = { ...FIRST, id: 's-0' };
    history.listCall(2).resolve([earliest]);
    await flush();
    reopen(store);
    older();
    expect(history.lists).toHaveLength(3);
    expect(store.getState()).toMatchObject({
      chatEntries: [earliest, ...listed, SENT],
      chatOlderStatus: 'idle',
      chatHasMore: false,
    });
  });

  it('waits for Chat but reads during Grow, adding no divider for a summary stored this visit', async () => {
    const panel = await paged();
    const { store, source, history, older } = panel;
    const chat = startChat(panel);
    older();
    expect(history.lists).toHaveLength(1);
    await chat.end();
    reopen(store);
    expect(store.getState()).toMatchObject({ chatEntries: [...latest, SENT], chatHasMore: true });
    const done = store.getState().grow('expand', 'p');
    older();
    expect(history.lists).toHaveLength(2);
    expect(history.listCall(1).before).toBe('s-2');
    history.listCall(1).resolve([FIRST]);
    source.growRun(0).finish();
    await done;
    await flush();
    expect(store.getState().chatEntries).toStrictEqual([...STORED, SENT]);
  });

  it('keeps older failure across failed clear and sent turn, retries the cursor, reports only expiry on 401', async () => {
    const panel = await paged();
    const { store, history, older } = panel;
    const before = historyOf(store);
    older();
    history.listCall(1).reject(new Error('network'));
    await flush();
    expect(store.getState().chatOlderStatus).toBe('failed');
    expect(historyOf(store)).toStrictEqual(before);
    const clear = store.getState().clearChat();
    older();
    expect(history.lists).toHaveLength(2);
    history.clearCall(0).reject(new Error('offline'));
    await clear;
    await startChat(panel).end();
    expect(store.getState().chatOlderStatus).toBe('failed');
    older();
    expect(store.getState().chatOlderStatus).toBe('loading');
    expect(history.listCall(2).before).toBe('s-2');
    history.listCall(2).reject(new StorageUnauthorizedError('401'));
    await flush();
    expect(store.getState()).toMatchObject({
      chatEntries: [...latest, SENT],
      chatHasMore: true,
      chatOlderStatus: 'idle',
      notice: SESSION_EXPIRED,
      noticeAction: { kind: 'relogin' },
    });
  });

  it.each(['close', 'clear'])('drops an older-page failure on %s', async (action) => {
    const { store, history, older } = await paged();
    older();
    history.listCall(1).reject(new Error('network'));
    await flush();
    expect(store.getState().chatOlderStatus).toBe('failed');
    if (action === 'close') store.getState().setChatOpen(false);
    else await clearSuccessfully(store, history);
    older();
    expect(history.lists).toHaveLength(2);
    expect(store.getState().chatOlderStatus).toBe('idle');
  });

  describe.each(['close', 'clear', 'map'])('after %s', (action) => {
    it.each(['resolve', 'reject', '401'])(
      'drops stale %s even after reopening',
      async (outcome) => {
        const { store, history, older } = await paged();
        older();
        if (action === 'map') store.getState().load(MAP_B);
        if (action === 'clear') await clearSuccessfully(store, history);
        if (action === 'close') reopen(store);
        else open(store);
        expect(store.getState()).toMatchObject({
          chatEntries: action === 'close' ? latest : [],
          chatOlderStatus: 'idle',
          chatHasMore: action === 'close',
        });
        older();
        const before = store.getState();
        expect(before.chatOlderStatus).toBe(action === 'close' ? 'loading' : 'idle');
        const late = history.listCall(1);
        if (outcome === 'resolve') late.resolve([FIRST]);
        else late.reject(outcome === '401' ? new StorageUnauthorizedError('401') : new Error());
        await flush();
        expect(store.getState()).toBe(before);
        if (action === 'close') {
          history.listCall(2).resolve([FIRST]);
          await flush();
          expect(store.getState().chatEntries).toStrictEqual(STORED);
        }
      },
    );
  });

  it.each(['older then clear', 'older then failure', 'failure then older'])(
    'preserves just the right entries when reads overlap a clear: %s',
    async (order) => {
      const panel = await paged();
      const { store, history, older } = panel;
      older();
      const clear = store.getState().clearChat();
      await startChat(panel).end();
      if (order === 'failure then older') {
        history.clearCall(0).reject(new Error());
        await clear;
      }
      history.listCall(1).resolve([FIRST], true);
      await flush();
      expect(store.getState().chatEntries).toStrictEqual([...STORED, SENT]);
      const success = order === 'older then clear';
      if (success) history.clearCall(0).resolve();
      if (order === 'older then failure') history.clearCall(0).reject(new Error());
      await clear;
      expect(store.getState()).toMatchObject({
        chatEntries: success ? [SENT] : [...STORED, SENT],
        chatHasMore: !success,
        chatOlderStatus: 'idle',
        chatHistoryNotice: success ? null : CLEAR_FAILED,
      });
    },
  );
});
