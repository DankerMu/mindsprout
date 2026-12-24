import type { TreeOp } from '../../domain/tree-op';
import type { ColorToken, MindMap, NodeId, Position } from '../../domain/types';
import type { EditorState } from '../editor-store/editor-store';
import { findNode, parentOf, visibleIds } from '../editor-store/selection';

export interface MenuContext {
  readonly target: NodeId;
  readonly map: MindMap;
  readonly selection: readonly NodeId[];
  readonly positions: ReadonlyMap<NodeId, Position>;
  readonly requestNoteFocus: (target: NodeId) => void;
  readonly requestImport: (target: NodeId) => void;
  readonly actions: Pick<
    EditorState,
    | 'createNode'
    | 'startEdit'
    | 'select'
    | 'deleteSelection'
    | 'dispatch'
    | 'runGrouped'
    | 'grow'
    | 'generating'
    | 'aiUnavailable'
  >;
}

interface MenuFields {
  readonly id: string;
  readonly label: string | ((ctx: MenuContext) => string);
  readonly shortcut?: string;
  isEnabled(ctx: MenuContext): boolean;
  // Why the item is disabled; `list()` reports it only while `isEnabled` is false.
  disabledReason?(ctx: MenuContext): string | undefined;
}

interface MenuAction extends MenuFields {
  readonly colorToken?: ColorToken;
  run(ctx: MenuContext): void;
}

interface MenuSubmenu extends MenuFields {
  readonly children: readonly MenuAction[];
}

export type MenuItem = MenuAction | MenuSubmenu;

function resolveFields(item: MenuFields, ctx: MenuContext) {
  return {
    label: typeof item.label === 'function' ? item.label(ctx) : item.label,
    disabledReason: item.isEnabled(ctx) ? undefined : item.disabledReason?.(ctx),
  };
}

function resolveAction(item: MenuAction, ctx: MenuContext, parent?: MenuSubmenu) {
  return {
    ...item,
    ...resolveFields(item, ctx),
    run(context: MenuContext): void {
      if (
        visibleIds(context.map).includes(context.target) &&
        item.isEnabled(context) &&
        (parent === undefined || parent.isEnabled(context))
      )
        item.run(context);
    },
  };
}

export function createMenuRegistry() {
  const items: MenuItem[] = [];
  return {
    register(item: MenuItem): void {
      if (items.some((entry) => entry.id === item.id))
        throw new Error(`Duplicate menu item: ${item.id}`);
      items.push(item);
    },
    list(ctx: MenuContext) {
      return items.map((item) =>
        'children' in item
          ? {
              ...item,
              ...resolveFields(item, ctx),
              children: item.children.map((child) => resolveAction(child, ctx, item)),
            }
          : resolveAction(item, ctx),
      );
    },
  };
}

// The menu item, collapse control and keyboard shortcut all dispatch the same toggle.
export function toggleCollapseOp(map: MindMap, id: NodeId): TreeOp {
  return { op: 'update_node', id, collapsed: findNode(map, id)?.collapsed !== true };
}

// One predicate per guard: the item is enabled exactly when it yields no blocker.
// A `null` blocker disables the item without a reason.
function guardedBy(blocker: (ctx: MenuContext) => string | null | undefined) {
  return {
    isEnabled: (ctx: MenuContext) => blocker(ctx) === undefined,
    disabledReason: (ctx: MenuContext) => blocker(ctx) ?? undefined,
  };
}

function isRoot(ctx: MenuContext): boolean {
  return parentOf(ctx.map.roots, ctx.target) === undefined;
}

function isPrimaryRoot(ctx: MenuContext): boolean {
  return ctx.map.roots[0]?.id === ctx.target;
}

export const nodeMenu = createMenuRegistry();
nodeMenu.register({
  id: 'add-child',
  label: '添加子节点',
  shortcut: 'Tab',
  isEnabled: () => true,
  run: (ctx) => {
    ctx.actions.createNode(ctx.target);
  },
});
nodeMenu.register({
  id: 'add-sibling',
  label: '添加兄弟节点',
  shortcut: 'Enter',
  ...guardedBy((ctx) => (isRoot(ctx) ? '根节点没有兄弟节点' : undefined)),
  run: (ctx) => {
    const parent = parentOf(ctx.map.roots, ctx.target);
    if (parent !== undefined) {
      ctx.actions.createNode(
        parent.id,
        parent.children.findIndex((child) => child.id === ctx.target) + 1,
      );
    }
  },
});
nodeMenu.register({
  id: 'rename',
  label: '重命名',
  shortcut: 'F2',
  isEnabled: () => true,
  run: (ctx) => {
    ctx.actions.startEdit(ctx.target);
  },
});
nodeMenu.register({
  id: 'delete',
  label: '删除',
  shortcut: 'Delete',
  ...guardedBy((ctx) => (isPrimaryRoot(ctx) ? '主根不能删除' : undefined)),
  run: (ctx) => {
    if (!ctx.selection.includes(ctx.target)) ctx.actions.select(ctx.target);
    ctx.actions.deleteSelection();
  },
});
nodeMenu.register({
  id: 'collapse',
  label: (ctx) => (findNode(ctx.map, ctx.target)?.collapsed === true ? '展开子节点' : '折叠子节点'),
  shortcut: 'Ctrl/Cmd+.',
  isEnabled: () => true,
  run: (ctx) => {
    ctx.actions.dispatch(toggleCollapseOp(ctx.map, ctx.target));
  },
});

const COLOR_LABELS: Record<ColorToken, string> = {
  red: '红',
  orange: '橙',
  yellow: '黄',
  green: '绿',
  blue: '蓝',
  purple: '紫',
};

nodeMenu.register({
  id: 'color',
  label: '设置颜色',
  isEnabled: () => true,
  children: (['red', 'orange', 'yellow', 'green', 'blue', 'purple', null] as const).map(
    (color: ColorToken | null) => ({
      id: color ?? 'clear',
      label: color === null ? '无颜色' : COLOR_LABELS[color],
      ...(color === null ? {} : { colorToken: color }),
      isEnabled: () => true,
      run: (ctx: MenuContext) => {
        const ids = ctx.selection.includes(ctx.target) ? ctx.selection : [ctx.target];
        ctx.actions.runGrouped('color', () => {
          for (const id of ids) ctx.actions.dispatch({ op: 'update_node', id, color });
        });
      },
    }),
  ),
});
nodeMenu.register({
  id: 'edit-note',
  label: '编辑备注',
  shortcut: 'Shift+Enter',
  isEnabled: () => true,
  run: (ctx) => {
    ctx.actions.select(ctx.target);
    ctx.requestNoteFocus(ctx.target);
  },
});
nodeMenu.register({
  id: 'detach',
  label: '脱离为浮动节点',
  ...guardedBy((ctx) => {
    if (!isRoot(ctx)) return undefined;
    return isPrimaryRoot(ctx) ? '主根不能脱离' : '已经是浮动节点';
  }),
  run: (ctx) => {
    const position = ctx.positions.get(ctx.target);
    if (position !== undefined) {
      ctx.actions.dispatch({ op: 'move_node', id: ctx.target, newParentId: null, position });
    }
  },
});
// The AI entries' shared rule: no AI session running, AI available, at most one node selected.
// A session has no reason: the menu does not open then.
const aiGuard = guardedBy((ctx) => {
  if (ctx.actions.generating) return null;
  if (ctx.actions.aiUnavailable) return 'AI 未配置';
  return ctx.selection.length > 1 ? '选中了多个节点' : undefined;
});

nodeMenu.register({
  id: 'ai-grow',
  label: 'AI 生长',
  ...aiGuard,
  children: [
    {
      id: 'expand',
      label: '展开',
      shortcut: 'Ctrl/Cmd+Enter',
      isEnabled: () => true,
      run: (ctx) => {
        void ctx.actions.grow('expand', ctx.target);
      },
    },
    {
      id: 'reframe',
      label: '换个角度',
      isEnabled: () => true,
      run: (ctx) => {
        void ctx.actions.grow('reframe', ctx.target);
      },
    },
    {
      id: 'condense',
      label: '精简',
      ...guardedBy((ctx) =>
        (findNode(ctx.map, ctx.target)?.children.length ?? 0) < 2
          ? '至少需要两个子节点'
          : undefined,
      ),
      run: (ctx) => {
        void ctx.actions.grow('condense', ctx.target);
      },
    },
    {
      id: 'examples',
      label: '举例',
      isEnabled: () => true,
      run: (ctx) => {
        void ctx.actions.grow('examples', ctx.target);
      },
    },
  ],
});
nodeMenu.register({
  id: 'import-text',
  label: '导入文本…',
  ...aiGuard,
  run: (ctx) => {
    ctx.requestImport(ctx.target);
  },
});
