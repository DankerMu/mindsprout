'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
} from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { visibleIds } from '../../contexts/map/application/editor-store/selection';
import { nodeMenu, type MenuContext } from '../../contexts/map/application/menu/menu';
import type { MindMap, NodeId, Position } from '../../contexts/map/domain/types';
import { NODE_COLOR_CLASSES } from './MindNodeView';

// A resolved action of the registry: a top-level item without a submenu, or a submenu's child.
type MenuEntry = Exclude<ReturnType<typeof nodeMenu.list>[number], { children: unknown }>;

export interface CanvasMenu {
  getState(): EditorState;
  readonly requestNoteFocus: (target: NodeId) => void;
  readonly requestImport: (target: NodeId) => void;
}
interface MenuSession {
  target: NodeId;
  map: MindMap;
  positions: ReadonlyMap<NodeId, Position>;
  point: Position;
  canvas: HTMLElement;
}

function menuContext(
  session: MenuSession,
  map: MindMap,
  positions: ReadonlyMap<NodeId, Position>,
  controls: CanvasMenu | undefined,
): MenuContext | undefined {
  if (controls === undefined) return;
  const state = controls.getState();
  if (map !== session.map || positions !== session.positions) return;
  if (state.generating || state.map !== session.map || state.editing !== null) return;
  if (state.menuTargetId !== session.target) return;
  if (!visibleIds(state.map).includes(session.target)) return;
  return {
    target: session.target,
    map: state.map,
    selection: state.selectedIds,
    positions,
    actions: state,
    requestNoteFocus: controls.requestNoteFocus,
    requestImport: controls.requestImport,
  };
}

export function useContextMenu(
  map: MindMap,
  positions: ReadonlyMap<NodeId, Position>,
  controls: CanvasMenu | undefined,
) {
  const [session, setSession] = useState<MenuSession | null>(null);
  const owner = useRef<MenuSession | null>(null);
  const live = useRef({ map, positions, controls });
  useLayoutEffect(() => {
    live.current = { map, positions, controls };
  }, [map, positions, controls]);

  function close(expected: MenuSession, focus = false) {
    if (owner.current !== expected) return;
    owner.current = null;
    const state = live.current.controls?.getState();
    if (state?.menuTargetId === expected.target) state.closeMenu();
    setSession(null);
    if (focus) expected.canvas.focus();
  }
  function context(expected: MenuSession): MenuContext | undefined {
    if (owner.current !== expected) return;
    const current = live.current;
    return menuContext(expected, current.map, current.positions, current.controls);
  }
  useEffect(() => {
    if (session !== null && context(session) === undefined) close(session);
  });
  useEffect(
    () => () => {
      const expected = owner.current;
      owner.current = null;
      const state = live.current.controls?.getState();
      if (expected !== null && state?.menuTargetId === expected.target) state.closeMenu();
    },
    [],
  );

  return {
    open(event: MouseEvent, target: NodeId) {
      const state = controls?.getState();
      if (state?.map !== map || state.generating || state.editing !== null) return;
      if (!positions.has(target)) return;
      const canvas = event.currentTarget.closest<HTMLElement>('[role="region"]');
      if (canvas === null) return;
      event.preventDefault();
      state.openMenu(target);
      const next = {
        target,
        map,
        positions,
        point: { x: event.clientX, y: event.clientY },
        canvas,
      };
      owner.current = next;
      setSession(next);
    },
    menu:
      session === null ? null : (
        <ContextMenu
          key={`${session.target}:${session.point.x.toString()}:${session.point.y.toString()}`}
          session={session}
          current={menuContext(session, map, positions, controls)}
          context={() => context(session)}
          close={(focus) => {
            close(session, focus);
          }}
        />
      ),
  };
}

// Opened at the pointer, not by a trigger: a zero-size anchor at the press point. The menu sits
// beside the point and moves along the vertical axis to stay inside the viewport, flipping to the
// point's left near the right edge (design D6 "Viewport"); `--available-height` then spans the
// viewport, so only a menu taller than the viewport scrolls.
const PLACEMENT = { side: 'inline-end', align: 'start', collision: { align: 'shift' } } as const;

// Base UI activates an item and opens a submenu on every Enter or Space keydown, auto-repeats
// included: a held Enter on AI 生长 would open the submenu and then run 展开, a Grow request the
// user never chose. A repeated keydown does neither.
const ignoreRepeat: NonNullable<ComponentProps<typeof DropdownMenuItem>['onKeyDown']> = (event) => {
  if (!event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  event.preventBaseUIHandler();
};

function ContextMenu({
  session,
  current,
  context,
  close,
}: {
  session: MenuSession;
  current: MenuContext | undefined;
  context: () => MenuContext | undefined;
  close: (focus?: boolean) => void;
}) {
  const anchor = useMemo(() => {
    const { x, y } = session.point;
    return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
  }, [session]);
  const reasonIds = useId();
  if (current === undefined) return null;
  // Focus moves to the canvas before the entry runs, so an entry with a focus target of its own
  // (the title editor, the note field, the import dialog) keeps it (design D6).
  function activate(entry: MenuEntry): boolean {
    const ctx = context();
    if (ctx === undefined || !entry.isEnabled(ctx)) return false;
    close(true);
    entry.run(ctx);
    return true;
  }
  return (
    // Not modal: a press outside reaches what it lands on and keeps its focus there. Open while
    // mounted, so every change the menu reports is a close. It returns no focus itself
    // (`finalFocus={false}` below): Escape focuses the canvas here, and a close-time return
    // would otherwise land after an entry's own focus target took focus.
    <DropdownMenu
      open
      modal={false}
      onOpenChange={(_, details) => {
        close(details.reason === 'escape-key');
      }}
    >
      <DropdownMenuContent
        aria-label="节点菜单"
        anchor={anchor}
        side={PLACEMENT.side}
        align={PLACEMENT.align}
        collisionAvoidance={PLACEMENT.collision}
        finalFocus={false}
        onContextMenu={(event) => {
          event.preventDefault();
        }}
        onKeyDown={(event) => {
          // Base UI's Tab moves focus to its focus guard, outside every `[role="menu"]` while the
          // menu stays open, where the canvas would run its shortcuts; Tab closes the menu instead.
          // A Tab in a submenu reaches this handler too, as React events bubble through portals; a
          // Shift+Tab there does not: Base UI's list navigation closes the submenu and returns
          // focus to its parent item, where a further Tab or Shift+Tab lands here.
          if (event.key !== 'Tab') return;
          event.preventDefault();
          close(true);
        }}
      >
        {nodeMenu.list(current).map((entry) =>
          'children' in entry ? (
            <DropdownMenuSub key={entry.id}>
              <DropdownMenuSubTrigger
                disabled={!entry.isEnabled(current)}
                aria-describedby={
                  entry.disabledReason === undefined ? undefined : `${reasonIds}${entry.id}`
                }
                onKeyDown={ignoreRepeat}
              >
                {entry.label}
                <DisabledReason id={`${reasonIds}${entry.id}`} reason={entry.disabledReason} />
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {entry.children.map((child) => (
                  <MenuItem
                    key={child.id}
                    entry={child}
                    disabled={!entry.isEnabled(current) || !child.isEnabled(current)}
                    activate={activate}
                  />
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : (
            <MenuItem
              key={entry.id}
              entry={entry}
              disabled={!entry.isEnabled(current)}
              activate={activate}
            />
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MenuItem({
  entry,
  disabled,
  activate,
}: {
  entry: MenuEntry;
  disabled: boolean;
  activate: (entry: MenuEntry) => boolean;
}) {
  const reasonId = useId();
  return (
    <DropdownMenuItem
      disabled={disabled}
      aria-describedby={entry.disabledReason === undefined ? undefined : reasonId}
      closeOnClick={false}
      onKeyDown={ignoreRepeat}
      onClick={(event) => {
        // Base UI's own click handlers run after this one; its list refocuses the clicked item,
        // which would take focus back from the canvas or from the entry's own focus target.
        if (activate(entry)) event.preventBaseUIHandler();
      }}
    >
      {entry.colorToken !== undefined && (
        <span
          aria-hidden="true"
          className={`mind-node--color-${entry.colorToken} ${NODE_COLOR_CLASSES[entry.colorToken]} inline-block size-3`}
        />
      )}
      {entry.label}
      <DisabledReason id={reasonId} reason={entry.disabledReason} />
      {entry.shortcut !== undefined && (
        <DropdownMenuShortcut aria-hidden="true">{entry.shortcut}</DropdownMenuShortcut>
      )}
    </DropdownMenuItem>
  );
}

// Why the item is disabled, from the registry: secondary text on the item, always visible, and its
// accessible description (design D6). `aria-hidden` keeps the text out of the item's name, which
// stays its label; the item's `aria-describedby` still resolves to the hidden span.
function DisabledReason({ id, reason }: { id: string; reason: string | undefined }) {
  if (reason === undefined) return null;
  return (
    <span id={id} aria-hidden="true" className="text-xs text-muted-foreground">
      {reason}
    </span>
  );
}
