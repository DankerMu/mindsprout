import { describe, expect, it, vi } from 'vitest';
import { FakeAiSource } from '../../../../../tests/support/generate-source';
import { mapOf, node, nodeIn } from '../../../../../tests/support/map-domain';
import { GenerateError } from '../../domain/errors';
import type { GrowAction } from '../../domain/generate-source';
import type { MindMap, NodeId } from '../../domain/types';
import { createEditorStore } from '../editor-store/editor-store';
import { createMenuRegistry, nodeMenu, toggleCollapseOp, type MenuContext } from './menu';

const MAP = mapOf(
  node('r', [node('a', [node('aa')]), node('b'), node('c')]),
  node('f', [node('fc')], { position: { x: 700.25, y: 200.75 } }),
);
function setup(target = 'a', map: MindMap = MAP) {
  const source = new FakeAiSource();
  const store = createEditorStore({ newId: () => 'new', generateSource: source });
  store.getState().load(map);
  store.getState().setSelection(map === MAP ? ['a', 'b', 'c'] : ['r']);
  const focusRequests: string[] = [];
  const importRequests: string[] = [];
  const ctx = (): MenuContext => {
    const state = store.getState();
    if (state.map === null) throw new Error('missing map');
    return {
      target,
      map: state.map,
      selection: state.selectedIds,
      positions: new Map([['a', { x: 320.25, y: 88.75 }]]),
      actions: state,
      requestNoteFocus: (id) => {
        focusRequests.push(id);
      },
      requestImport: (id) => {
        importRequests.push(id);
      },
    };
  };
  const run = (id: string) => {
    const entry = nodeMenu.list(ctx()).find((item) => item.id === id);
    if (entry === undefined || !('run' in entry)) throw new Error(`missing menu action ${id}`);
    entry.run(ctx());
  };
  return { store, source, ctx, run, focusRequests, importRequests };
}

function importEntry(ctx: MenuContext) {
  const entry = nodeMenu.list(ctx).find((item) => item.id === 'import-text');
  if (entry === undefined || !('run' in entry)) throw new Error('missing import menu action');
  return entry;
}

function growEntry(ctx: MenuContext) {
  const entry = nodeMenu.list(ctx).find((item) => item.id === 'ai-grow');
  if (entry === undefined || !('children' in entry)) throw new Error('missing AI Grow submenu');
  return entry;
}

function growChild(ctx: MenuContext, action: GrowAction) {
  const child = growEntry(ctx).children.find((entry) => entry.id === action);
  if (child === undefined) throw new Error(`missing Grow action ${action}`);
  return child;
}

describe('node menu registry', () => {
  it('enables operations according to the targeted root', () => {
    for (const [target, disabled] of [
      ['r', ['add-sibling', 'delete', 'detach']],
      ['f', ['add-sibling', 'detach']],
      ['a', []],
    ] as const) {
      const { ctx, store } = setup(target);
      store.getState().setSelection([]);
      const items = nodeMenu.list(ctx());
      expect(items).toHaveLength(10);
      expect(items.at(-4)?.id).toBe('edit-note');
      expect(items.at(-4)?.shortcut).toBe('Shift+Enter');
      expect(items.at(-3)?.id).toBe('detach');
      expect(items.at(-2)?.id).toBe('ai-grow');
      expect(items.at(-1)?.id).toBe('import-text');
      expect(items.find((item) => item.id === 'edit-note')?.isEnabled(ctx())).toBe(true);
      expect(items.filter((item) => !item.isEnabled(ctx())).map((item) => item.id)).toEqual(
        disabled,
      );
    }
  });
  it('registers ordered extensions that execute real store operations', () => {
    const registry = createMenuRegistry();
    const { ctx, store } = setup();
    registry.register({
      id: 'grow',
      label: '生长',
      isEnabled: () => true,
      run: (context) => {
        context.actions.dispatch({
          op: 'add_children',
          parentId: context.target,
          children: [{ id: 'grown', text: '芽' }],
        });
      },
    });
    expect(registry.list(ctx()).map((item) => item.id)).toEqual(['grow']);
    const extension = registry.list(ctx())[0];
    if (extension === undefined || !('run' in extension))
      throw new Error('missing menu action grow');
    extension.run(ctx());
    expect(store.getState().map?.roots[0]?.children[0]?.children.map((child) => child.id)).toEqual([
      'aa',
      'grown',
    ]);
    expect(() => {
      registry.register({ id: 'grow', label: '重复', isEnabled: () => true, run: () => undefined });
    }).toThrow('grow');
  });
});

it('appends AI Grow with its four actions in specification order', () => {
  const { ctx, store } = setup('r');
  store.getState().setSelection(['r']);
  expect(nodeMenu.list(ctx()).map((item) => item.id)).toEqual([
    'add-child',
    'add-sibling',
    'rename',
    'delete',
    'collapse',
    'color',
    'edit-note',
    'detach',
    'ai-grow',
    'import-text',
  ]);
  const submenu = growEntry(ctx());
  expect(submenu.label).toBe('AI 生长');
  expect(submenu.children.map((child) => [child.id, child.label])).toEqual([
    ['expand', '展开'],
    ['reframe', '换个角度'],
    ['condense', '精简'],
    ['examples', '举例'],
  ]);
  expect(submenu.children.map((child) => child.shortcut)).toEqual([
    'Ctrl/Cmd+Enter',
    undefined,
    undefined,
    undefined,
  ]);
});

it('enables Grow on leaves and roots, but Condense only with at least two children', () => {
  const leaf = setup('b');
  leaf.store.getState().setSelection([]);
  const leafMenu = growEntry(leaf.ctx());
  expect(leafMenu.isEnabled(leaf.ctx())).toBe(true);
  expect(
    Object.fromEntries(leafMenu.children.map((child) => [child.id, child.isEnabled(leaf.ctx())])),
  ).toEqual({
    expand: true,
    reframe: true,
    condense: false,
    examples: true,
  });

  const root = setup('r');
  root.store.getState().setSelection([]);
  const rootMenu = growEntry(root.ctx());
  expect(rootMenu.isEnabled(root.ctx())).toBe(true);
  expect(rootMenu.children.every((child) => child.isEnabled(root.ctx()))).toBe(true);

  const twoChildren = setup('a');
  twoChildren.store.getState().setSelection([]);
  twoChildren.store
    .getState()
    .dispatch({ op: 'add_children', parentId: 'a', children: [{ id: 'ab', text: 'AB' }] });
  expect(growChild(twoChildren.ctx(), 'condense').isEnabled(twoChildren.ctx())).toBe(true);
});

it('disables Grow for multi-selection and guards direct child execution', () => {
  const { ctx, store, source } = setup('a');
  store.getState().setSelection(['a', 'b']);
  const before = store.getState();
  const submenu = growEntry(ctx());
  expect(submenu.isEnabled(ctx())).toBe(false);
  expect(importEntry(ctx()).isEnabled(ctx())).toBe(false);
  const expand = growChild(ctx(), 'expand');
  expect(expand.isEnabled(ctx())).toBe(true);
  expand.run(ctx());
  expect(store.getState()).toBe(before);
  expect(source.growRuns).toHaveLength(0);
});

it('guards direct Condense execution when the target has fewer than two children', () => {
  const { ctx, store, source } = setup('b');
  store.getState().setSelection([]);
  const before = store.getState();
  const condense = growChild(ctx(), 'condense');
  expect(condense.isEnabled(ctx())).toBe(false);
  condense.run(ctx());
  expect(store.getState()).toBe(before);
  expect(source.growRuns).toHaveLength(0);
});

it('labels 导入文本… with an ellipsis, without a shortcut or submenu', () => {
  const { ctx } = setup('a');
  const entry = importEntry(ctx());
  expect([entry.label, entry.shortcut, 'children' in entry]).toEqual([
    '导入文本…',
    undefined,
    false,
  ]);
});

it.each([
  ['nothing', [], true],
  ['the target alone', ['a'], true],
  ['another single node', ['b'], true],
  ['two nodes', ['a', 'b'], false],
] as const)('enables 导入文本… like AI 生长 with %s selected', (_, selection, enabled) => {
  const { ctx, store } = setup('a');
  store.getState().setSelection([...selection]);
  expect(importEntry(ctx()).isEnabled(ctx())).toBe(enabled);
  expect(growEntry(ctx()).isEnabled(ctx())).toBe(enabled);
});

it.each(['a', 'r', 'f'])(
  'requests the import dialog for right-clicked %s without touching the store',
  (target) => {
    const { ctx, store, source, importRequests } = setup(target);
    store.getState().setSelection([]);
    const before = store.getState();
    importEntry(ctx()).run(ctx());
    expect(importRequests).toEqual([target]);
    expect(store.getState()).toBe(before);
    expect(source.importRuns).toHaveLength(0);
  },
);

it.each([
  ['expand', 'f'],
  ['reframe', 'a'],
  ['condense', 'r'],
  ['examples', 'b'],
] as const)(
  'maps %s to the exact Grow input for right-clicked target %s',
  async (action, target) => {
    const { ctx, store, source } = setup(target);
    store.getState().setSelection([target]);
    growChild(ctx(), action).run(ctx());
    const run = source.growRun(0);
    expect(run.input).toStrictEqual({
      action,
      targetId: target satisfies NodeId,
      title: MAP.title,
      roots: MAP.roots,
    });
    expect(store.getState()).toMatchObject({ generating: true, canUndo: false });
    expect(store.getState().map).toBe(MAP);
    run.finish();
    await vi.waitFor(() => {
      expect(store.getState().generating).toBe(false);
    });
  },
);

it.each(['generate', 'grow'] as const)(
  'disables Grow and refuses direct execution during an active %s session',
  async (mode) => {
    const generating = mode === 'generate';
    const { ctx, store, source, importRequests } = setup('r', generating ? mapOf(node('r')) : MAP);
    store.getState().setSelection(['r']);
    const done = generating
      ? store.getState().generate('主题')
      : store.getState().grow('expand', 'r');
    const before = store.getState();
    expect(growEntry(ctx()).isEnabled(ctx())).toBe(false);
    expect(importEntry(ctx()).isEnabled(ctx())).toBe(false);
    growChild(ctx(), 'examples').run(ctx());
    importEntry(ctx()).run(ctx());
    expect(store.getState()).toBe(before);
    expect(importRequests).toEqual([]);
    expect(source.growRuns).toHaveLength(generating ? 0 : 1);
    if (generating) source.run(0).finish();
    else source.growRun(0).finish();
    await done;
  },
);

it('disables Grow and guards direct execution after AI becomes unavailable', async () => {
  const { ctx, store, source, importRequests } = setup('r');
  store.getState().setSelection(['r']);
  const done = store.getState().grow('expand', 'r');
  source.growRun(0).fail(new GenerateError('ai-unavailable'));
  await done;
  const before = store.getState();
  expect(before.aiUnavailable).toBe(true);
  expect(growEntry(ctx()).isEnabled(ctx())).toBe(false);
  expect(importEntry(ctx()).isEnabled(ctx())).toBe(false);
  growChild(ctx(), 'expand').run(ctx());
  importEntry(ctx()).run(ctx());
  expect(store.getState()).toBe(before);
  expect(importRequests).toEqual([]);
  expect(source.growRuns).toHaveLength(1);
});

it('creates after the targeted sibling, names in one group and renames only the target', () => {
  const { store, run } = setup('b');
  run('add-sibling');
  expect(store.getState().map?.roots[0]?.children.map((child) => child.id)).toEqual([
    'a',
    'b',
    'new',
    'c',
  ]);
  expect(store.getState().editing).toEqual({ id: 'new', created: true });
  store.getState().commitTitle('新兄弟');
  store.getState().undo();
  expect(store.getState().map?.roots).toEqual(MAP.roots);
  expect(store.getState().canUndo).toBe(false);
  store.getState().setSelection(['a', 'b', 'c']);
  run('rename');
  expect(store.getState().selectedIds).toEqual(['a', 'b', 'c']);
  expect(store.getState().editing).toEqual({ id: 'b', created: false });
  store.getState().commitTitle('目标');
  expect(store.getState().map?.roots[0]?.children.map((child) => child.text)).toEqual([
    'A',
    '目标',
    'C',
  ]);
});
it('expands a collapsed target inside the creation group and cancels without history', () => {
  const { store, run } = setup();
  store.getState().dispatch({ op: 'update_node', id: 'a', collapsed: true });
  const before = store.getState().map;
  run('add-child');
  expect(store.getState().map?.roots[0]?.children[0]?.collapsed).toBeUndefined();
  expect(store.getState().map?.roots[0]?.children[0]?.children.map((child) => child.id)).toEqual([
    'aa',
    'new',
  ]);
  store.getState().cancelEdit();
  expect(store.getState().map?.roots).toEqual(before?.roots);
  store.getState().undo();
  expect(store.getState().map?.roots).toEqual(MAP.roots);
  expect(store.getState().canUndo).toBe(false);
});
it.each(['a', 'f'])(
  'deletes the selected set or only unselected target %s in one undo',
  (target) => {
    const { store, run } = setup(target);
    run('delete');
    expect(store.getState().map?.roots.map((root) => root.id)).toEqual(
      target === 'a' ? ['r', 'f'] : ['r'],
    );
    expect(store.getState().map?.roots[0]?.children.map((child) => child.id)).toEqual(
      target === 'a' ? [] : ['a', 'b', 'c'],
    );
    store.getState().undo();
    expect(store.getState().map?.roots).toEqual(MAP.roots);
    expect(store.getState().canUndo).toBe(false);
  },
);
it('toggles only the target and labels expansion from the current tree', () => {
  const { store, ctx, run } = setup();
  expect(nodeMenu.list(ctx()).find((item) => item.id === 'collapse')).toMatchObject({
    label: '折叠子节点',
    shortcut: 'Ctrl/Cmd+.',
  });
  run('collapse');
  expect(store.getState().map?.roots[0]?.children.map((child) => child.collapsed === true)).toEqual(
    [true, false, false],
  );
  expect(nodeMenu.list(ctx()).find((item) => item.id === 'collapse')).toMatchObject({
    label: '展开子节点',
    shortcut: 'Ctrl/Cmd+.',
  });
  run('collapse');
  expect(store.getState().map?.roots[0]?.children[0]?.collapsed).toBeUndefined();
  store.getState().undo();
  store.getState().undo();
  expect(store.getState().map?.roots).toEqual(MAP.roots);
});
// Delta canvas-editing "Collapse control on the node": the control and the menu item build one op.
it('builds the update_node that flips collapsed for an expanded or a collapsed node', () => {
  const collapsed = mapOf(node('r', [node('a', [node('aa')], { collapsed: true })]));
  expect(toggleCollapseOp(MAP, 'a')).toStrictEqual({ op: 'update_node', id: 'a', collapsed: true });
  expect(toggleCollapseOp(collapsed, 'a')).toStrictEqual({
    op: 'update_node',
    id: 'a',
    collapsed: false,
  });
});
it('dispatches from the collapse item exactly the op the shared builder gives', () => {
  const { ctx } = setup();
  const dispatch = vi.fn();
  const context = ctx();
  const entry = nodeMenu.list(context).find((item) => item.id === 'collapse');
  if (entry === undefined || !('run' in entry)) throw new Error('missing collapse action');
  entry.run({ ...context, actions: { ...context.actions, dispatch } });
  expect(dispatch.mock.calls).toStrictEqual([[{ op: 'update_node', id: 'a', collapsed: true }]]);
});
it('detaches at the exact fractional layout position and restores parent index and subtree', () => {
  const { store, run } = setup();
  run('detach');
  expect(store.getState().groupOpen).toBe(false);
  expect(store.getState().map?.roots.at(-1)).toEqual({
    ...nodeIn(MAP, 'a'),
    position: { x: 320.25, y: 88.75 },
  });
  expect(store.getState().map?.roots[0]?.children.map((child) => child.id)).toEqual(['b', 'c']);
  store.getState().undo();
  expect(store.getState().map?.roots).toEqual(MAP.roots);
  expect(store.getState().canUndo).toBe(false);
});
it('refuses protected roots, missing positions and missing or hidden targets without mutations', () => {
  for (const target of ['r', 'f', 'missing', 'aa']) {
    const { store, ctx, focusRequests, importRequests } = setup(target);
    store.getState().dispatch({ op: 'update_node', id: 'a', collapsed: true });
    const before = store.getState();
    for (const entry of nodeMenu.list(ctx())) {
      if ('run' in entry && (!entry.isEnabled(ctx()) || target === 'missing' || target === 'aa'))
        entry.run(ctx());
    }
    expect(store.getState()).toBe(before);
    expect([focusRequests, importRequests]).toEqual([[], []]);
  }
  const { store, ctx } = setup('b');
  const before = store.getState();
  const detach = nodeMenu.list(ctx()).find((entry) => entry.id === 'detach');
  if (detach === undefined || !('run' in detach)) throw new Error('missing menu action detach');
  detach.run(ctx());
  expect(store.getState()).toBe(before);
});

it('resolves extension child labels and enforces both enablement gates at execution', () => {
  const registry = createMenuRegistry();
  const { ctx, store } = setup();
  registry.register({
    id: 'annotate',
    label: (context) => `标记 ${nodeIn(context.map, context.target).text}`,
    isEnabled: (context) => context.selection.includes('a'),
    children: [
      {
        id: 'name',
        label: (context) => `命名 ${nodeIn(context.map, context.target).text}`,
        isEnabled: (context) => context.selection.includes('b'),
        run: (context) => {
          context.actions.dispatch({ op: 'update_node', id: context.target, text: '标记结果' });
        },
      },
    ],
  });
  const entry = registry.list(ctx())[0];
  if (entry === undefined || !('children' in entry)) throw new Error('missing annotation submenu');
  const child = entry.children[0];
  if (child === undefined) throw new Error('missing annotation action');
  expect(entry.label).toBe('标记 A');
  expect(child.label).toBe('命名 A');
  store.getState().setSelection(['b']);
  child.run(ctx());
  expect(store.getState().map).toBe(MAP);
  store.getState().setSelection(['a']);
  child.run(ctx());
  expect(store.getState().map).toBe(MAP);
  expect(store.getState().canUndo).toBe(false);
  store.getState().setSelection(['a', 'b']);
  child.run(ctx());
  expect(store.getState().map).toStrictEqual(
    mapOf(
      node('r', [node('a', [node('aa')], { text: '标记结果' }), node('b'), node('c')]),
      node('f', [node('fc')], { position: { x: 700.25, y: 200.75 } }),
    ),
  );
  store.getState().undo();
  expect(store.getState().map).toStrictEqual(MAP);
  expect(store.getState().canUndo).toBe(false);
});
