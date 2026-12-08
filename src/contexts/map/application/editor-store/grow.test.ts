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
import { GenerateError } from '../../domain/errors';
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
  return { store, source, before: structuredClone(currentMap(store)) };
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

function expectPreOpUnchanged(
  growing: Growing,
  notice: string | null,
  aiUnavailable = false,
): void {
  expect(currentMap(growing.store)).toStrictEqual(growing.before);
  expectClosed(growing.store, false, false, notice);
  expect(growing.store.getState().aiUnavailable).toBe(aiUnavailable);
}

function expectOneStepRoundTrip(store: Store, before: MindMap, after: MindMap): void {
  store.getState().undo();
  expect(currentMap(store)).toStrictEqual(before);
  expect(store.getState()).toMatchObject({ canUndo: false, canRedo: true });
  store.getState().redo();
  expect(currentMap(store)).toStrictEqual(after);
  expect(store.getState()).toMatchObject({ canUndo: true, canRedo: false });
}

function forest(title: string, target: MindNode, floatingText = 'F'): MindMap {
  return {
    ...mapOf(target, node('f', [node('fc')], { text: floatingText, position: { x: 10, y: 20 } })),
    title,
  };
}

function growTarget(children: MindNode[], collapsed = false): MindNode {
  return node('r', children, { text: '目标', ...(collapsed ? { collapsed: true } : {}) });
}

function expectClosed(
  store: Store,
  canUndo: boolean,
  canRedo: boolean,
  notice: string | null,
): void {
  expect(store.getState()).toMatchObject({
    canUndo,
    canRedo,
    groupOpen: false,
    generating: false,
    notice,
  });
}

function priorHistoryMap(floatingText: string): MindMap {
  return forest(
    '原始标题',
    growTarget([node('a', [node('aa')]), node('b', [node('bb')]), node('c', [node('cc')])], true),
    floatingText,
  );
}

const priorInitial = priorHistoryMap('浮动前');
const priorMiddle = priorHistoryMap('浮动中');
const priorEdited = priorHistoryMap('浮动后');

function expectOldHistory(store: Store, redo: boolean, initial: MindMap, after: MindMap): void {
  if (redo) {
    store.getState().redo();
    expect(currentMap(store)).toStrictEqual(after);
    store.getState().undo();
    expect(currentMap(store)).toStrictEqual(initial);
  } else {
    store.getState().undo();
    expect(currentMap(store)).toStrictEqual(initial);
    store.getState().redo();
    expect(currentMap(store)).toStrictEqual(after);
  }
}

function appendCase(
  action: 'expand' | 'examples',
  ops: readonly TreeOp[],
  grown: readonly MindNode[],
) {
  const a = node('a', [node('aa')], { note: '保留备注' });
  const b = node('b');
  const before = forest('导图', growTarget([a, b]));
  const expected = forest('导图', growTarget([a, b, ...grown]));
  return { action, before, ops, expected, roundTrip: false };
}

const aWithSubtree = node('a', [node('aa')]);
const bWithSubtree = node('b', [node('bb')]);
const cWithSubtree = node('c', [node('cc')]);
const reframeBefore = forest('导图', growTarget([aWithSubtree, bWithSubtree, cWithSubtree]));
const reframeExpected = forest(
  '导图',
  growTarget([
    node('g1', [], { text: '角度 1' }),
    node('g2', [], { text: '角度 2' }),
    node('g3', [], { text: '角度 3' }),
  ]),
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

describe('Grow endings before the first op', () => {
  const before = forest(
    '导图',
    growTarget([node('a', [node('aa')]), node('b', [node('bb')])], true),
  );

  it.each(['Stop', 'completion'] as const)(
    '%s of an empty non-condense session changes nothing and never saves',
    async (ending) => {
      vi.useFakeTimers();
      const repository = new RecordingRepository();
      const growing = setup(before, repository);
      const { done, run } = start(growing);

      if (ending === 'Stop') {
        growing.store.getState().stopGeneration();
        expect(run.signal.aborted).toBe(true);
      }
      run.finish();
      await done;
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);

      expectPreOpUnchanged(growing, null);
      expect(repository.puts).toStrictEqual([]);
    },
  );

  it.each([
    { ending: 'completion', notice: null },
    { ending: 'GenerateError', notice: '生长失败：AI 返回的内容无法使用，请重试' },
  ] as const)('$ending preserves both prior History stacks', async ({ ending, notice }) => {
    const growing = setup(structuredClone(priorInitial));
    growing.store.getState().dispatch({ op: 'update_node', id: 'f', text: '浮动中' });
    growing.store.getState().dispatch({ op: 'update_node', id: 'f', text: '浮动后' });
    growing.store.getState().undo();
    const { done, run } = start(growing);

    if (ending === 'completion') run.finish();
    else run.fail(new GenerateError('invalid-output'));
    await done;

    expect(currentMap(growing.store)).toStrictEqual(priorMiddle);
    expectClosed(growing.store, true, true, notice);
    for (const [action, expected, canUndo, canRedo] of [
      ['redo', priorEdited, true, false],
      ['undo', priorMiddle, true, true],
      ['undo', priorInitial, false, true],
    ] as const) {
      growing.store.getState()[action]();
      expect(currentMap(growing.store)).toStrictEqual(expected);
      expect(growing.store.getState()).toMatchObject({ canUndo, canRedo });
    }
  });

  it('invalid-output leaves a collapsed target and History untouched', async () => {
    const growing = setup(before);
    const { done, run } = start(growing);

    run.fail(new GenerateError('invalid-output'));
    await done;

    expectPreOpUnchanged(growing, '生长失败：AI 返回的内容无法使用，请重试');
  });

  it.each([
    { code: 'refused', notice: '生长失败：AI 拒绝了这个请求，请换一个节点' },
    {
      code: 'quota-exceeded',
      notice: '今日平台 AI 次数已用完，请明天再试，或到设置页配置自己的模型',
    },
    { code: 'too-large', notice: '生长失败：导图太大，无法发送给 AI' },
    { code: 'timeout', notice: '生长失败：生成超时，请重试' },
    {
      code: 'provider-settings-unavailable',
      notice: '生长失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置',
    },
    {
      code: 'unauthenticated',
      notice: '登录已过期，请在新标签页重新登录后继续编辑',
    },
    { code: 'ai-unavailable', notice: '生长失败：AI 未配置' },
  ] as const)(
    '$code uses its exact fixed answer without changing the session map',
    async ({ code, notice }) => {
      const growing = setup(before);
      const { done, run } = start(growing);

      run.fail(new GenerateError(code));
      await done;

      expectPreOpUnchanged(growing, notice, code === 'ai-unavailable');
    },
  );

  it('appends the exact user-source suffix to a pre-op provider error', async () => {
    const growing = setup(before);
    const { done, run } = start(growing);

    run.fail(new GenerateError('provider-error', 'user'));
    await done;

    expectPreOpUnchanged(
      growing,
      '生长失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
    );
  });
});

describe('Grow interruption and Stop after destructive ops', () => {
  it('keeps the exact partial Condense forest as one undo step after provider-error', async () => {
    const before = forest(
      '精简标题',
      growTarget(
        [node('a', [node('aa1'), node('aa2')]), node('b', [node('bb')]), node('c', [node('cc')])],
        true,
      ),
    );
    const partial = forest(
      '精简标题',
      growTarget([
        node('a', [node('aa1'), node('aa2')], { text: '精简 1' }),
        node('c', [node('cc')]),
      ]),
    );
    const growing = setup(before);
    const { done, run } = start(growing, 'condense');

    await pushAll(run, [
      { op: 'update_node', id: 'a', text: '精简 1' },
      { op: 'delete_node', id: 'b' },
    ]);
    run.fail(new GenerateError('provider-error'));
    await done;

    expect(currentMap(growing.store)).toStrictEqual(partial);
    expectClosed(growing.store, true, false, '生长中断：AI 服务出错，请稍后重试');
    expectOneStepRoundTrip(growing.store, before, partial);
  });

  it('Stop keeps one Reframe undo step and a late GenerateError changes nothing', async () => {
    const before = forest(
      '角度标题',
      growTarget([node('a', [node('aa')]), node('b', [node('bb')]), node('c', [node('cc')])], true),
    );
    const partial = forest(
      '角度标题',
      growTarget([node('g1', [], { text: '新角度 1' }), node('g2', [], { text: '新角度 2' })]),
    );
    const growing = setup(before);
    const { done, run } = start(growing, 'reframe');
    await run.push({
      op: 'replace_children',
      parentId: 'r',
      children: [
        { id: 'g1', text: '新角度 1' },
        { id: 'g2', text: '新角度 2' },
      ],
    });

    growing.store.getState().stopGeneration();
    expect(currentMap(growing.store)).toStrictEqual(partial);
    expect(run.signal.aborted).toBe(true);
    expectClosed(growing.store, true, false, null);

    run.fail(new GenerateError('provider-error'));
    await done;

    expect(currentMap(growing.store)).toStrictEqual(partial);
    expectClosed(growing.store, true, false, null);
    expectOneStepRoundTrip(growing.store, before, partial);
  });
});

describe('Grow reducer rejection after destructive prefixes', () => {
  const invalid: TreeOp = { op: 'update_node', id: 'missing', text: '无效' };

  it.each([
    {
      action: 'reframe' as const,
      redoable: false,
      prefix: {
        op: 'replace_children',
        parentId: 'r',
        children: [
          { id: 'g1', text: '新角度 1' },
          { id: 'g2', text: '新角度 2' },
        ],
      } satisfies TreeOp,
      partial: forest(
        '原始标题',
        growTarget([node('g1', [], { text: '新角度 1' }), node('g2', [], { text: '新角度 2' })]),
        '浮动后',
      ),
    },
    {
      action: 'condense' as const,
      redoable: true,
      prefix: { op: 'delete_node', id: 'b' } satisfies TreeOp,
      partial: forest(
        '原始标题',
        growTarget([node('a', [node('aa')]), node('c', [node('cc')])]),
        '浮动前',
      ),
    },
  ])(
    '$action restores the exact pre-session map and prior History after an invalid op',
    async ({ action, redoable, prefix, partial }) => {
      const growing = setup(priorInitial);
      growing.store.getState().dispatch({ op: 'update_node', id: 'f', text: '浮动后' });
      if (redoable) growing.store.getState().undo();
      const before = redoable ? priorInitial : priorEdited;
      const { done, run } = start(growing, action);

      await run.push(prefix);
      expect(currentMap(growing.store)).toStrictEqual(partial);
      expect(growing.store.getState()).toMatchObject({ generating: true, groupOpen: true });

      await run.push(invalid);
      expect(run.signal.aborted).toBe(true);
      expect(run.abortedAtReturn).toBe(true);
      await done;

      expect(currentMap(growing.store)).toStrictEqual(before);
      expectClosed(growing.store, !redoable, redoable, '生长失败：AI 返回的内容无法使用，请重试');

      expectOldHistory(growing.store, redoable, priorInitial, priorEdited);
    },
  );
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
