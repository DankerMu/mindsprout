import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  currentMap,
  expectUnchanged,
  NOW,
  RENAME_A,
  scriptedIds,
  type Store,
} from '../../../../../tests/support/editor-store';
import { FakeAiSource, type FakeRun } from '../../../../../tests/support/generate-source';
import { mapOf, node, sampleMap } from '../../../../../tests/support/map-domain';
import { RecordingRepository } from '../../../../../tests/support/map-repository-stub';
import type { ChatChanges } from '../../domain/chat-history';
import { GenerateError } from '../../domain/errors';
import type { ChatInput } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap } from '../../domain/types';
import { History } from '../history/history';
import {
  AUTOSAVE_DELAY_MS,
  createEditorStore,
  EditorStoreError,
  type EditorState,
  type EditorStoreErrorCode,
} from './editor-store';

// chat-panel 10.4 (design D11, "#579 triage" Revision 1) through the public editor store over the
// real History and reducer and the scripted AiSource. Expected maps and entries are independent
// literals from the spec, never derived by running the streamed ops. Failure statuses and notices
// belong to 10.5 (chat-failure.test.ts): only the invariants every end path shares are here.

// Sent as typed: the store trims only to decide blankness.
const MESSAGE = '  把 A 标红\n';
const NONE: ChatChanges = { added: 0, updated: 0, deleted: 0, moved: 0 };
const ADD_N: TreeOp = { op: 'add_children', parentId: 'r', children: [{ id: 'n', text: 'N' }] };
// r ─ (p ─ (a, b), n)          f1 @ (10, 20) ─ fc
const AFTER_ADD = mapOf(
  node('r', [node('p', [node('a'), node('b')]), node('n')]),
  node('f1', [node('fc')], { position: { x: 10, y: 20 } }),
);

// Revision 1 item 5, on every publication of every store setup() makes: the pending turn settles
// in the same set() that releases the lock, never before it and never after it. So does the end
// of the turn: the session lists its entry only by the set() that releases the lock, and the draft
// changes only when the lock flips (emptied on send, returned on a dropped turn) or through type().
// These stores have no ChatHistory: a stored-history read lists entries apart from any lock flip.
const lockstepBreaks: string[] = [];
let typing = false;

function type(store: Store, draft: string): void {
  typing = true;
  store.getState().setChatDraft(draft);
  typing = false;
}

// The end of the turn: the listed entry and a changed draft travel with a lock flip.
function endBreaks(state: EditorState, previous: EditorState): string[] {
  const breaks: string[] = [];
  const released = previous.generating && !state.generating;
  if (state.chatEntries !== previous.chatEntries && !released) breaks.push('listed apart');
  const flipped = state.generating !== previous.generating;
  if (state.chatDraft !== previous.chatDraft && !flipped && !typing) breaks.push('draft apart');
  return breaks;
}

function watchLockstep(store: Store): void {
  store.subscribe((state, previous) => {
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
  before: MindMap;
}

function setup(map: MindMap = sampleMap(), repository?: RecordingRepository): Chatting {
  const source = new FakeAiSource();
  const store = createEditorStore({
    now: () => new Date(NOW),
    newId: scriptedIds('t1', 't2', 't3'),
    generateSource: source,
    ...(repository === undefined ? {} : { repository }),
  });
  store.getState().load(map);
  watchLockstep(store);
  return { store, source, before: structuredClone(currentMap(store)) };
}

function send(
  chatting: Chatting,
  message = MESSAGE,
): { done: Promise<void>; run: FakeRun<ChatInput> } {
  type(chatting.store, message);
  const done = chatting.store.getState().sendChat();
  return { done, run: chatting.source.chatRun(chatting.source.chatRuns.length - 1) };
}

function text(run: FakeRun<ChatInput>, delta: string): Promise<void> {
  return run.pushEvent({ type: 'text', delta });
}

function changes(run: FakeRun<ChatInput>, counts: ChatChanges = NONE): Promise<void> {
  return run.pushEvent({ type: 'changes', changes: counts });
}

function chatOf(store: Store) {
  const { chatOpen, chatEntries, chatPending, chatDraft, generating } = store.getState();
  return { chatOpen, chatEntries, chatPending, chatDraft, generating };
}

function turn(assistantText: string, status: string, counts: ChatChanges | null, id = 't1') {
  return {
    id,
    kind: 'turn',
    userText: MESSAGE,
    assistantText,
    changes: counts,
    status,
    createdAt: NOW,
  };
}

function expectStoreError(error: unknown, code: EditorStoreErrorCode): void {
  expect(error).toBeInstanceOf(EditorStoreError);
  expect((error as EditorStoreError).code).toBe(code);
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

// Nothing arrived: no entry, the message back in the input, map and History untouched.
function expectMessageReturned({ store, before }: Chatting): void {
  expect(currentMap(store)).toStrictEqual(before);
  expectUnlocked(store, false);
  expect(chatOf(store)).toMatchObject({ chatEntries: [], chatDraft: MESSAGE });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  expect(lockstepBreaks.splice(0)).toStrictEqual([]);
});

describe('a chat turn', () => {
  it('starts closed and empty', () => {
    expect(chatOf(setup().store)).toStrictEqual({
      chatOpen: false,
      chatEntries: [],
      chatPending: null,
      chatDraft: '',
      generating: false,
    });
  });

  it('applies add, update, delete and move as one undo step and lists the turn on changes', async () => {
    const beginGroup = vi.spyOn(History.prototype, 'beginGroup');
    const chatting = setup();
    const { store } = chatting;
    const { done, run } = send(chatting);
    expect(beginGroup).toHaveBeenCalledTimes(1);
    expect(beginGroup).toHaveBeenCalledWith('chat');
    await text(run, '好的');
    await run.push(ADD_N);
    await run.push({ op: 'update_node', id: 'a', note: '注', color: 'red' });
    await run.push({ op: 'delete_node', id: 'f1' });
    await run.push({ op: 'move_node', id: 'b', newParentId: 'n' });
    expect(chatOf(store)).toMatchObject({
      generating: true,
      chatPending: { message: MESSAGE, reply: '好的' },
    });
    expect(store.getState().groupOpen).toBe(true);

    const counts = { added: 1, updated: 1, deleted: 2, moved: 1 };
    await changes(run, counts);
    await done;
    const after = mapOf(
      node('r', [node('p', [node('a', [], { note: '注', color: 'red' })]), node('n', [node('b')])]),
    );
    expect(currentMap(store)).toStrictEqual(after);
    expectUnlocked(store, true);
    expect(store.getState().chatEntries).toStrictEqual([turn('好的', 'completed', counts)]);
    expect(run.signal.aborted).toBe(false);

    const entries = store.getState().chatEntries;
    store.getState().undo();
    expect(currentMap(store)).toStrictEqual(chatting.before);
    expect(store.getState()).toMatchObject({ canUndo: false, canRedo: true });
    store.getState().redo();
    expect(currentMap(store)).toStrictEqual(after);
    expect(store.getState()).toMatchObject({ canUndo: true, canRedo: false });
    expect(store.getState().chatEntries).toBe(entries);
  });

  it('a text-only reply leaves no History entry and keeps an existing redo', async () => {
    const chatting = setup();
    const { store, before } = chatting;
    store.getState().dispatch(RENAME_A);
    store.getState().dispatch(ADD_N);
    store.getState().undo();
    const afterA = currentMap(store);
    const { done, run } = send(chatting);
    await text(run, '只是回答');
    await changes(run);
    await done;

    expect(currentMap(store)).toBe(afterA);
    expect(store.getState()).toMatchObject({ canUndo: true, canRedo: true, generating: false });
    expect(store.getState().chatEntries).toStrictEqual([turn('只是回答', 'completed', NONE)]);
    store.getState().undo();
    expect(currentMap(store)).toStrictEqual(before);
  });

  it('appends text in arrival order around an op', async () => {
    const chatting = setup();
    const { store } = chatting;
    const { done, run } = send(chatting);
    await text(run, 'a');
    expect(store.getState().chatPending).toStrictEqual({ message: MESSAGE, reply: 'a' });
    await run.push(ADD_N);
    expect(currentMap(store)).toStrictEqual(AFTER_ADD);
    expect(store.getState().chatPending).toStrictEqual({ message: MESSAGE, reply: 'a' });
    await text(run, 'b');
    expect(store.getState().chatPending).toStrictEqual({ message: MESSAGE, reply: 'ab' });
    await changes(run);
    await done;
    expect(store.getState().chatEntries).toStrictEqual([turn('ab', 'completed', NONE)]);
  });

  it('sends the selection and message taken at send time, emptying the draft in one publication', async () => {
    const chatting = setup();
    const { store, before } = chatting;
    store.getState().setSelection(['a', 'b']);
    const published: Partial<EditorState>[] = [];
    store.subscribe(({ generating, chatPending, chatDraft }) => {
      published.push({ generating, chatPending, chatDraft });
    });
    const { done, run } = send(chatting);
    expect(published.at(-1)).toStrictEqual({
      generating: true,
      chatPending: { message: MESSAGE, reply: '' },
      chatDraft: '',
    });
    expect(published).toHaveLength(2);

    store.getState().select('fc');
    await run.push({ op: 'add_children', parentId: 'a', children: [{ id: 'n', text: 'N' }] });
    expect(run.input).toStrictEqual({
      mapId: 'm1',
      message: MESSAGE,
      title: '导图',
      roots: before.roots,
      selectedIds: ['a', 'b'],
    });
    expect(store.getState().selectedIds).toStrictEqual(['fc']);
    await changes(run);
    await done;
  });

  it('never renames the map, even for an update of the primary root of 新导图', async () => {
    const chatting = setup({ ...mapOf(node('r')), title: '新导图' });
    const { done, run } = send(chatting);
    await run.push({ op: 'update_node', id: 'r', text: '新的根' });
    await changes(run);
    await done;
    expect(currentMap(chatting.store)).toStrictEqual({
      ...mapOf(node('r', [], { text: '新的根' })),
      title: '新导图',
    });
  });
});

describe('ordered chat refusals', () => {
  it('refuses no-map first, before no-source', () => {
    const store = createEditorStore();
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.sendChat();
      }),
      'no-map',
    );
  });

  it('refuses no-source before an open edit and a blank message', () => {
    const store = createEditorStore();
    store.getState().load(sampleMap());
    store.getState().startEdit('a');
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.sendChat();
      }),
      'no-source',
    );
  });

  it('refuses a second send during a chat session with no second request', async () => {
    const chatting = setup();
    const { done, run } = send(chatting);
    // The draft is blank again after the send: generating is refused before blank-message.
    expect(chatting.store.getState().chatDraft).toBe('');
    expectStoreError(
      expectUnchanged(chatting.store, (state) => {
        void state.sendChat();
      }),
      'generating',
    );
    expect(chatting.source.chatRuns).toHaveLength(1);
    await changes(run);
    await done;
  });

  it.each([
    [
      'a rename',
      (state: EditorState) => {
        state.startEdit('a');
      },
    ],
    ['a creation', (state: EditorState) => state.createNode('a')],
  ])('refuses already-editing during %s before a blank message', (_label, edit) => {
    const { store, source } = setup();
    edit(store.getState());
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.sendChat();
      }),
      'already-editing',
    );
    expect(source.chatRuns).toHaveLength(0);
  });

  it.each(['', ' \n\t '])('refuses the blank message %j with no request', (blank) => {
    const { store, source } = setup();
    type(store, blank);
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.sendChat();
      }),
      'blank-message',
    );
    expect(source.chatRuns).toHaveLength(0);
  });
});

describe('the shared AI session lock', () => {
  const locked: Record<string, (state: EditorState) => void> = {
    generate: (state) => void state.generate('主题'),
    grow: (state) => void state.grow('expand', 'a'),
    importText: (state) => void state.importText('文本', 'node', 'a'),
    dispatch: (state) => {
      state.dispatch(RENAME_A);
    },
    undo: (state) => {
      state.undo();
    },
    createNode: (state) => state.createNode('a'),
  };

  it.each(Object.entries(locked))('%s is refused during chat with no request', async (_n, act) => {
    const chatting = setup();
    chatting.store.getState().dispatch(RENAME_A);
    const { done, run } = send(chatting);
    await run.push(ADD_N);
    expectStoreError(expectUnchanged(chatting.store, act), 'generating');
    const { runs, growRuns, importRuns } = chatting.source;
    expect([runs, growRuns, importRuns]).toStrictEqual([[], [], []]);
    await changes(run);
    await done;
  });

  it.each([
    ['Generate', (state: EditorState) => state.generate('主题')],
    ['Grow', (state: EditorState) => state.grow('expand', 'r')],
    ['Import', (state: EditorState) => state.importText('文本', 'map')],
  ])('sendChat is refused during %s with no chat request', async (_label, begin) => {
    const chatting = setup({ ...mapOf(node('r')), title: '新导图' });
    const { store, source } = chatting;
    type(store, '你好');
    const done = begin(store.getState());
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.sendChat();
      }),
      'generating',
    );
    expect(source.chatRuns).toHaveLength(0);
    expect(store.getState().chatDraft).toBe('你好');
    store.getState().stopGeneration();
    [...source.runs, ...source.growRuns, ...source.importRuns].forEach((run) => {
      run.finish();
    });
    await done;
  });
});

describe('Stop and leaving', () => {
  it('Stop before any event changes nothing and returns the message to the input', async () => {
    const chatting = setup();
    const { done, run } = send(chatting);
    chatting.store.getState().stopGeneration();
    expect(run.signal.aborted).toBe(true);
    run.finish();
    await done;
    expectMessageReturned(chatting);
    expect(chatting.store.getState().notice).toBeNull();
  });

  it('Stop after text only lists the partial reply as stopped with no History entry', async () => {
    const chatting = setup();
    const { store } = chatting;
    const { done, run } = send(chatting);
    await text(run, '部分');
    store.getState().stopGeneration();
    run.finish();
    await done;
    expect(currentMap(store)).toStrictEqual(chatting.before);
    expectUnlocked(store, false);
    expect(chatOf(store)).toMatchObject({
      chatEntries: [turn('部分', 'stopped', null)],
      chatDraft: '',
    });
    expect(store.getState().notice).toBeNull();
  });

  it.each([true, false])(
    'Stop after text and an op keeps one undo step (panel open: %s); late events are ignored',
    async (open) => {
      const chatting = setup();
      const { store } = chatting;
      store.getState().setChatOpen(open);
      const { done, run } = send(chatting);
      await text(run, '先加');
      await run.push(ADD_N);
      store.getState().stopGeneration();
      expect(run.signal.aborted).toBe(true);
      await text(run, '迟到');
      await done;

      expect(currentMap(store)).toStrictEqual(AFTER_ADD);
      expectUnlocked(store, true);
      expect(chatOf(store)).toMatchObject({
        chatOpen: open,
        chatEntries: [turn('先加', 'stopped', null)],
      });
      expect(store.getState().notice).toBeNull();
      store.getState().undo();
      expect(currentMap(store)).toStrictEqual(chatting.before);
    },
  );

  it('leaving (Stop, then flush) saves the partial map through the normal save path', async () => {
    const repository = new RecordingRepository();
    const chatting = setup(sampleMap(), repository);
    const { done, run } = send(chatting);
    await run.push(ADD_N);
    chatting.store.getState().stopGeneration();
    await chatting.store.getState().flush();
    run.finish();
    await done;
    expect(repository.puts).toStrictEqual([{ ...AFTER_ADD, updatedAt: NOW }]);
    // An op alone counts as arrived: the turn is listed with an empty reply, the input stays empty.
    expect(chatOf(chatting.store)).toMatchObject({
      chatEntries: [turn('', 'stopped', null)],
      chatDraft: '',
    });
  });

  it('load during a session forgets the turn, the entries and the draft but not the open flag', async () => {
    const chatting = setup();
    const { store } = chatting;
    store.getState().setChatOpen(true);
    const first = send(chatting);
    await changes(first.run);
    await first.done;
    const { done, run } = send(chatting);
    await text(run, '一半');
    store.getState().load(sampleMap());
    expect(run.signal.aborted).toBe(true);
    expect(chatOf(store)).toStrictEqual({
      chatOpen: true,
      chatEntries: [],
      chatPending: null,
      chatDraft: '',
      generating: false,
    });
    await text(run, '迟到');
    await done;
    expect(store.getState().chatPending).toBeNull();
  });
});

describe('the open flag', () => {
  it('closing and reopening changes neither the session nor the pending turn', async () => {
    const chatting = setup();
    const { store } = chatting;
    store.getState().setChatOpen(true);
    const { done, run } = send(chatting);
    await text(run, '一');
    const pending = store.getState().chatPending;
    store.getState().setChatOpen(false);
    expect(chatOf(store)).toMatchObject({ chatOpen: false, generating: true });
    expect(store.getState().chatPending).toBe(pending);
    expect(run.signal.aborted).toBe(false);

    await run.push(ADD_N);
    await text(run, '二');
    expect(currentMap(store)).toStrictEqual(AFTER_ADD);
    expect(chatOf(store)).toMatchObject({
      generating: true,
      chatPending: { message: MESSAGE, reply: '一二' },
    });
    const grown = store.getState().chatPending;
    store.getState().setChatOpen(true);
    expect(store.getState().chatPending).toBe(grown);
    store.getState().setChatOpen(false);
    expect(store.getState().generating).toBe(true);

    await changes(run, { ...NONE, added: 1 });
    await done;
    expect(chatOf(store)).toMatchObject({
      chatOpen: false,
      generating: false,
      chatPending: null,
      chatEntries: [turn('一二', 'completed', { ...NONE, added: 1 })],
    });
  });
});

describe('autosave and other endings', () => {
  it('autosave waits for the session to end; a text-only turn saves nothing', async () => {
    vi.useFakeTimers();
    const repository = new RecordingRepository();
    const chatting = setup(sampleMap(), repository);
    const first = send(chatting);
    await first.run.push(ADD_N);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    await text(first.run, '加了');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toStrictEqual([]);
    await changes(first.run);
    await first.done;
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toStrictEqual([{ ...AFTER_ADD, updatedAt: NOW }]);

    const second = send(chatting);
    await text(second.run, '只回答');
    await changes(second.run);
    await second.done;
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toHaveLength(1);
  });

  it('a stream that ends without changes after text settles like Stop', async () => {
    const chatting = setup();
    const { done, run } = send(chatting);
    await text(run, '没说完');
    run.finish();
    await done;
    expectUnlocked(chatting.store, false);
    expect(chatting.store.getState().chatEntries).toStrictEqual([turn('没说完', 'stopped', null)]);
  });

  it('a stream that ends with nothing returns the message to the input', async () => {
    const chatting = setup();
    const { done, run } = send(chatting);
    run.finish();
    await done;
    expectMessageReturned(chatting);
  });

  it('a failure before anything arrived unlocks and returns the message', async () => {
    const chatting = setup();
    const { done, run } = send(chatting);
    run.fail(new GenerateError('network'));
    await done;
    expectMessageReturned(chatting);
  });

  it('a failure after an op keeps one undo step and the partial reply', async () => {
    const chatting = setup();
    const { store } = chatting;
    const { done, run } = send(chatting);
    await text(run, '加一个');
    await run.push(ADD_N);
    run.fail(new GenerateError('provider-error'));
    await done;
    expect(currentMap(store)).toStrictEqual(AFTER_ADD);
    expectUnlocked(store, true);
    expect(store.getState().chatEntries).toMatchObject([{ assistantText: '加一个' }]);
  });

  it('a reducer rejection restores the map with no History entry, aborts and unlocks', async () => {
    const chatting = setup();
    const { store } = chatting;
    const { done, run } = send(chatting);
    await text(run, '改');
    await run.push(ADD_N);
    await run.push({ op: 'delete_node', id: 'missing' });
    await done;
    expect(run.abortedAtReturn).toBe(true);
    expect(currentMap(store)).toStrictEqual(chatting.before);
    expectUnlocked(store, false);
    expect(store.getState().chatEntries).toMatchObject([{ assistantText: '改' }]);
  });

  it('a source defect rejects the send and still settles the turn', async () => {
    const chatting = setup();
    const defect = new Error('source defect');
    const { done, run } = send(chatting);
    run.fail(defect);
    await expect(done).rejects.toBe(defect);
    expectMessageReturned(chatting);
  });
});
