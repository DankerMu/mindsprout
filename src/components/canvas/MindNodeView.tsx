import { Handle, Position, type NodeProps } from '@xyflow/react';
import { createContext, memo, useCallback, useContext, useState, type AnimationEvent } from 'react';
import { NODE_MAX_WIDTH } from '../../contexts/map/application/layout/layout-forest';
import type { ColorToken, NodeId } from '../../contexts/map/domain/types';
import { CollapseControl } from './CollapseControl';
import type { MindFlowNode } from './flow-elements';
import { InlineTitleInput, TitleEditingContext } from './InlineTitleInput';

// The custom React Flow node: the box (title button, display-only note indicator) and, beside it,
// the collapse control of a node with children.

// The canvas's shared size observer; each rendered node registers its box through this context.
export interface NodeMeasurer {
  observe(id: NodeId, element: HTMLElement): void;
  unobserve(element: HTMLElement): void;
}

// null outside MindMapCanvas: the node then renders without being measured.
export const NodeMeasurerContext = createContext<NodeMeasurer | null>(null);

// The background and text classes of each node colour; the old context menu's swatches read the
// same strings. Whole literals, so Tailwind finds every class in the source.
export const NODE_COLOR_CLASSES: Record<ColorToken, string> = {
  red: 'bg-node-red text-node-red-foreground',
  orange: 'bg-node-orange text-node-orange-foreground',
  yellow: 'bg-node-yellow text-node-yellow-foreground',
  green: 'bg-node-green text-node-green-foreground',
  blue: 'bg-node-blue text-node-blue-foreground',
  purple: 'bg-node-purple text-node-purple-foreground',
};

// Sized like estimateNodeSize (layout-forest.ts): 12 px horizontal padding, 32 px for one line and
// 20 px (`leading-5`) per extra line, at most NODE_MAX_WIDTH wide. The outline is an inset ring, so
// it adds no width; the note indicator sits inside the box so it is measured with it. The collapse
// control is absolutely positioned outside the box and adds nothing to the measured size.
const NODE_BOX =
  'box-border flex w-max min-h-8 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm leading-5';
const INDICATOR = 'flex-none text-xs text-muted-foreground';
// React Flow attaches to the outer edge of a handle. A zero-size, positioned
// handle keeps that endpoint on the box itself, including when zoomed.
const HANDLE = 'opacity-0! pointer-events-none! size-0! min-h-0! min-w-0! border-0!';

interface NodeLook {
  color: ColorToken | null;
  selected: boolean;
  isRoot: boolean;
  entering: boolean;
}

// "mind-node" and "mind-node--color-<token>" are literal contract classes (read by 9.2 and the e2e
// walk). Exactly one background and one outline class, so no two utilities compete. A selected
// node without a colour gets an opaque background: floating trees may overlap it.
function classNameOf({ color, selected, isRoot, entering }: NodeLook): string {
  const names = ['mind-node', NODE_BOX];
  if (color !== null) names.push(`mind-node--color-${color}`, NODE_COLOR_CLASSES[color]);
  else names.push(selected ? 'bg-muted text-foreground' : 'bg-background text-foreground');
  names.push(selected ? 'inset-ring-2 inset-ring-ring' : 'inset-ring inset-ring-border');
  if (isRoot) names.push('font-semibold');
  // A newly rendered node fades in (design D10); reduced motion never gets the animation.
  if (entering) names.push('motion-safe:animate-node-enter');
  return names.join(' ');
}

// Chromium retargets a touch to a nearby element it considers tappable (touch adjustment). Measured
// on a selected node: a touch inside the box near its right edge went to the collapse control beside
// it, whose `nodrag` then refused the drag; with this no-op listener on the box it stays on the box.
const RESPOND_TO_TAPS = () => undefined;

// A React 19 callback ref with cleanup: registers the box on attach, unregisters on detach.
function useMeasuredBox(id: NodeId) {
  const measurer = useContext(NodeMeasurerContext);
  return useCallback(
    (element: HTMLDivElement) => {
      element.addEventListener('click', RESPOND_TO_TAPS);
      measurer?.observe(id, element);
      return () => {
        element.removeEventListener('click', RESPOND_TO_TAPS);
        measurer?.unobserve(element);
      };
    },
    [id, measurer],
  );
}

function MindNodeBody({
  id,
  data,
  selected,
  width,
  height,
  sourcePosition = Position.Right,
  targetPosition = Position.Left,
}: NodeProps<MindFlowNode>) {
  const measuredBox = useMeasuredBox(id);
  const titleEditing = useContext(TitleEditingContext);
  // Kept from mount until the fade ends: React reinserts wrappers when a move reorders them, and a
  // reinserted element would replay the animation. The instance survives the DOM move.
  const [entering, setEntering] = useState(true);
  const entered = (event: AnimationEvent) => {
    if (event.target === event.currentTarget) setEntering(false);
  };
  return (
    <>
      <Handle type="target" position={targetPosition} isConnectable={false} className={HANDLE} />
      <div
        ref={measuredBox}
        className={classNameOf({ color: data.color, selected, isRoot: data.isRoot, entering })}
        style={{ maxWidth: NODE_MAX_WIDTH }}
        onAnimationEnd={entered}
        role="button"
        aria-pressed={selected}
        aria-label={data.text}
      >
        {titleEditing?.editing?.id === id ? (
          <InlineTitleInput
            text={data.text}
            controls={titleEditing}
            measured={Boolean(width && height)}
          />
        ) : (
          <span className="min-w-0 whitespace-normal wrap-anywhere">{data.text}</span>
        )}
        {data.hasNote && (
          <span role="img" aria-label="有备注" className={INDICATOR}>
            ✎
          </span>
        )}
      </div>
      {data.hasChildren && (
        <CollapseControl
          id={id}
          hiddenCount={data.hiddenCount}
          selected={selected}
          side={sourcePosition}
        />
      )}
      <Handle type="source" position={sourcePosition} isConnectable={false} className={HANDLE} />
      {data.bilateralRoot && (
        <Handle
          type="source"
          id={Position.Left}
          position={Position.Left}
          isConnectable={false}
          className={HANDLE}
        />
      )}
    </>
  );
}

export const MindNodeView = memo(MindNodeBody);
