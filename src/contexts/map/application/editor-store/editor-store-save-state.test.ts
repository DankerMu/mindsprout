import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADD_C,
  collapsedMap,
  currentMap,
  RENAME_A,
  scriptedIds,
  type Store,
} from '../../../../../tests/support/editor-store';
import { FakeAiSource } from '../../../../../tests/support/generate-source';
import {
  mapOf,
  node,
  sampleMap,
  // Applies any op list in order through the checked apply helper — the expected-map oracle here.
  undo as applied,
} from '../../../../../tests/support/map-domain';
import { RecordingRepository } from '../../../../../tests/support/map-repository-stub';
import { StorageUnauthorizedError } from '../../domain/errors';
import type { MindMap } from '../../domain/types';
import { History } from '../history/history';
import { AUTOSAVE_DELAY_MS, createEditorStore, type EditorState } from './editor-store';

// Design D10, "Fixture #677" items 1-12 and Revision 1; specs map-persistence (delta) "Editor
// header shows the save status" and "Save failures are visible" — the store's saveState and
// retrySave through the createEditorStore public API, with the recording stub MapRepository
// (held and rejectable puts) and vi fake timers. Notice texts are copied from the spec.

// sampleMap(): r ─ p ─ (a, b)          f1 @ (10, 20) ─ fc
const START = '2026-11-06T08:00:00.000Z';
const SAVE_FAILED = '保存失败';
const SESSION_EXPIRED = '登录已过期，请在新标签页重新登录后继续编辑';

function otherMap(): MindMap {
  return { ...mapOf(node('x', [node('y')])), id: 'm2', title: '另一张' };
}

function saving(map: MindMap = sampleMap()): { store: Store; repository: RecordingRepository } {
  const repository = new RecordingRepository();
  const store = createEditorStore({ now: () => new Date(), newId: scriptedIds('n1'), repository });
  store.getState().load(map);
  return { store, repository };
}

function stateOf(store: Store): EditorState['saveState'] {
  return store.getState().saveState;
}

// Every saveState value published after this call, in order (only actual changes).
function published(store: Store): EditorState['saveState'][] {
  const values: EditorState['saveState'][] = [];
  store.subscribe((state, previous) => {
    if (state.saveState !== previous.saveState) values.push(state.saveState);
  });
  return values;
}

// Lets settled puts run their continuations (fake timers do not advance microtasks on their own).
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

function rootsOfPut(repository: RecordingRepository, index: number): MindMap['roots'] {
  const map = repository.puts[index];
  if (map === undefined) throw new Error(`expected put #${String(index)}`);
  return map.roots;
}

// A failed autosave of RENAME_A: the state is failed and the edit stays pending.
async function failedSave(): Promise<{ store: Store; repository: RecordingRepository }> {
  const setup = saving();
  setup.repository.rejectNext(new Error('dropped connection'));
  setup.store.getState().dispatch(RENAME_A);
  await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
  expect(stateOf(setup.store)).toBe('failed');
  return setup;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(START) });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('saved and saving (delta "Editor header shows the save status")', () => {
  it('Opened map is saved: no write happens', async () => {
    const { store, repository } = saving();
    expect(stateOf(store)).toBe('saved');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 4);
    expect(repository.puts).toHaveLength(0);
    expect(stateOf(store)).toBe('saved');
  });

  it('Edit shows saving through the delay and the held write, then saved', async () => {
    const { store, repository } = saving();
    const held = repository.holdNext();
    store.getState().dispatch(RENAME_A);
    expect(stateOf(store)).toBe('saving');
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    expect(repository.puts).toHaveLength(0);
    expect(stateOf(store)).toBe('saving');
    vi.advanceTimersByTime(1);
    expect(repository.puts).toHaveLength(1);
    await settle();
    expect(stateOf(store)).toBe('saving');

    held.resolve();
    await settle();
    expect(stateOf(store)).toBe('saved');
  });

  it('a map rename shows saving until its write is stored', async () => {
    const { store, repository } = saving();
    store.getState().rename('新标题');
    expect(stateOf(store)).toBe('saving');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(repository.puts.map((map) => map.title)).toStrictEqual(['新标题']);
    expect(stateOf(store)).toBe('saved');
  });

  it('An older write does not report a newer edit as saved', async () => {
    const { store, repository } = saving();
    const older = repository.holdNext();
    store.getState().dispatch(RENAME_A);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    store.getState().dispatch(ADD_C);
    older.resolve();
    await settle();
    expect(stateOf(store)).toBe('saving');

    const newer = repository.holdNext();
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect(rootsOfPut(repository, 1)).toStrictEqual(applied(sampleMap(), [RENAME_A, ADD_C]).roots);
    await settle();
    expect(stateOf(store)).toBe('saving');
    newer.resolve();
    await settle();
    expect(stateOf(store)).toBe('saved');
  });

  it('An AI session shows saving from its first op until its result is stored', async () => {
    const source = new FakeAiSource();
    const repository = new RecordingRepository();
    const store = createEditorStore({ now: () => new Date(), generateSource: source, repository });
    store.getState().load(mapOf(node('r')));
    const done = store.getState().generate('学习 TypeScript');
    const run = source.run(0);
    expect(stateOf(store)).toBe('saved');

    await run.push({ op: 'add_children', parentId: 'r', children: [{ id: 'p1', text: 'P1' }] });
    expect(stateOf(store)).toBe('saving');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toHaveLength(0);
    expect(stateOf(store)).toBe('saving');

    run.finish();
    await done;
    expect(stateOf(store)).toBe('saving');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(repository.puts).toHaveLength(1);
    expect(rootsOfPut(repository, 0)).toStrictEqual(currentMap(store).roots);
    expect(stateOf(store)).toBe('saved');
  });
});

describe('a cancelled group (delta "A node being named shows saving")', () => {
  it('reverts a creation to a map structurally equal to the group start (History invariant)', () => {
    const history = new History();
    const start = collapsedMap();
    history.beginGroup('add node');
    const expanded = history.dispatch(start, { op: 'update_node', id: 'p', collapsed: false });
    const added = history.dispatch(expanded, {
      op: 'add_children',
      parentId: 'p',
      children: [{ id: 'n1', text: '' }],
    });
    const restored = history.cancelGroup(added);
    expect(restored).toStrictEqual(start);
    expect(restored).not.toBe(start);
  });

  it.each([
    [
      'Esc (cancelEdit)',
      (state: EditorState) => {
        state.cancelEdit();
      },
    ],
    [
      'a blank title',
      (state: EditorState) => {
        state.commitTitle('   ');
      },
    ],
  ])('a node being named shows saving; %s restores saved without a write', async (_, cancel) => {
    const { store, repository } = saving(collapsedMap());
    const before = currentMap(store);
    store.getState().createNode('p');
    expect(store.getState().groupOpen).toBe(true);
    expect(stateOf(store)).toBe('saving');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toHaveLength(0);

    cancel(store.getState());
    expect(store.getState().map).toBe(before);
    expect(stateOf(store)).toBe('saved');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toHaveLength(0);
    expect(stateOf(store)).toBe('saved');
  });

  it('cancelGroup restores the group-start map: saved again and no write', async () => {
    const { store, repository } = saving();
    const before = currentMap(store);
    store.getState().beginGroup('drag');
    store.getState().dispatch(RENAME_A);
    expect(stateOf(store)).toBe('saving');
    store.getState().cancelGroup();

    expect(store.getState().map).toBe(before);
    expect(stateOf(store)).toBe('saved');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toHaveLength(0);
  });

  it.each([
    ['a creation cancelled with Esc', (state: EditorState) => state.createNode('p'), 'cancelEdit'],
    [
      'a group cancelled with cancelGroup',
      (state: EditorState) => {
        state.beginGroup('drag');
      },
      'cancelGroup',
    ],
  ] as const)(
    '%s keeps a rename made inside it, and the rename is written',
    async (_, open, close) => {
      const { store, repository } = saving();
      open(store.getState());
      store.getState().rename('X');
      store.getState()[close]();

      expect(currentMap(store).title).toBe('X');
      expect(currentMap(store).roots).toStrictEqual(sampleMap().roots);
      expect(stateOf(store)).toBe('saving');
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
      expect(repository.puts.map((map) => map.title)).toStrictEqual(['X']);
      expect(stateOf(store)).toBe('saved');
    },
  );
});

describe('failures (delta "Save failures are visible")', () => {
  it('a failed write shows failed and raises 保存失败; it stays failed until the next write starts', async () => {
    const { store, repository } = await failedSave();
    expect(store.getState().notice).toBe(SAVE_FAILED);

    store.getState().dispatch(ADD_C);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    expect(stateOf(store)).toBe('failed');
    const next = repository.holdNext();
    vi.advanceTimersByTime(1);
    expect(repository.puts).toHaveLength(2);
    expect(stateOf(store)).toBe('saving');

    next.resolve();
    await settle();
    expect(stateOf(store)).toBe('saved');
    expect(store.getState().notice).toBeNull();
  });

  it('an older successful write does not clear a newer failure (state or notice)', async () => {
    const { store, repository } = saving();
    const older = repository.holdNext();
    store.getState().dispatch(RENAME_A);
    const olderSave = store.getState().flush();
    repository.rejectNext(new Error('server error'));
    store.getState().dispatch(ADD_C);
    await store.getState().flush();
    expect(stateOf(store)).toBe('failed');

    older.resolve();
    await olderSave;
    expect(stateOf(store)).toBe('failed');
    expect(store.getState().notice).toBe(SAVE_FAILED);

    await store.getState().retrySave();
    expect(rootsOfPut(repository, 2)).toStrictEqual(applied(sampleMap(), [RENAME_A, ADD_C]).roots);
    expect(stateOf(store)).toBe('saved');
    expect(store.getState().notice).toBeNull();
  });

  it('a late failure of an older write leaves a newer save saved (the notice is legacy)', async () => {
    const { store, repository } = saving();
    const older = repository.holdNext();
    const newer = repository.holdNext();
    store.getState().dispatch(RENAME_A);
    void store.getState().flush();
    store.getState().dispatch(ADD_C);
    void store.getState().flush();
    newer.resolve();
    await settle();
    expect(stateOf(store)).toBe('saved');

    older.reject(new Error('dropped connection'));
    await settle();
    expect(stateOf(store)).toBe('saved');
    // Legacy (Revision 1 item 3): a stale failure still raises the notice exactly as before.
    expect(store.getState().notice).toBe(SAVE_FAILED);
  });

  it('a late success of an older write leaves the newer map stored', async () => {
    const { store, repository } = saving();
    const older = repository.holdNext();
    const newer = repository.holdNext();
    store.getState().dispatch(RENAME_A);
    void store.getState().flush();
    store.getState().dispatch(ADD_C);
    void store.getState().flush();
    newer.resolve();
    await settle();
    older.resolve();
    await settle();

    expect(stateOf(store)).toBe('saved');
    await store.getState().flush();
    expect(repository.puts).toHaveLength(2);
  });

  it('an expired session shows failed with the session-expiry notice; the next save clears both', async () => {
    const { store, repository } = saving();
    repository.rejectNext(new StorageUnauthorizedError());
    store.getState().dispatch(RENAME_A);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(stateOf(store)).toBe('failed');
    expect(store.getState().notice).toBe(SESSION_EXPIRED);

    await store.getState().retrySave();
    expect(repository.puts).toHaveLength(2);
    expect(stateOf(store)).toBe('saved');
    expect(store.getState().notice).toBeNull();
  });
});

describe('retrySave (delta "Retry writes the pending map now", "Retry fails again")', () => {
  it('writes the pending map at once, shows saving, then saved', async () => {
    const { store, repository } = await failedSave();
    const held = repository.holdNext();
    const retried = store.getState().retrySave();
    expect(repository.puts).toHaveLength(2);
    expect(rootsOfPut(repository, 1)).toStrictEqual(applied(sampleMap(), [RENAME_A]).roots);
    expect(stateOf(store)).toBe('saving');

    held.resolve();
    await expect(retried).resolves.toBeUndefined();
    expect(stateOf(store)).toBe('saved');
    expect(store.getState().notice).toBeNull();
  });

  it('a retry that fails again shows failed, keeps the edit pending and raises the notice once', async () => {
    const { store, repository } = saving();
    const notices: (string | null)[] = [];
    store.subscribe((state, previous) => {
      if (state.notice !== previous.notice) notices.push(state.notice);
    });
    repository.rejectNext(new Error('first'));
    repository.rejectNext(new Error('second'));
    store.getState().dispatch(RENAME_A);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    const states = published(store);

    await expect(store.getState().retrySave()).resolves.toBeUndefined();
    expect(repository.puts).toHaveLength(2);
    expect(states).toStrictEqual(['saving', 'failed']);
    expect(notices).toStrictEqual([SAVE_FAILED]);
    expect(currentMap(store).roots).toStrictEqual(applied(sampleMap(), [RENAME_A]).roots);

    await store.getState().retrySave();
    expect(repository.puts).toHaveLength(3);
    expect(stateOf(store)).toBe('saved');
  });

  it('is never a no-op while failed: an earlier write failing under a newer in-flight one', async () => {
    const { store, repository } = saving();
    const older = repository.holdNext();
    const newer = repository.holdNext();
    store.getState().dispatch(RENAME_A);
    void store.getState().flush();
    store.getState().dispatch(ADD_C);
    void store.getState().flush();
    older.reject(new Error('dropped connection'));
    await settle();
    expect(stateOf(store)).toBe('failed');

    const retried = store.getState().retrySave();
    expect(repository.puts).toHaveLength(3);
    const latest = applied(sampleMap(), [RENAME_A, ADD_C]).roots;
    expect(rootsOfPut(repository, 2)).toStrictEqual(latest);
    expect(stateOf(store)).toBe('saving');

    newer.resolve();
    await retried;
    expect(stateOf(store)).toBe('saved');
    await store.getState().flush();
    expect(repository.puts).toHaveLength(3);
  });

  it('leaves nothing pending once the newer in-flight write stores the stable map', async () => {
    const { store, repository } = saving();
    const older = repository.holdNext();
    const newer = repository.holdNext();
    store.getState().dispatch(RENAME_A);
    void store.getState().flush();
    store.getState().dispatch(ADD_C);
    void store.getState().flush();
    older.reject(new Error('dropped connection'));
    await settle();
    newer.resolve();
    await settle();
    expect(stateOf(store)).toBe('saved');

    await store.getState().retrySave();
    await store.getState().flush();
    expect(repository.puts).toHaveLength(2);
  });

  it('a held write of the stable map that resolves after a retry of it failed shows saved', async () => {
    const { store, repository } = saving();
    const older = repository.holdNext();
    const held = repository.holdNext();
    store.getState().dispatch(RENAME_A);
    void store.getState().flush();
    store.getState().dispatch(ADD_C);
    void store.getState().flush();
    older.reject(new Error('dropped connection'));
    await settle();
    expect(stateOf(store)).toBe('failed');

    repository.rejectNext(new Error('server error'));
    await store.getState().retrySave();
    const latest = applied(sampleMap(), [RENAME_A, ADD_C]).roots;
    expect(rootsOfPut(repository, 2)).toStrictEqual(latest);
    expect(stateOf(store)).toBe('failed');

    held.resolve();
    await settle();
    expect(stateOf(store)).toBe('saved');
    expect(store.getState().notice).toBeNull();
    await store.getState().retrySave();
    await store.getState().flush();
    expect(repository.puts).toHaveLength(3);
  });

  it('a stale failure of the stable map after a retry stored it leaves nothing pending', async () => {
    const { store, repository } = saving();
    const older = repository.holdNext();
    const held = repository.holdNext();
    store.getState().dispatch(RENAME_A);
    void store.getState().flush();
    store.getState().dispatch(ADD_C);
    void store.getState().flush();
    older.reject(new Error('dropped connection'));
    await settle();

    await store.getState().retrySave();
    expect(repository.puts).toHaveLength(3);
    expect(stateOf(store)).toBe('saved');

    held.reject(new Error('dropped connection'));
    await settle();
    expect(stateOf(store)).toBe('saved');
    await store.getState().flush();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toHaveLength(3);
  });

  it('never overwrites a newer change: it writes the latest edit, not the failed map', async () => {
    const { store, repository } = await failedSave();
    store.getState().dispatch(ADD_C);
    await store.getState().retrySave();

    expect(repository.puts).toHaveLength(2);
    expect(rootsOfPut(repository, 1)).toStrictEqual(applied(sampleMap(), [RENAME_A, ADD_C]).roots);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toHaveLength(2);
    expect(stateOf(store)).toBe('saved');
  });

  it('resolves without a write while saved', async () => {
    const { store, repository } = saving();
    await expect(store.getState().retrySave()).resolves.toBeUndefined();
    expect(repository.puts).toHaveLength(0);
    expect(stateOf(store)).toBe('saved');
  });
});

describe('load while writes are in flight', () => {
  it.each(['resolve', 'reject'] as const)(
    'the new map is saved and an earlier in-flight write that settles (%s) does not change it',
    async (outcome) => {
      const { store, repository } = saving();
      const held = repository.holdNext();
      store.getState().dispatch(RENAME_A);
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
      store.getState().load(otherMap());
      expect(stateOf(store)).toBe('saved');

      if (outcome === 'resolve') held.resolve();
      else held.reject(new Error('dropped connection'));
      await settle();
      expect(stateOf(store)).toBe('saved');
      expect(repository.puts).toHaveLength(1);
    },
  );

  it.each(['resolve', 'reject'] as const)(
    'the write load starts for the previous map (%s) never touches the new map’s state',
    async (outcome) => {
      const { store, repository } = await failedSave();
      store.getState().dispatch(ADD_C);
      const held = repository.holdNext();
      const states = published(store);
      store.getState().load(otherMap());
      expect(repository.puts).toHaveLength(2);
      expect(states).toStrictEqual(['saved']);

      if (outcome === 'resolve') held.resolve();
      else held.reject(new Error('dropped connection'));
      await settle();
      expect(states).toStrictEqual(['saved']);
      await store.getState().retrySave();
      expect(repository.puts).toHaveLength(2);
    },
  );
});

describe('a store without a repository', () => {
  it('is always saved, and retrySave resolves', async () => {
    const store = createEditorStore({ now: () => new Date(), newId: scriptedIds('n1') });
    expect(stateOf(store)).toBe('saved');
    store.getState().load(sampleMap());
    store.getState().dispatch(RENAME_A);
    store.getState().rename('X');
    store.getState().createNode('p');
    expect(stateOf(store)).toBe('saved');
    await expect(store.getState().retrySave()).resolves.toBeUndefined();
  });
});
