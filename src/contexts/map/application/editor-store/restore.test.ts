import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeChatHistory, type HeldCall } from '../../../../../tests/support/chat-history';
import {
  ADD_C,
  dataOf,
  expectUnchanged,
  RENAME_A,
  scriptedIds,
  type Store,
} from '../../../../../tests/support/editor-store';
import { FakeAiSource } from '../../../../../tests/support/generate-source';
import { mapOf, node, sampleMap, undo as applied } from '../../../../../tests/support/map-domain';
import { sessionPorts } from '../../../../../tests/support/map-fetch';
import { heldResult } from '../../../../../tests/support/map-library';
import { RecordingRepository } from '../../../../../tests/support/map-repository-stub';
import {
  GenerateError,
  StorageUnauthorizedError,
  UnsupportedSchemaVersionError,
} from '../../domain/errors';
import type { MapVersions, MapVersionSummary } from '../../domain/map-versions';
import type { MindMap } from '../../domain/types';
import { HistoryError } from '../history/history';
import {
  AUTOSAVE_DELAY_MS,
  createEditorStore,
  EditorStoreError,
  type EditorState,
} from './editor-store';

// Design D8 "Restore sequence" and "Restore in flight"; specs map-versions "Restoring replaces the
// editor's document", "A restore in flight holds the dialog" and "A failed restore changes nothing
// in the editor" — restoreVersion through the createEditorStore public API, with the recording
// stub MapRepository, a held versions fake and vi fake timers. Texts are copied from the specs; the
// time is formatTimestamp's zh-CN form of VERSION.createdAt in the pinned UTC zone.

const VERSION = { id: '12', createdAt: '2026-12-20T10:00:00.000Z', nodeCount: 2 };
const RESTORED = '已恢复到 2026年12月20日 10:00 的版本';
const SESSION_EXPIRED = {
  notice: '登录已过期，请在新标签页重新登录后继续编辑',
  noticeLevel: 'warning',
  noticeAction: { kind: 'relogin' },
};
// What the route answers: the version's roots, a server-set updatedAt, the rest as stored.
const ANSWER: MindMap = { ...mapOf(node('r', [node('v')])), updatedAt: '2026-12-22T09:00:00.000Z' };

type HeldRestore = HeldCall<MindMap | undefined> & { readonly versionId: string };

class FakeVersions implements MapVersions {
  readonly restores: HeldRestore[] = [];

  list(): Promise<MapVersionSummary[]> {
    return Promise.reject(new Error('the store never lists'));
  }

  restore(mapId: string, versionId: string): Promise<MindMap | undefined> {
    return new Promise((resolve, reject) => {
      this.restores.push({ mapId, versionId, resolve, reject });
    });
  }

  call(index: number): HeldRestore {
    const call = this.restores[index];
    if (call === undefined) throw new Error(`expected restore call #${String(index)}`);
    return call;
  }
}

function restoring(options: Parameters<typeof createEditorStore>[0] = {}) {
  const repository = new RecordingRepository();
  const versions = new FakeVersions();
  const store = createEditorStore({ newId: scriptedIds('n1'), repository, versions, ...options });
  store.getState().load(sampleMap());
  return { store, repository, versions };
}

// Two edits, one undone, node a selected: both history stacks and the selection are non-empty.
function edit(store: Store): void {
  const state = store.getState();
  state.dispatch(RENAME_A);
  state.dispatch(ADD_C);
  state.undo();
  state.select('a');
}

// The edits of edit(), saved: no write is pending when the restore starts.
async function savedEdits() {
  const setup = restoring();
  edit(setup.store);
  await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
  expect(setup.store.getState().saveState).toBe('saved');
  return setup;
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-22T08:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('restoreVersion: the flush, then the restore', () => {
  it.each([
    ['a pending save', 0, null, 'restored'],
    ['a save in flight', AUTOSAVE_DELAY_MS, null, 'restored'],
    ['a pending save', 0, new Error('dropped connection'), 'save-failed'],
    ['a save in flight', AUTOSAVE_DELAY_MS, new Error('dropped connection'), 'save-failed'],
    ['a pending save', 0, new StorageUnauthorizedError('HTTP 401'), 'unauthorized'],
  ])('waits for %s and posts only after it saved (%#)', async (_, wait, failure, outcome) => {
    const { store, repository, versions } = restoring();
    const held = repository.holdNext();
    edit(store);
    await vi.advanceTimersByTimeAsync(wait);
    const before = dataOf(store.getState());
    const restored = store.getState().restoreVersion(VERSION);
    await settle();
    expect(store.getState().restoring).toBe(true);
    expect([repository.puts.length, versions.restores.length]).toStrictEqual([1, 0]);
    if (failure === null) held.resolve();
    else held.reject(failure);
    await settle();
    if (failure === null) {
      expect(versions.restores.map(({ mapId, versionId }) => [mapId, versionId])).toStrictEqual([
        ['m1', '12'],
      ]);
      expect(store.getState().restoring).toBe(true);
      versions.call(0).resolve(ANSWER);
    }

    await expect(restored).resolves.toBe(outcome);
    if (failure === null) return;
    expect(versions.restores).toHaveLength(0);
    const notice = failure instanceof StorageUnauthorizedError ? SESSION_EXPIRED : {};
    expect(dataOf(store.getState())).toStrictEqual({ ...before, ...notice });
    expect(store.getState()).toMatchObject({ saveState: 'failed', restoring: false });
  });

  it('does not overwrite a restored version when a retry of the saved edit failed', async () => {
    const { store, repository, versions } = restoring();
    const first = repository.holdNext();
    const second = repository.holdNext();
    const retry = repository.holdNext();
    const state = store.getState();
    state.dispatch(RENAME_A);
    const olderSave = state.flush();
    state.dispatch(ADD_C);
    const currentSave = state.flush();
    const restored = state.restoreVersion(VERSION);
    await settle();
    expect(store.getState().restoring).toBe(true);
    expect(repository.puts).toHaveLength(2);

    first.reject(new Error('first save failed'));
    await olderSave;
    expect(store.getState().saveState).toBe('failed');
    const leaving = state.flush();
    const earlier = applied(sampleMap(), [RENAME_A]);
    const latest = applied(earlier, [ADD_C]);
    expect(repository.puts.map((map) => map.roots)).toStrictEqual([
      earlier.roots,
      latest.roots,
      latest.roots,
    ]);
    expect(versions.restores).toHaveLength(0);

    second.resolve();
    await currentSave;
    await settle();
    expect(store.getState().saveState).toBe('saved');
    expect(versions.restores).toHaveLength(1);
    retry.reject(new Error('retry failed'));
    await leaving;
    expect(store.getState()).toMatchObject({ saveState: 'failed', restoring: true });
    versions.call(0).resolve(ANSWER);

    await expect(restored).resolves.toBe('restored');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(repository.puts).toHaveLength(3);
    expect(store.getState()).toMatchObject({ map: ANSWER, saveState: 'saved', restoring: false });
  });

  it('posts at once without a repository: there is no save to flush', async () => {
    const versions = new FakeVersions();
    const store = createEditorStore({ versions });
    store.getState().load(sampleMap());
    const restored = store.getState().restoreVersion(VERSION);
    await settle();
    versions.call(0).resolve(ANSWER);
    await expect(restored).resolves.toBe('restored');
  });

  it('replaces the document, clears both histories and the selection, saved without a save', async () => {
    const { store, repository, versions } = await savedEdits();
    const restored = store.getState().restoreVersion(VERSION);
    await settle();
    versions.call(0).resolve(ANSWER);

    await expect(restored).resolves.toBe('restored');
    expect(store.getState()).toMatchObject({
      ...{ map: ANSWER, canUndo: false, canRedo: false, selectedIds: [], primaryId: null },
      ...{ notice: RESTORED, noticeLevel: 'info', noticeAction: null },
      ...{ saveState: 'saved', restoring: false },
    });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 4);
    expect(repository.puts).toHaveLength(1);
  });

  const reject = (error: Error) => (call: HeldRestore) => {
    call.reject(error);
  };
  const answer = (map: MindMap | undefined) => (call: HeldRestore) => {
    call.resolve(map);
  };
  it.each([
    ['500', reject(new Error('HTTP 500')), 'failed', {}],
    ['404', answer(undefined), 'failed', {}],
    ['no response', reject(new Error('request failed')), 'failed', {}],
    ['409', reject(new UnsupportedSchemaVersionError(2, 1)), 'failed', {}],
    ['401', reject(new StorageUnauthorizedError('HTTP 401')), 'unauthorized', SESSION_EXPIRED],
  ])('changes nothing after a restore failed with %s; only 401 raises a notice', async (...row) => {
    const [, fail, outcome, notice] = row;
    const { store, repository, versions } = await savedEdits();
    const before = dataOf(store.getState());
    const restored = store.getState().restoreVersion(VERSION);
    await settle();
    fail(versions.call(0));

    await expect(restored).resolves.toBe(outcome);
    expect(dataOf(store.getState())).toStrictEqual({ ...before, ...notice });
    expect(store.getState()).toMatchObject({ saveState: 'saved', restoring: false });
    expect(repository.puts).toHaveLength(1);
  });
});

describe('restoreVersion: in flight', () => {
  it('ignores a second invocation during a held flush and a held restore', async () => {
    const { store, repository, versions } = restoring();
    const held = repository.holdNext();
    edit(store);
    const first = store.getState().restoreVersion(VERSION);
    for (const restores of [0, 1]) {
      await settle();
      const state = store.getState();
      const second = state.restoreVersion({ ...VERSION, id: '9' });
      expect(store.getState()).toBe(state);
      await settle();
      expect([repository.puts.length, versions.restores.length]).toStrictEqual([1, restores]);
      expect(state.restoring).toBe(true);
      if (restores === 0) held.resolve();
      else versions.call(0).resolve(ANSWER);
      await expect(second).resolves.toBe('ignored');
    }

    await expect(first).resolves.toBe('restored');
    expect(versions.restores.map(({ versionId }) => versionId)).toStrictEqual(['12']);
    expect(store.getState()).toMatchObject({ notice: RESTORED, restoring: false });
  });

  it.each<[string, (state: EditorState) => void, string]>([
    ['without a versions port', () => undefined, 'no-source'],
    ['while a node is being named', (state) => void state.createNode('a'), 'already-editing'],
    [
      'while a title is edited',
      (state) => {
        state.startEdit('a');
      },
      'already-editing',
    ],
    [
      'while a group is open',
      (state) => {
        state.beginGroup('g');
      },
      'group-open',
    ],
    ['while an AI session runs', (state) => void state.grow('expand', 'a'), 'generating'],
  ])('refuses synchronously %s, changing nothing', (name, arrange, code) => {
    const versions = new FakeVersions();
    const store = createEditorStore({
      newId: scriptedIds('n1'),
      generateSource: new FakeAiSource(),
      ...(name === 'without a versions port' ? {} : { versions }),
    });
    store.getState().load(sampleMap());
    arrange(store.getState());
    const error = expectUnchanged(store, (state) => void state.restoreVersion(VERSION));
    expect(error instanceof EditorStoreError || error instanceof HistoryError).toBe(true);
    expect(error).toHaveProperty('code', code);
    expect(versions.restores).toHaveLength(0);
  });

  it('refuses without a map', () => {
    const store = createEditorStore({ versions: new FakeVersions() });
    expect(() => store.getState().restoreVersion(VERSION)).toThrow(EditorStoreError);
  });
});

// Design D8 "Restore in flight"; spec map-versions "Reload after a restore: the canvas shows the
// restored content". A change made while the flush or the restore is held would reach the server
// after the restore (a timed put, or the detached write of the replacement) and undo it there.
describe('restoreVersion: map changes during the flight', () => {
  const REFUSED: [string, (state: EditorState) => unknown][] = [
    [
      'dispatch',
      (state) => {
        state.dispatch(RENAME_A);
      },
    ],
    [
      'undo',
      (state) => {
        state.undo();
      },
    ],
    [
      'redo',
      (state) => {
        state.redo();
      },
    ],
    [
      'rename',
      (state) => {
        state.rename('新标题');
      },
    ],
    [
      'setLayout',
      (state) => {
        state.setLayout('TB');
      },
    ],
    ['createNode', (state) => state.createNode('a')],
    [
      'deleteSelection',
      (state) => {
        state.deleteSelection();
      },
    ],
    [
      'startEdit',
      (state) => {
        state.startEdit('a');
      },
    ],
    ['generate', (state) => state.generate('主题')],
    ['grow', (state) => state.grow('expand', 'a')],
    ['importText', (state) => state.importText('文本', 'node', 'a')],
    ['sendChat', (state) => state.sendChat()],
    ['clearChat', (state) => state.clearChat()],
    [
      'beginGroup',
      (state) => {
        state.beginGroup('edit');
      },
    ],
    [
      'endGroup',
      (state) => {
        state.endGroup();
      },
    ],
    [
      'cancelGroup',
      (state) => {
        state.cancelGroup();
      },
    ],
    [
      'runGrouped',
      (state) => {
        state.runGrouped('edit', () => expect.unreachable('group ran'));
      },
    ],
    [
      'commitTitle',
      (state) => {
        state.commitTitle('标题');
      },
    ],
    [
      'cancelEdit',
      (state) => {
        state.cancelEdit();
      },
    ],
    [
      'undoAndRetry',
      (state) => {
        state.undoAndRetry();
      },
    ],
  ];

  describe.each(['flush', 'restore'])('while the %s is held', (phase) => {
    it.each(REFUSED)('refuses %s; no put follows the restore', async (name, act) => {
      const generateSource = new FakeAiSource();
      const chatHistory = new FakeChatHistory();
      const { store, repository, versions } = restoring({ generateSource, chatHistory });
      const held = repository.holdNext();
      if (name === 'undoAndRetry') {
        store.getState().load(mapOf(node('p')));
        const generated = store.getState().generate('主题');
        await generateSource.run(0).push(ADD_C);
        generateSource.run(0).fail(new GenerateError('provider-error'));
        await generated;
        expect(store.getState()).toMatchObject({
          canUndo: true,
          groupOpen: false,
          noticeAction: { kind: 'undo-retry' },
        });
      } else edit(store);
      const restored = store.getState().restoreVersion(VERSION);
      await settle();
      if (phase === 'flush') {
        const error = expectUnchanged(store, (state) => void act(state));
        expect(error).toBeInstanceOf(EditorStoreError);
        expect(error).toHaveProperty('code', 'restoring');
      }
      held.resolve();
      await settle();
      expect(versions.restores).toHaveLength(1);
      if (phase === 'restore') {
        const error = expectUnchanged(store, (state) => void act(state));
        expect(error).toBeInstanceOf(EditorStoreError);
        expect(error).toHaveProperty('code', 'restoring');
      }
      // Route B: a timed put of a change would be queued behind the restore.
      expect(chatHistory.clears).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
      versions.call(0).resolve(ANSWER);

      await expect(restored).resolves.toBe('restored');
      // Route A: the replacement's detached write of a pending change.
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
      expect(repository.puts).toHaveLength(1);
      expect(store.getState()).toMatchObject({ map: ANSWER, saveState: 'saved', restoring: false });
    });
  });

  it.each<[string, (call: HeldRestore) => void, string, string]>([
    [
      '200',
      (call) => {
        call.resolve(ANSWER);
      },
      'restored',
      'v',
    ],
    [
      '500',
      (call) => {
        call.reject(new Error('HTTP 500'));
      },
      'failed',
      'p',
    ],
  ])('accepts changes again once the restore settled with %s', async (_, end, outcome, child) => {
    const { store, repository, versions } = restoring({ generateSource: new FakeAiSource() });
    const restored = store.getState().restoreVersion(VERSION);
    await settle();
    end(versions.call(0));
    await expect(restored).resolves.toBe(outcome);
    const state = store.getState();
    state.rename('新标题');
    state.dispatch({ op: 'update_node', id: 'r', text: 'R2' });
    state.undo();
    state.redo();
    void state.grow('expand', child);

    expect(store.getState()).toMatchObject({ generating: true, canUndo: true });
    const changed = (map: MindMap | null | undefined) => [map?.title, map?.roots[0]?.text];
    expect(changed(store.getState().map)).toStrictEqual(['新标题', 'R2']);
    store.getState().stopGeneration();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(changed(repository.puts.at(-1))).toStrictEqual(['新标题', 'R2']);
  });
});

describe('restoreVersion: title and chat state', () => {
  const turn = {
    id: 't1',
    kind: 'turn',
    userText: '问',
    assistantText: '答',
    changes: { added: 1, updated: 0, deleted: 0, moved: 0 },
    status: 'completed',
    createdAt: '2026-12-21T10:00:00.000Z',
  } as const;

  function chatStateOf(store: Store) {
    const { map, chatOpen, chatEntries, chatPending, chatDraft, chatPanelNotice } =
      store.getState();
    const { chatHistoryStatus, chatHistoryNotice, chatClearing } = store.getState();
    const rest = { chatOpen, chatEntries, chatPending, chatDraft, chatPanelNotice };
    return { title: map?.title, ...rest, chatHistoryStatus, chatHistoryNotice, chatClearing };
  }

  it('keeps the title, the chat entries, the pending turn, the draft and the panel notice', async () => {
    const history = new FakeChatHistory();
    const { store, versions } = restoring({ chatHistory: history });
    store.getState().setChatOpen(true);
    history.listCall(0).resolve([turn]);
    await settle();
    store.getState().setChatDraft('草稿');
    // Seeded: a pending turn exists only while a chat session runs, and that refuses a restore.
    store.setState({ chatPending: { message: '问二', reply: '答' }, chatPanelNotice: '对话失败' });
    const before = chatStateOf(store);
    const restored = store.getState().restoreVersion(VERSION);
    await settle();
    versions.call(0).resolve(ANSWER);

    await expect(restored).resolves.toBe('restored');
    expect(chatStateOf(store)).toStrictEqual(before);
    expect(before).toMatchObject({ title: '导图', chatEntries: [turn], chatDraft: '草稿' });
  });

  it('keeps a stored-history read in flight, which lands after the restore', async () => {
    const history = new FakeChatHistory();
    const { store, versions } = restoring({ chatHistory: history });
    store.getState().setChatOpen(true);
    const restored = store.getState().restoreVersion(VERSION);
    await settle();
    versions.call(0).resolve(ANSWER);
    await expect(restored).resolves.toBe('restored');
    history.listCall(0).resolve([turn]);
    await settle();

    expect(chatStateOf(store)).toMatchObject({ chatEntries: [turn], chatHistoryStatus: 'loaded' });
  });
});

describe('restoreVersion: the session queue (the real HttpMapRepository over a fake fetch)', () => {
  const alice = Buffer.from('Alice', 'utf8').toString('base64url');

  it.each([
    ['Alice is still signed in', 'Alice', 'restored'],
    ['Bob signed in meanwhile', 'Bob', 'unauthorized'],
  ])(
    'waits for an earlier operation and carries the binding of Alice: %s',
    async (_, account, outcome) => {
      const earlier = heldResult<Response>();
      const sent: { path: unknown; binding: string | null }[] = [];
      let signedIn = 'Alice';
      // Answers like the routes: the first request is held, a binding of another account is 401.
      const fetchMap: typeof fetch = async (input, init) => {
        const binding = new Headers(init?.headers).get('x-mindsprout-session-binding');
        sent.push({ path: input, binding });
        if (sent.length === 1) return earlier.promise;
        return binding === Buffer.from(signedIn, 'utf8').toString('base64url')
          ? Response.json({ schemaVersion: 1, map: ANSWER })
          : Response.json({ error: 'unauthenticated' }, { status: 401 });
      };
      const ports = sessionPorts(fetchMap, alice);
      const store = createEditorStore(ports);
      store.getState().load(sampleMap());
      const read = ports.repository.list();
      const restored = store.getState().restoreVersion(VERSION);
      await settle();
      expect(sent).toHaveLength(1);
      expect(store.getState().restoring).toBe(true);

      signedIn = account;
      earlier.resolve(Response.json([]));
      await read;
      await expect(restored).resolves.toBe(outcome);
      expect(sent).toStrictEqual([
        { path: '/api/maps', binding: alice },
        { path: '/api/maps/m1/versions/12/restore', binding: alice },
      ]);
      expect(store.getState().map).toStrictEqual(outcome === 'restored' ? ANSWER : sampleMap());
    },
  );
});
