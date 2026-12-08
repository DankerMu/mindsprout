import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  currentMap,
  expectUnchanged,
  NOW,
  type Store,
} from '../../../../../tests/support/editor-store';
import { FakeAiSource, type FakeRun } from '../../../../../tests/support/generate-source';
import { entriesOf, mapOf, node } from '../../../../../tests/support/map-domain';
import { RecordingRepository } from '../../../../../tests/support/map-repository-stub';
import type { GrowAction, GrowInput } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap, MindNode, NodeId } from '../../domain/types';
import {
  AUTOSAVE_DELAY_MS,
  createEditorStore,
  EditorStoreError,
  type EditorState,
  type EditorStoreErrorCode,
} from './editor-store';

// node-grow 5.5 through the public editor store, real History/reducer and the scripted AiSource.
// Expected forests below are independent literals: ids, texts, order and retained subtrees are
// not derived by running the streamed ops through the reducer.

interface Growing {
  store: Store;
  source: FakeAiSource;
  before: MindMap;
}

function setup(map: MindMap, repository?: RecordingRepository): Growing {
  const source = new FakeAiSource();
  const store = createEditorStore({
    now: () => new Date(NOW),
    generateSource: source,
    ...(repository === undefined ? {} : { repository }),
  });
  store.getState().load(map);
  return { store, source, before: currentMap(store) };
}

function start(
  growing: Growing,
  action: GrowAction = 'expand',
  targetId: NodeId = 'r',
): { done: Promise<void>; run: FakeRun<GrowInput> } {
  const done = growing.store.getState().grow(action, targetId);
  return { done, run: growing.source.growRun(growing.source.growRuns.length - 1) };
}

async function pushAll(run: FakeRun<GrowInput>, ops: readonly TreeOp[]): Promise<void> {
  for (const op of ops) await run.push(op);
}

function expectInput(run: FakeRun<GrowInput>, action: GrowAction, before: MindMap): void {
  expect(run.input).toStrictEqual({
    action,
    targetId: 'r',
    title: before.title,
    roots: before.roots,
  });
}

function expectStoreError(error: unknown, code: EditorStoreErrorCode): void {
  expect(error).toBeInstanceOf(EditorStoreError);
  expect((error as EditorStoreError).code).toBe(code);
}

function appendCase(
  action: 'expand' | 'examples',
  ops: readonly TreeOp[],
  grown: readonly MindNode[],
) {
  const a = node('a', [node('aa')], { note: '保留备注' });
  const b = node('b');
  const before = mapOf(
    node('r', [a, b], { text: '目标' }),
    node('f', [node('fc')], { position: { x: 10, y: 20 } }),
  );
  const expected = mapOf(
    node('r', [a, b, ...grown], { text: '目标' }),
    node('f', [node('fc')], { position: { x: 10, y: 20 } }),
  );
  return { action, before, ops, expected, roundTrip: false };
}

const aWithSubtree = node('a', [node('aa')]);
const bWithSubtree = node('b', [node('bb')]);
const cWithSubtree = node('c', [node('cc')]);
const reframeBefore = mapOf(
  node('r', [aWithSubtree, bWithSubtree, cWithSubtree], { text: '目标' }),
  node('f', [node('fc')], { position: { x: 10, y: 20 } }),
);
const reframeExpected = mapOf(
  node(
    'r',
    [
      node('g1', [], { text: '角度 1' }),
      node('g2', [], { text: '角度 2' }),
      node('g3', [], { text: '角度 3' }),
    ],
    { text: '目标' },
  ),
  node('f', [node('fc')], { position: { x: 10, y: 20 } }),
);
const condenseBefore = mapOf(
  node('r', [node('a', [node('aa1'), node('aa2')]), bWithSubtree, cWithSubtree], {
    text: '目标',
  }),
  node('f', [node('fc')], { position: { x: 10, y: 20 } }),
);
const condenseExpected = mapOf(
  node('r', [node('a', [node('aa1'), node('aa2')], { text: '精简 1' })], { text: '目标' }),
  node('f', [node('fc')], { position: { x: 10, y: 20 } }),
);

const ACTION_CASES = [
  appendCase(
    'expand',
    [
      {
        op: 'add_children',
        parentId: 'r',
        children: [
          { id: 'g1', text: '展开 1' },
          { id: 'g2', text: '展开 2' },
          { id: 'g3', text: '展开 3' },
        ],
      },
    ],
    [
      node('g1', [], { text: '展开 1' }),
      node('g2', [], { text: '展开 2' }),
      node('g3', [], { text: '展开 3' }),
    ],
  ),
  appendCase(
    'examples',
    [
      {
        op: 'add_children',
        parentId: 'r',
        children: [
          { id: 'g3', text: '例子 1' },
          { id: 'g4', text: '例子 2' },
        ],
      },
    ],
    [node('g3', [], { text: '例子 1' }), node('g4', [], { text: '例子 2' })],
  ),
  {
    action: 'reframe' as const,
    before: reframeBefore,
    ops: [
      {
        op: 'replace_children',
        parentId: 'r',
        children: [
          { id: 'g1', text: '角度 1' },
          { id: 'g2', text: '角度 2' },
          { id: 'g3', text: '角度 3' },
        ],
      } satisfies TreeOp,
    ],
    expected: reframeExpected,
    roundTrip: true,
  },
  {
    action: 'condense' as const,
    before: condenseBefore,
    ops: [
      { op: 'update_node', id: 'a', text: '精简 1' },
      { op: 'delete_node', id: 'b' },
      { op: 'delete_node', id: 'c' },
    ] satisfies TreeOp[],
    expected: condenseExpected,
    roundTrip: true,
  },
];

afterEach(() => {
  vi.useRealTimers();
});

describe('Grow actions through the editor store', () => {
  it.each(ACTION_CASES)(
    '$action sends the current forest and produces the exact forest',
    async ({ action, before, ops, expected, roundTrip }) => {
      const growing = setup(before);
      const { done, run } = start(growing, action);

      expect(growing.source.growRuns).toHaveLength(1);
      expectInput(run, action, before);
      expect(currentMap(growing.store)).toBe(before);
      expect(growing.store.getState().canUndo).toBe(false);

      await pushAll(run, ops);
      run.finish();
      await done;

      expect(currentMap(growing.store)).toStrictEqual(expected);
      expect(growing.store.getState()).toMatchObject({
        generating: false,
        groupOpen: false,
        canUndo: true,
        canRedo: false,
      });
      expect(growing.source.growRuns).toHaveLength(1);
      if (action === 'reframe') {
        expect(
          entriesOf(currentMap(growing.store)).map(({ node: current }) => current.id),
        ).not.toEqual(expect.arrayContaining(['a', 'aa', 'b', 'bb', 'c', 'cc']));
      }
      if (roundTrip) {
        growing.store.getState().undo();
        expect(currentMap(growing.store)).toStrictEqual(before);
        growing.store.getState().redo();
        expect(currentMap(growing.store)).toStrictEqual(expected);
      }
    },
  );

  it('expands a collapsed target before the first op in the same undo step', async () => {
    const oldChild = node('a', [node('aa')]);
    const before = mapOf(node('r', [node('p', [oldChild], { collapsed: true })]));
    const expanded = mapOf(node('r', [node('p', [oldChild])]));
    const expected = mapOf(node('r', [node('p', [oldChild, node('g1', [], { text: '展开 1' })])]));
    const growing = setup(before);
    const published: MindMap[] = [];
    growing.store.subscribe((state) => {
      if (state.map !== null) published.push(state.map);
    });
    const done = growing.store.getState().grow('expand', 'p');
    const run = growing.source.growRun(0);
    published.length = 0;

    await run.push({
      op: 'add_children',
      parentId: 'p',
      children: [{ id: 'g1', text: '展开 1' }],
    });
    expect(published).toStrictEqual([expanded, expected]);
    run.finish();
    await done;

    growing.store.getState().undo();
    expect(currentMap(growing.store)).toStrictEqual(before);
    growing.store.getState().redo();
    expect(currentMap(growing.store)).toStrictEqual(expected);
  });

  it('keep-all condense adds no History entry and shows only its completion notice', async () => {
    const growing = setup(reframeBefore);
    const { done, run } = start(growing, 'condense');
    run.finish();
    await done;

    expect(currentMap(growing.store)).toBe(reframeBefore);
    expect(growing.store.getState()).toMatchObject({
      generating: false,
      groupOpen: false,
      canUndo: false,
      canRedo: false,
      notice: '精简完成：没有可精简的内容',
    });
  });
});

describe('ordered Grow refusals and the shared AI lock', () => {
  it.each([
    { label: 'missing target', targetId: 'missing', map: reframeBefore },
    { label: 'existing zero-child target', targetId: 'r', map: mapOf(node('r')) },
  ])('refuses no-source before an open edit and $label', ({ targetId, map }) => {
    const store = createEditorStore();
    store.getState().load(map);
    store.getState().startEdit('r');

    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.grow('condense', targetId);
      }),
      'no-source',
    );
  });

  it('refuses an open inline edit before target validation and calls no source', () => {
    const growing = setup(reframeBefore);
    growing.store.getState().startEdit('r');

    expectStoreError(
      expectUnchanged(growing.store, (state) => {
        void state.grow('expand', 'missing');
      }),
      'already-editing',
    );
    expect(growing.source.growRuns).toHaveLength(0);
  });

  it('refuses an open edit before an existing one-child Condense target', () => {
    const growing = setup(mapOf(node('r', [node('a')])));
    growing.store.getState().startEdit('r');

    expectStoreError(
      expectUnchanged(growing.store, (state) => {
        void state.grow('condense', 'r');
      }),
      'already-editing',
    );
    expect(growing.source.growRuns).toHaveLength(0);
  });

  it('refuses a missing target before condense validation and calls no source', () => {
    const growing = setup(reframeBefore);

    expectStoreError(
      expectUnchanged(growing.store, (state) => {
        void state.grow('condense', 'missing');
      }),
      'unknown-node',
    );
    expect(growing.source.growRuns).toHaveLength(0);
  });

  it.each([{ children: [] }, { children: [node('a')] }])(
    'refuses condense with fewer than two children and calls no source',
    ({ children }) => {
      const growing = setup(mapOf(node('r', children)));

      expectStoreError(
        expectUnchanged(growing.store, (state) => {
          void state.grow('condense', 'r');
        }),
        'not-condensable',
      );
      expect(growing.source.growRuns).toHaveLength(0);
    },
  );

  it('refuses a second Grow with no extra request or state change', async () => {
    const growing = setup(reframeBefore);
    const { done, run } = start(growing);

    expectStoreError(
      expectUnchanged(growing.store, (state) => {
        void state.grow('examples', 'a');
      }),
      'generating',
    );
    expect(growing.source.growRuns).toHaveLength(1);
    run.finish();
    await done;
  });

  it.each([
    { label: 'missing target', targetId: 'missing' },
    { label: 'existing zero-child target', targetId: 'leaf' },
    { label: 'existing one-child target', targetId: 'parent' },
  ])('refuses Condense on $label during Grow without another request', async ({ targetId }) => {
    const growing = setup(
      mapOf(node('r', [node('leaf'), node('parent', [node('child')]), node('other')])),
    );
    const { done, run } = start(growing);

    expectStoreError(
      expectUnchanged(growing.store, (state) => {
        void state.grow('condense', targetId);
      }),
      'generating',
    );
    expect(growing.source.growRuns).toHaveLength(1);
    expect(growing.source.runs).toHaveLength(0);
    run.finish();
    await done;
  });

  it('refuses Generate during Grow with no extra request or state change', async () => {
    const growing = setup(mapOf(node('r')));
    const { done, run } = start(growing);

    expectStoreError(
      expectUnchanged(growing.store, (state) => {
        void state.generate('另一个主题');
      }),
      'generating',
    );
    expect(growing.source.runs).toHaveLength(0);
    run.finish();
    await done;
  });

  it('refuses Grow during Generate with no extra request or state change', async () => {
    const growing = setup(mapOf(node('r')));
    const done = growing.store.getState().generate('主题');
    const run = growing.source.run(0);

    expectStoreError(
      expectUnchanged(growing.store, (state) => {
        void state.grow('expand', 'r');
      }),
      'generating',
    );
    expect(growing.source.growRuns).toHaveLength(0);
    run.finish();
    await done;
  });

  const refused: Record<string, (state: EditorState) => void> = {
    dispatch: (state) => {
      state.dispatch({ op: 'update_node', id: 'r', text: 'X' });
    },
    undo: (state) => {
      state.undo();
    },
    redo: (state) => {
      state.redo();
    },
    beginGroup: (state) => {
      state.beginGroup('g');
    },
    endGroup: (state) => {
      state.endGroup();
    },
    cancelGroup: (state) => {
      state.cancelGroup();
    },
    runGrouped: (state) => {
      state.runGrouped('g', () => {
        state.dispatch({ op: 'update_node', id: 'r', text: 'X' });
      });
    },
    createNode: (state) => {
      state.createNode('r');
    },
    deleteSelection: (state) => {
      state.deleteSelection();
    },
    startEdit: (state) => {
      state.startEdit('r');
    },
    commitTitle: (state) => {
      state.commitTitle('X');
    },
    cancelEdit: (state) => {
      state.cancelEdit();
    },
  };

  it.each(Object.entries(refused))('%s is locked during Grow', async (_name, action) => {
    const growing = setup(reframeBefore);
    const { done, run } = start(growing);
    await run.push({
      op: 'add_children',
      parentId: 'r',
      children: [{ id: 'g1', text: '展开 1' }],
    });

    expectStoreError(
      expectUnchanged(growing.store, (state) => {
        action(state);
      }),
      'generating',
    );
    run.finish();
    await done;
  });
});

describe('Grow autosave', () => {
  it('saves nothing while streaming and saves once through autosave after completion', async () => {
    vi.useFakeTimers();
    const repository = new RecordingRepository();
    const growing = setup(reframeBefore, repository);
    const { done, run } = start(growing);
    await run.push({
      op: 'add_children',
      parentId: 'r',
      children: [{ id: 'g1', text: '展开 1' }],
    });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toHaveLength(0);

    run.finish();
    await done;
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toHaveLength(1);
    expect(repository.puts[0]?.roots).toStrictEqual(currentMap(growing.store).roots);
    expect(repository.puts[0]?.title).toBe(reframeBefore.title);
  });
});
