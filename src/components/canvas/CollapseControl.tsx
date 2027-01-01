import { Position } from '@xyflow/react';
import { createContext, useContext, useRef, type MouseEvent, type PointerEvent } from 'react';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { toggleCollapseOp } from '../../contexts/map/application/menu/menu';
import type { MindMap, NodeId } from '../../contexts/map/domain/types';

// The node's collapse toggle (design D8, delta canvas-editing "Collapse control on the node"). A
// sibling of the node box inside React Flow's node wrapper: outside the title button and the
// measured box, pointer only, never a Tab stop and never a selection change.

// The editor store, read at the moment of a press. MindMapCanvas provides it from its menu
// controls; without them, while Space holds the hand-pan, or outside the canvas it reads undefined
// and the control is inert.
export const CollapseStoreContext = createContext<() => EditorState | undefined>(() => undefined);

// Starts flush at the outgoing edge (the gap is padding of the hit area), so the
// pointer never crosses a gap that is not hoverable. 4 px padding + a 20 px chip fit the 32 px
// column gap. `nodrag` keeps React Flow's drag (which selects at threshold 0) off the press;
// `nopan` keeps the zoom pane's pan and double-click zoom off it.
const PLACEMENT = {
  right: 'top-1/2 left-full -translate-y-1/2 pl-1',
  left: 'top-1/2 right-full -translate-y-1/2 pr-1',
  bottom: 'top-full left-1/2 -translate-x-1/2 pt-1',
};
// The parent is React Flow's node wrapper, hovered while the pointer is over the box or the control.
// Hidden by visibility only: no layout change, no hit-testing. Never a bare `visible`, which would
// show through an unmeasured wrapper's visibility: hidden.
const HOVER_ONLY = 'invisible [:hover>&]:visible';
// Opaque: the chip sits over the start of the outgoing edge.
const CHIP =
  'flex h-5 min-w-5 items-center justify-center rounded-full border border-border bg-background px-1 text-xs leading-none text-muted-foreground';

// A store whose tree a toggle may change now: not while tree editing is locked or a title is edited.
type Editable = EditorState & { readonly map: MindMap };
function isEditable(state: EditorState | undefined): state is Editable {
  if (state === undefined) return false;
  return state.map !== null && !state.generating && state.editing === null;
}

interface CollapseControlProps {
  side: Position;
  id: NodeId;
  hiddenCount: number;
  selected: boolean;
}

export function CollapseControl({ id, hiddenCount, selected, side }: CollapseControlProps) {
  const store = useContext(CollapseStoreContext);
  // Decided at a primary-button press: a press during a title edit leaves the edit open, and its
  // click stays inert.
  const armed = useRef(false);
  const collapsed = hiddenCount > 0;
  const placement =
    side === Position.Bottom || side === Position.Left ? PLACEMENT[side] : PLACEMENT.right;

  const onPointerDown = (event: PointerEvent) => {
    // The button never takes focus: an open title editor would commit on blur, and focus would
    // drop to body when the mark hides.
    event.preventDefault();
    armed.current = event.button === 0 && isEditable(store());
  };
  const onPointerCancel = () => {
    armed.current = false;
  };
  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    // React Flow's node click would select the node.
    event.stopPropagation();
    const pressed = armed.current;
    armed.current = false;
    if (!pressed || !isEditable(store())) return;
    // Focus first: a field that loses focus here (the note) commits against the map as it is, before
    // the toggle replaces this node and its ancestors, and its commit is the earlier undo step.
    event.currentTarget.closest<HTMLElement>('[role="region"]')?.focus({ preventScroll: true });
    const state = store();
    if (isEditable(state)) state.dispatch(toggleCollapseOp(state.map, id));
  };
  const onDoubleClick = (event: MouseEvent) => {
    // React Flow's node double click would open the title editor.
    event.stopPropagation();
  };

  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={collapsed ? `展开子节点（已折叠 ${String(hiddenCount)} 个节点）` : '折叠子节点'}
      className={`nodrag nopan absolute cursor-pointer ${placement} ${collapsed || selected ? '' : HOVER_ONLY}`}
      onPointerDown={onPointerDown}
      onPointerCancel={onPointerCancel}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      <span className={CHIP}>
        {collapsed ? (
          hiddenCount
        ) : (
          <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3">
            <path d="M2.5 6h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        )}
      </span>
    </button>
  );
}
