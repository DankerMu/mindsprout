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
}

interface MenuAction extends MenuFields {
  readonly colorToken?: ColorToken;
  run(ctx: MenuContext): void;
}

interface MenuSubmenu extends MenuFields {
  readonly children: readonly MenuAction[];
}

export type MenuItem = MenuAction | MenuSubmenu;

function resolveAction(item: MenuAction, ctx: MenuContext, parent?: MenuSubmenu) {
  return {
    ...item,
    label: typeof item.label === 'function' ? item.label(ctx) : item.label,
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
              label: typeof item.label === 'function' ? item.label(ctx) : item.label,
              children: item.children.map((child) => resolveAction(child, ctx, item)),
            }
          : resolveAction(item, ctx),
      );
    },
  };
}

// The one collapse toggle: the menu item and the node's collapse control both dispatch it.
export function toggleCollapseOp(map: MindMap, id: NodeId): TreeOp {
  return { op: 'update_node', id, collapsed: findNode(map, id)?.collapsed !== true };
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
  isEnabled: (ctx) => parentOf(ctx.map.roots, ctx.target) !== undefined,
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
  isEnabled: (ctx) => ctx.map.roots[0]?.id !== ctx.target,
  run: (ctx) => {
    if (!ctx.selection.includes(ctx.target)) ctx.actions.select(ctx.target);
    ctx.actions.deleteSelection();
  },
});
nodeMenu.register({
  id: 'collapse',
  label: (ctx) => (findNode(ctx.map, ctx.target)?.collapsed === true ? '展开子节点' : '折叠子节点'),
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
  isEnabled: () => true,
  run: (ctx) => {
    ctx.actions.select(ctx.target);
    ctx.requestNoteFocus(ctx.target);
  },
});
nodeMenu.register({
  id: 'detach',
  label: '脱离为浮动节点',
  isEnabled: (ctx) => parentOf(ctx.map.roots, ctx.target) !== undefined,
  run: (ctx) => {
    const position = ctx.positions.get(ctx.target);
    if (position !== undefined) {
      ctx.actions.dispatch({ op: 'move_node', id: ctx.target, newParentId: null, position });
    }
  },
});
// The AI entries' shared rule: at most one node selected, no AI session running, AI available.
function aiEnabled(ctx: MenuContext): boolean {
  return ctx.selection.length <= 1 && !ctx.actions.generating && !ctx.actions.aiUnavailable;
}

nodeMenu.register({
  id: 'ai-grow',
  label: 'AI 生长',
  isEnabled: aiEnabled,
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
      isEnabled: (ctx) => (findNode(ctx.map, ctx.target)?.children.length ?? 0) >= 2,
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
  isEnabled: aiEnabled,
  run: (ctx) => {
    ctx.requestImport(ctx.target);
  },
});
