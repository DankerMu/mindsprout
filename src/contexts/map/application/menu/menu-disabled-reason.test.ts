import { describe, expect, it } from 'vitest';
import { FakeAiSource } from '../../../../../tests/support/generate-source';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import type { NodeId } from '../../domain/types';
import { createEditorStore } from '../editor-store/editor-store';
import { createMenuRegistry, nodeMenu, type MenuContext } from './menu';

// r is the primary root, f a floating root; a has one child, r three.
const MAP = mapOf(
  node('r', [node('a', [node('aa')]), node('b'), node('c')]),
  node('f', [node('fc')], { position: { x: 700, y: 200 } }),
);

interface Situation {
  readonly target: NodeId;
  readonly selection?: readonly NodeId[];
  readonly generating?: boolean;
  readonly aiUnavailable?: boolean;
}

// The registry is pure in its context: a real store supplies the actions, the
// situation under test overrides the two AI flags the store exposes.
function context({
  target,
  selection = [target],
  generating = false,
  aiUnavailable = false,
}: Situation): MenuContext {
  const store = createEditorStore({ newId: () => 'new', generateSource: new FakeAiSource() });
  store.getState().load(MAP);
  return {
    target,
    map: MAP,
    selection,
    positions: new Map(),
    actions: { ...store.getState(), generating, aiUnavailable },
    requestNoteFocus: () => undefined,
    requestImport: () => undefined,
  };
}

function entry(ctx: MenuContext, id: string) {
  const found = nodeMenu.list(ctx).find((item) => item.id === id);
  if (found === undefined) throw new Error(`missing menu item ${id}`);
  return found;
}

function child(ctx: MenuContext, id: string) {
  const grow = entry(ctx, 'ai-grow');
  if (!('children' in grow)) throw new Error('AI Grow is not a submenu');
  const found = grow.children.find((item) => item.id === id);
  if (found === undefined) throw new Error(`missing Grow action ${id}`);
  return found;
}

// Disabled with no reason: the key is present on the resolved entry and holds undefined.
function expectNoReason(resolved: { isEnabled(ctx: MenuContext): boolean }, ctx: MenuContext) {
  expect('disabledReason' in resolved).toBe(true);
  expect((resolved as { disabledReason?: unknown }).disabledReason).toBeUndefined();
  return expect(resolved.isEnabled(ctx));
}

describe('menu disabled reasons', () => {
  it.each([
    ['add-sibling', 'r', '根节点没有兄弟节点'],
    ['add-sibling', 'f', '根节点没有兄弟节点'],
    ['delete', 'r', '主根不能删除'],
    ['detach', 'r', '主根不能脱离'],
    ['detach', 'f', '已经是浮动节点'],
  ] as const)('reports %s on %s as disabled because %s', (id, target, reason) => {
    const ctx = context({ target });
    const resolved = entry(ctx, id);
    expect(resolved.isEnabled(ctx)).toBe(false);
    expect(resolved.disabledReason).toBe(reason);
  });

  it.each(['ai-grow', 'import-text'])('gives %s the AI reasons in priority order', (id) => {
    const unavailable = context({ target: 'a', aiUnavailable: true });
    expect(entry(unavailable, id).disabledReason).toBe('AI 未配置');
    const both = context({ target: 'a', selection: ['a', 'b'], aiUnavailable: true });
    expect(entry(both, id).isEnabled(both)).toBe(false);
    expect(entry(both, id).disabledReason).toBe('AI 未配置');
    const multi = context({ target: 'a', selection: ['a', 'b'] });
    expect(entry(multi, id).isEnabled(multi)).toBe(false);
    expect(entry(multi, id).disabledReason).toBe('选中了多个节点');
  });

  it.each([
    ['ai-grow', {}],
    ['import-text', {}],
    ['ai-grow', { selection: ['a', 'b'] }],
    ['import-text', { selection: ['a', 'b'] }],
    ['ai-grow', { aiUnavailable: true }],
    ['import-text', { aiUnavailable: true }],
    ['ai-grow', { selection: ['a', 'b'], aiUnavailable: true }],
    ['import-text', { selection: ['a', 'b'], aiUnavailable: true }],
  ] as const)('gives %s no reason during a session (%o)', (id, situation) => {
    const ctx = context({ target: 'a', generating: true, ...situation });
    expectNoReason(entry(ctx, id), ctx).toBe(false);
  });

  it('reports 导入文本… as disabled with no reason during a real session', async () => {
    const source = new FakeAiSource();
    const store = createEditorStore({ newId: () => 'new', generateSource: source });
    store.getState().load(MAP);
    store.getState().setSelection(['a']);
    const done = store.getState().grow('expand', 'a');
    const state = store.getState();
    expect(state.generating).toBe(true);
    const ctx: MenuContext = {
      target: 'a',
      map: MAP,
      selection: state.selectedIds,
      positions: new Map(),
      actions: state,
      requestNoteFocus: () => undefined,
      requestImport: () => undefined,
    };
    expectNoReason(entry(ctx, 'import-text'), ctx).toBe(false);
    source.growRun(0).finish();
    await done;
  });

  it('gives 精简 its own reason below two children, whatever its parent says', () => {
    for (const situation of [
      { target: 'a' },
      { target: 'a', aiUnavailable: true },
      { target: 'a', generating: true },
    ] as const) {
      const ctx = context(situation);
      expect(child(ctx, 'condense').isEnabled(ctx)).toBe(false);
      expect(child(ctx, 'condense').disabledReason).toBe('至少需要两个子节点');
    }
    const ctx = context({ target: 'b' });
    expect(child(ctx, 'condense').disabledReason).toBe('至少需要两个子节点');
  });

  it('gives 精简 with two or more children no reason', () => {
    for (const situation of [
      { target: 'r' },
      { target: 'r', selection: ['r', 'a'] },
      { target: 'r', aiUnavailable: true },
    ] as const) {
      const ctx = context(situation);
      expectNoReason(child(ctx, 'condense'), ctx).toBe(true);
    }
  });

  it.each(['expand', 'reframe', 'examples'])('never gives %s a reason', (id) => {
    for (const situation of [
      { target: 'r' },
      { target: 'b' },
      { target: 'f', selection: ['f', 'a'] },
      { target: 'a', aiUnavailable: true },
      { target: 'a', generating: true, aiUnavailable: true },
    ] as const) {
      const ctx = context(situation);
      expectNoReason(child(ctx, id), ctx).toBe(true);
    }
  });

  it('gives 删除 on a floating root no reason', () => {
    const ctx = context({ target: 'f' });
    expectNoReason(entry(ctx, 'delete'), ctx).toBe(true);
  });

  it('gives every enabled item, submenu and child no reason', () => {
    const ctx = context({ target: 'a' });
    const items = nodeMenu.list(ctx);
    expect(items.map((item) => item.id)).toEqual([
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
    for (const item of items) {
      expectNoReason(item, ctx).toBe(true);
      if ('children' in item) {
        for (const nested of item.children.filter((candidate) => candidate.isEnabled(ctx)))
          expectNoReason(nested, ctx).toBe(true);
      }
    }
  });

  it('resolves a reason only for a disabled item that states one', () => {
    const registry = createMenuRegistry();
    registry.register({
      id: 'enabled-with-reason',
      label: '有原因但可用',
      isEnabled: () => true,
      disabledReason: () => '不应出现',
      run: () => undefined,
    });
    registry.register({
      id: 'disabled-without-reason',
      label: '不可用无原因',
      isEnabled: () => false,
      run: () => undefined,
    });
    registry.register({
      id: 'disabled-submenu',
      label: '不可用子菜单',
      isEnabled: () => false,
      disabledReason: () => '子菜单原因',
      children: [
        {
          id: 'disabled-child',
          label: '不可用子项',
          isEnabled: () => false,
          disabledReason: () => '子项原因',
          run: () => undefined,
        },
      ],
    });
    const ctx = context({ target: 'a' });
    const [enabled, disabled, submenu] = registry.list(ctx);
    if (enabled === undefined || disabled === undefined || submenu === undefined)
      throw new Error('missing registered items');
    expectNoReason(enabled, ctx).toBe(true);
    expectNoReason(disabled, ctx).toBe(false);
    expect(submenu.disabledReason).toBe('子菜单原因');
    if (!('children' in submenu)) throw new Error('missing submenu');
    expect(submenu.children.map((nested) => nested.disabledReason)).toEqual(['子项原因']);
  });
});
