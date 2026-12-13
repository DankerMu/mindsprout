import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  currentMap,
  expectUnchanged,
  NOW,
  type Store,
} from '../../../../../tests/support/editor-store';
import { FakeAiSource, type FakeRun } from '../../../../../tests/support/generate-source';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import { RecordingRepository } from '../../../../../tests/support/map-repository-stub';
import { GenerateError } from '../../domain/errors';
import type { ImportInput, ImportScope } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap, NodeId } from '../../domain/types';
import { History } from '../history/history';
import {
  AUTOSAVE_DELAY_MS,
  createEditorStore,
  EditorStoreError,
  type EditorState,
  type EditorStoreErrorCode,
} from './editor-store';

// text-import 5.4 and 5.5 through the public editor store, real History/reducer and the scripted AiSource.
// Expected maps are independent literals, never derived by running the streamed ops.

const DEFAULT_TITLE = '新导图';
const SAVE_FAILED = '保存失败';
// Sent as typed: leading/trailing whitespace and line breaks are not trimmed.
const TEXT = '  第一章 概述\n第二章 方法  \n';
const SET_ROOT: TreeOp = { op: 'update_node', id: 'r', text: '读书笔记' };
const UNKNOWN_PARENT: TreeOp = {
  op: 'add_children',
  parentId: 'missing',
  children: [{ id: 'z', text: 'Z' }],
};
const POINTS = [node('i1', [], { text: '要点 1' }), node('i2', [], { text: '要点 2' })];

function addPoints(parentId: NodeId): TreeOp {
  return {
    op: 'add_children',
    parentId,
    children: [
      { id: 'i1', text: '要点 1' },
      { id: 'i2', text: '要点 2' },
    ],
  };
}

function emptyMap(title = DEFAULT_TITLE): MindMap {
  return { ...mapOf(node('r')), title };
}

// r ─ (a ─ aa, b)          f @ (10, 20) ─ fc
function nodeMap(collapsed = false): MindMap {
  return mapOf(
    node('r', [node('a', [node('aa')]), node('b')], collapsed ? { collapsed: true } : {}),
    node('f', [node('fc')], { position: { x: 10, y: 20 } }),
  );
}

// nodeMap() with POINTS appended under r (expanded).
function nodeMapImported(): MindMap {
  return mapOf(
    node('r', [node('a', [node('aa')]), node('b'), ...POINTS]),
    node('f', [node('fc')], { position: { x: 10, y: 20 } }),
  );
}

interface Importing {
  store: Store;
  source: FakeAiSource;
  before: MindMap;
}

function setup(map: MindMap, repository?: RecordingRepository): Importing {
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
  importing: Importing,
  scope: ImportScope = 'map',
  targetId?: NodeId,
): { done: Promise<void>; run: FakeRun<ImportInput> } {
  const done = importing.store.getState().importText(TEXT, scope, targetId);
  return { done, run: importing.source.importRun(importing.source.importRuns.length - 1) };
}

async function pushAll(run: FakeRun<ImportInput>, ops: readonly TreeOp[]): Promise<void> {
  for (const op of ops) await run.push(op);
}

function expectStoreError(error: unknown, code: EditorStoreErrorCode): void {
  expect(error).toBeInstanceOf(EditorStoreError);
  expect((error as EditorStoreError).code).toBe(code);
}

function expectIdle(
  store: Store,
  canUndo: boolean,
  notice: string | null,
  aiUnavailable = false,
): void {
  expect(store.getState()).toMatchObject({
    canUndo,
    canRedo: false,
    groupOpen: false,
    generating: false,
    notice,
    aiUnavailable,
  });
}

function expectRoundTrip(store: Store, before: MindMap, after: MindMap): void {
  store.getState().undo();
  expect(currentMap(store)).toStrictEqual(before);
  expect(store.getState()).toMatchObject({ canUndo: false, canRedo: true });
  store.getState().redo();
  expect(currentMap(store)).toStrictEqual(after);
  expect(store.getState()).toMatchObject({ canUndo: true, canRedo: false });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('map-scope import', () => {
  it('sends one request with the text as typed and changes nothing before the first op', async () => {
    const beginGroup = vi.spyOn(History.prototype, 'beginGroup');
    const importing = setup(emptyMap());
    const { done, run } = start(importing, 'map', 'ignored');

    expect(importing.source.importRuns).toHaveLength(1);
    expect(run.input).toStrictEqual({
      text: TEXT,
      scope: 'map',
      targetId: 'r',
      title: DEFAULT_TITLE,
      roots: importing.before.roots,
    });
    expect(beginGroup).toHaveBeenCalledTimes(1);
    expect(beginGroup).toHaveBeenCalledWith('import');
    expect(currentMap(importing.store)).toStrictEqual(importing.before);
    expect(importing.store.getState()).toMatchObject({
      generating: true,
      groupOpen: true,
      canUndo: false,
    });
    run.finish();
    await done;
  });

  it.each([
    { order: 'root text first', ops: [SET_ROOT, addPoints('r')] },
    { order: 'root text last', ops: [addPoints('r'), SET_ROOT] },
  ])(
    'renames a 新导图 map to the new root text ($order), outside the undo step',
    async ({ ops }) => {
      const importing = setup(emptyMap());
      const { done, run } = start(importing);
      await pushAll(run, ops);
      expect(currentMap(importing.store).title).toBe('读书笔记');
      run.finish();
      await done;

      const imported: MindMap = {
        ...mapOf(node('r', POINTS, { text: '读书笔记' })),
        title: '读书笔记',
        updatedAt: NOW,
      };
      expect(currentMap(importing.store)).toStrictEqual(imported);
      expectIdle(importing.store, true, null);
      expectRoundTrip(
        importing.store,
        { ...importing.before, title: '读书笔记', updatedAt: NOW },
        imported,
      );
    },
  );

  it('keeps a custom title and only the root text changes; one undo restores the exact map', async () => {
    const importing = setup(emptyMap('我的计划'));
    const { done, run } = start(importing);
    await pushAll(run, [SET_ROOT, addPoints('r')]);
    run.finish();
    await done;

    const imported: MindMap = {
      ...mapOf(node('r', POINTS, { text: '读书笔记' })),
      title: '我的计划',
    };
    expect(currentMap(importing.store)).toStrictEqual(imported);
    expectRoundTrip(importing.store, importing.before, imported);
  });

  it('keeps the root text and title when no op changes the root text', async () => {
    const importing = setup(emptyMap());
    const { done, run } = start(importing);
    await pushAll(run, [
      addPoints('r'),
      { op: 'update_node', id: 'i1', text: '改写' },
      { op: 'update_node', id: 'r', collapsed: true },
    ]);
    run.finish();
    await done;

    const imported: MindMap = {
      ...mapOf(
        node('r', [node('i1', [], { text: '改写' }), node('i2', [], { text: '要点 2' })], {
          collapsed: true,
        }),
      ),
      title: DEFAULT_TITLE,
    };
    expect(currentMap(importing.store)).toStrictEqual(imported);
    expectRoundTrip(importing.store, importing.before, imported);
  });
});

describe('node-scope import', () => {
  it('appends after the existing children and one undo restores the exact map', async () => {
    const importing = setup(nodeMap());
    const { done, run } = start(importing, 'node', 'r');
    expect(run.input).toStrictEqual({
      text: TEXT,
      scope: 'node',
      targetId: 'r',
      title: '导图',
      roots: importing.before.roots,
    });
    await run.push(addPoints('r'));
    run.finish();
    await done;

    expect(currentMap(importing.store)).toStrictEqual(nodeMapImported());
    expectIdle(importing.store, true, null);
    expectRoundTrip(importing.store, importing.before, nodeMapImported());
  });

  it('expands a collapsed target before the first op inside the same undo step', async () => {
    const importing = setup(nodeMap(true));
    const published: MindMap[] = [];
    importing.store.subscribe((state) => {
      if (state.map !== null) published.push(state.map);
    });
    const { done, run } = start(importing, 'node', 'r');
    published.length = 0;

    await run.push(addPoints('r'));
    expect(published).toStrictEqual([nodeMap(), nodeMapImported()]);
    run.finish();
    await done;

    expectRoundTrip(importing.store, nodeMap(true), nodeMapImported());
  });

  it('imports under a floating root', async () => {
    const importing = setup(nodeMap());
    const { done, run } = start(importing, 'node', 'f');
    expect(run.input.targetId).toBe('f');
    await run.push(addPoints('f'));
    run.finish();
    await done;

    const imported = mapOf(
      node('r', [node('a', [node('aa')]), node('b')]),
      node('f', [node('fc'), ...POINTS], { position: { x: 10, y: 20 } }),
    );
    expect(currentMap(importing.store)).toStrictEqual(imported);
    expectRoundTrip(importing.store, importing.before, imported);
  });

  it('a menu import on the empty primary root changes neither the root text nor the title', async () => {
    const importing = setup(emptyMap());
    const { done, run } = start(importing, 'node', 'r');
    expect(run.input.scope).toBe('node');
    await run.push(addPoints('r'));
    run.finish();
    await done;

    const imported: MindMap = { ...mapOf(node('r', POINTS)), title: DEFAULT_TITLE };
    expect(currentMap(importing.store)).toStrictEqual(imported);
    expectRoundTrip(importing.store, importing.before, imported);
  });

  it('never renames in node scope, even for a root text update', async () => {
    const importing = setup(emptyMap());
    const { done, run } = start(importing, 'node', 'r');
    await run.push(SET_ROOT);
    run.finish();
    await done;

    expect(currentMap(importing.store)).toStrictEqual({
      ...mapOf(node('r', [], { text: '读书笔记' })),
      title: DEFAULT_TITLE,
    });
  });
});

describe('ordered import refusals and the shared AI lock', () => {
  it('refuses no-map before anything else', () => {
    const source = new FakeAiSource();
    const store = createEditorStore({ generateSource: source });
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.importText(TEXT, 'map');
      }),
      'no-map',
    );
    expect(source.importRuns).toHaveLength(0);
  });

  it('refuses no-source before an open edit and a non-empty map', () => {
    const store = createEditorStore();
    store.getState().load(nodeMap());
    store.getState().startEdit('r');
    expectStoreError(
      expectUnchanged(store, (state) => {
        void state.importText(TEXT, 'map');
      }),
      'no-source',
    );
  });

  it.each([
    { scope: 'map' as const, targetId: undefined, map: nodeMap() },
    { scope: 'node' as const, targetId: 'missing', map: nodeMap() },
  ])('refuses an open edit before $scope-scope validation', ({ scope, targetId, map }) => {
    const importing = setup(map);
    importing.store.getState().startEdit('r');
    expectStoreError(
      expectUnchanged(importing.store, (state) => {
        void state.importText(TEXT, scope, targetId);
      }),
      'already-editing',
    );
    expect(importing.source.importRuns).toHaveLength(0);
  });

  it.each([
    { label: 'a root with a child', map: mapOf(node('r', [node('a')])) },
    {
      label: 'a floating root',
      map: mapOf(node('r'), node('f', [], { position: { x: 1, y: 2 } })),
    },
  ])('refuses a map-scope import on $label', ({ map }) => {
    const importing = setup(map);
    expectStoreError(
      expectUnchanged(importing.store, (state) => {
        void state.importText(TEXT, 'map');
      }),
      'not-empty',
    );
    expect(importing.source.importRuns).toHaveLength(0);
  });

  it.each([{ targetId: 'missing' }, { targetId: undefined }])(
    'refuses a node-scope import on an unknown target ($targetId)',
    ({ targetId }) => {
      const importing = setup(nodeMap());
      expectStoreError(
        expectUnchanged(importing.store, (state) => {
          void state.importText(TEXT, 'node', targetId);
        }),
        'unknown-node',
      );
      expect(importing.source.importRuns).toHaveLength(0);
    },
  );

  it('refuses a second submit before the first op with no second request', async () => {
    const importing = setup(emptyMap());
    const { done, run } = start(importing);
    expectStoreError(
      expectUnchanged(importing.store, (state) => {
        void state.importText(TEXT, 'map');
      }),
      'generating',
    );
    expect(importing.source.importRuns).toHaveLength(1);
    run.finish();
    await done;
  });

  it.each([
    {
      session: 'Grow',
      begin: (state: EditorState) => state.grow('expand', 'r'),
      run: (source: FakeAiSource) => source.growRun(0),
    },
    {
      session: 'Generate',
      begin: (state: EditorState) => state.generate('主题'),
      run: (source: FakeAiSource) => source.run(0),
    },
  ])('refuses Import in both scopes during $session', async ({ begin, run }) => {
    const importing = setup(emptyMap());
    const done = begin(importing.store.getState());
    for (const scope of ['map', 'node'] as const) {
      expectStoreError(
        expectUnchanged(importing.store, (state) => {
          void state.importText(TEXT, scope, 'r');
        }),
        'generating',
      );
    }
    expect(importing.source.importRuns).toHaveLength(0);
    run(importing.source).finish();
    await done;
  });

  it('refuses Grow and Generate during Import with no request', async () => {
    const importing = setup(emptyMap());
    const { done, run } = start(importing);
    expectStoreError(
      expectUnchanged(importing.store, (state) => {
        void state.grow('expand', 'r');
      }),
      'generating',
    );
    expectStoreError(
      expectUnchanged(importing.store, (state) => {
        void state.generate('主题');
      }),
      'generating',
    );
    expect(importing.source.growRuns).toHaveLength(0);
    expect(importing.source.runs).toHaveLength(0);
    run.finish();
    await done;
  });

  const locked: Record<string, (state: EditorState) => void> = {
    dispatch: (state) => {
      state.dispatch({ op: 'update_node', id: 'r', text: 'X' });
    },
    undo: (state) => {
      state.undo();
    },
    redo: (state) => {
      state.redo();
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
  };

  it.each(Object.entries(locked))('%s is refused during Import', async (_name, action) => {
    const importing = setup(nodeMap());
    const { done, run } = start(importing, 'node', 'r');
    await run.push(addPoints('r'));
    expectStoreError(expectUnchanged(importing.store, action), 'generating');
    run.finish();
    await done;
  });
});

describe('import endings', () => {
  it.each([
    { scope: 'map' as const, map: emptyMap() },
    { scope: 'node' as const, map: nodeMap(true) },
  ])('Stop before the first op in $scope scope changes nothing', async ({ scope, map }) => {
    const importing = setup(map);
    const { done, run } = start(importing, scope, 'r');
    importing.store.getState().stopGeneration();
    expect(run.signal.aborted).toBe(true);
    run.finish();
    await done;

    expect(currentMap(importing.store)).toStrictEqual(map);
    expectIdle(importing.store, false, null);
  });

  it('Stop after the first op keeps the applied ops as one undo step with no notice', async () => {
    const importing = setup(emptyMap());
    const { done, run } = start(importing);
    await pushAll(run, [addPoints('r'), { op: 'update_node', id: 'i1', text: '改写' }]);
    importing.store.getState().stopGeneration();
    expect(run.signal.aborted).toBe(true);
    const late = run.push({ op: 'update_node', id: 'i2', text: '迟到' });
    await late;
    await done;

    const partial: MindMap = {
      ...mapOf(node('r', [node('i1', [], { text: '改写' }), node('i2', [], { text: '要点 2' })])),
      title: DEFAULT_TITLE,
    };
    expect(currentMap(importing.store)).toStrictEqual(partial);
    expectIdle(importing.store, true, null);
    expectRoundTrip(importing.store, importing.before, partial);
  });

  it('leaving (Stop, then flush) saves the partial map through the normal save path', async () => {
    const repository = new RecordingRepository();
    const importing = setup(nodeMap(), repository);
    const { done, run } = start(importing, 'node', 'r');
    await run.push(addPoints('r'));
    importing.store.getState().stopGeneration();
    await importing.store.getState().flush();
    run.finish();
    await done;

    // Autosave stamps the save time.
    expect(repository.puts).toStrictEqual([{ ...nodeMapImported(), updatedAt: NOW }]);
  });

  it.each([
    { scope: 'map' as const, map: emptyMap() },
    { scope: 'node' as const, map: nodeMap(true) },
  ])('a $scope-scope stream that completes without ops changes nothing', async ({ scope, map }) => {
    const importing = setup(map);
    const { done, run } = start(importing, scope, 'r');
    run.finish();
    await done;

    expect(currentMap(importing.store)).toStrictEqual(map);
    expectIdle(importing.store, false, null);
  });

  it('autosave waits for the session to end, including after the rename', async () => {
    vi.useFakeTimers();
    const repository = new RecordingRepository();
    const importing = setup(emptyMap(), repository);
    const { done, run } = start(importing);
    await run.push(SET_ROOT);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toStrictEqual([]);
    await run.push(addPoints('r'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toStrictEqual([]);

    run.finish();
    await done;
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(repository.puts).toStrictEqual([
      { ...mapOf(node('r', POINTS, { text: '读书笔记' })), title: '读书笔记', updatedAt: NOW },
    ]);
  });

  it('Stop after the first op keeps a save notice', async () => {
    const importing = setup(nodeMap());
    importing.store.getState().showNotice(SAVE_FAILED, 'error');
    const { done, run } = start(importing, 'node', 'r');
    await run.push(addPoints('r'));
    importing.store.getState().stopGeneration();
    run.finish();
    await done;

    expect(currentMap(importing.store)).toStrictEqual(nodeMapImported());
    expectIdle(importing.store, true, SAVE_FAILED);
  });
});

describe('import failures', () => {
  // text-import "Import failure notices use fixed texts", copied literally.
  const GENERIC = [
    { code: 'timeout', text: '生成超时，请重试' },
    { code: 'provider-error', text: 'AI 服务出错，请稍后重试' },
    { code: 'invalid-output', text: 'AI 返回的内容无法使用，请重试' },
    { code: 'refused', text: 'AI 拒绝了这段文本，请换一段文本' },
    { code: 'context-too-large', text: '文本太长，超出模型的上下文长度' },
    { code: 'network', text: '网络连接失败，请检查网络后重试' },
    { code: 'too-large', text: '文本太大，无法发送给 AI' },
  ] as const;
  const USER_SUFFIX = '（使用的是你在设置页配置的模型，请检查设置）';
  const REJECTED = '导入失败：AI 返回的内容无法使用，请重试';
  // Map scope keeps the 新导图 title; node scope keeps a collapsed target collapsed.
  const EARLY = [
    { scope: 'map' as const, map: emptyMap() },
    { scope: 'node' as const, map: nodeMap(true) },
  ];

  it.each(EARLY.flatMap((early) => GENERIC.map((entry) => ({ ...early, ...entry }))))(
    '$code before the first op in $scope scope changes nothing and shows 导入失败',
    async ({ scope, map, code, text }) => {
      const importing = setup(map);
      const { done, run } = start(importing, scope, 'r');
      run.fail(new GenerateError(code));
      await done;

      expect(currentMap(importing.store)).toStrictEqual(map);
      expectIdle(importing.store, false, `导入失败：${text}`);
    },
  );

  it.each(GENERIC)(
    '$code after the first op keeps one undo step and shows 导入中断',
    async ({ code, text }) => {
      const importing = setup(nodeMap());
      const { done, run } = start(importing, 'node', 'r');
      await run.push(addPoints('r'));
      run.fail(new GenerateError(code));
      await done;

      expect(currentMap(importing.store)).toStrictEqual(nodeMapImported());
      expectIdle(importing.store, true, `导入中断：${text}`);
      expectRoundTrip(importing.store, importing.before, nodeMapImported());
    },
  );

  it.each([
    { ops: [], canUndo: false, notice: `导入失败：AI 服务出错，请稍后重试${USER_SUFFIX}` },
    {
      ops: [addPoints('r')],
      canUndo: true,
      notice: `导入中断：AI 服务出错，请稍后重试${USER_SUFFIX}`,
    },
  ])(
    'a user-source error after $ops.length ops ends with the settings suffix',
    async ({ ops, canUndo, notice }) => {
      const importing = setup(nodeMap());
      const { done, run } = start(importing, 'node', 'r');
      await pushAll(run, ops);
      run.fail(new GenerateError('provider-error', 'user'));
      await done;

      expectIdle(importing.store, canUndo, notice);
    },
  );

  it.each([
    { code: 'ai-unavailable', notice: '导入失败：AI 未配置', aiUnavailable: true },
    {
      code: 'provider-settings-unavailable',
      notice: '导入失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置',
      aiUnavailable: false,
    },
    {
      code: 'unauthenticated',
      notice: '登录已过期，请在新标签页重新登录后继续编辑',
      aiUnavailable: false,
    },
  ] as const)(
    '$code has its own answer and leaves a collapsed target untouched',
    async ({ code, notice, aiUnavailable }) => {
      const importing = setup(nodeMap(true));
      const { done, run } = start(importing, 'node', 'r');
      run.fail(new GenerateError(code));
      await done;

      expect(currentMap(importing.store)).toStrictEqual(nodeMap(true));
      expectIdle(importing.store, false, notice, aiUnavailable);
    },
  );

  it('ai-unavailable latches for the visit: a later completed import keeps the flag', async () => {
    const importing = setup(emptyMap());
    const first = start(importing);
    first.run.fail(new GenerateError('ai-unavailable'));
    await first.done;
    expect(currentMap(importing.store)).toStrictEqual(emptyMap());
    expectIdle(importing.store, false, '导入失败：AI 未配置', true);

    const second = start(importing, 'node', 'r');
    second.run.finish();
    await second.done;
    expectIdle(importing.store, false, null, true);
  });

  it('an early failure preserves both prior History stacks', async () => {
    const importing = setup(nodeMap());
    const textOf = (text: string): MindMap =>
      mapOf(
        node('r', [node('a', [node('aa')]), node('b')]),
        node('f', [node('fc')], { position: { x: 10, y: 20 }, text }),
      );
    importing.store.getState().dispatch({ op: 'update_node', id: 'f', text: '浮动中' });
    importing.store.getState().dispatch({ op: 'update_node', id: 'f', text: '浮动后' });
    importing.store.getState().undo();
    const { done, run } = start(importing, 'node', 'r');
    run.fail(new GenerateError('context-too-large'));
    await done;

    expect(currentMap(importing.store)).toStrictEqual(textOf('浮动中'));
    expect(importing.store.getState()).toMatchObject({
      canUndo: true,
      canRedo: true,
      generating: false,
      notice: '导入失败：文本太长，超出模型的上下文长度',
    });
    for (const [action, expected, canUndo, canRedo] of [
      ['redo', textOf('浮动后'), true, false],
      ['undo', textOf('浮动中'), true, true],
      ['undo', nodeMap(), false, true],
    ] as const) {
      importing.store.getState()[action]();
      expect(currentMap(importing.store)).toStrictEqual(expected);
      expect(importing.store.getState()).toMatchObject({ canUndo, canRedo });
    }
  });

  it.each([
    { label: 'the first op', ops: [] },
    { label: 'an applied op', ops: [addPoints('r')] },
  ])(
    'a reducer rejection of $label reverts the tree and expansion, aborts and shows 导入失败',
    async ({ ops }) => {
      const importing = setup(nodeMap(true));
      const { done, run } = start(importing, 'node', 'r');
      await pushAll(run, ops);
      await run.push(UNKNOWN_PARENT);
      await done;

      expect(run.abortedAtReturn).toBe(true);
      expect(currentMap(importing.store)).toStrictEqual(nodeMap(true));
      expectIdle(importing.store, false, REJECTED);
    },
  );

  it('a reducer rejection after a rename restores the tree and the title', async () => {
    const importing = setup(emptyMap());
    const { done, run } = start(importing);
    await pushAll(run, [SET_ROOT, addPoints('r')]);
    expect(currentMap(importing.store).title).toBe('读书笔记');
    await run.push(UNKNOWN_PARENT);
    await done;

    expect(run.abortedAtReturn).toBe(true);
    expect(currentMap(importing.store)).toStrictEqual({ ...emptyMap(), updatedAt: NOW });
    expectIdle(importing.store, false, REJECTED);
  });
});
