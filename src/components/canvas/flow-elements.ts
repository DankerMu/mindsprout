import { Position as Side, type Edge, type Node } from '@xyflow/react';
import {
  isValidNodeSize,
  type ForestLayout,
  type NodeSize,
} from '../../contexts/map/application/layout/layout-forest';
import type { ColorToken, MindMap, MindNode, NodeId } from '../../contexts/map/domain/types';

// The React Flow view of a laid-out map (design D5, "Fixture — issue #15"). React Flow only
// renders these; it is never the source of truth.

// Extends Record<string, unknown> because React Flow constrains node data to it.
interface MindNodeData extends Record<string, unknown> {
  text: string;
  color: ColorToken | null;
  hasNote: boolean;
  // Every descendant in the map when the node is collapsed, else 0.
  hiddenCount: number;
  // Whether the node has children in the map, collapsed or not: it then carries a collapse control.
  hasChildren: boolean;
  // The primary root (roots[0]) or a floating root; derived from the map, never stored.
  isRoot: boolean;
  bilateralRoot?: true;
}

export type MindFlowNode = Node<MindNodeData, 'mindNode'>;

function countDescendants(current: MindNode): number {
  return current.children.reduce((sum, child) => sum + 1 + countDescendants(child), 0);
}

function dataOf(current: MindNode, isRoot: boolean): MindNodeData {
  return {
    text: current.text,
    color: current.color ?? null,
    hasNote: current.note !== undefined && current.note !== '',
    // Counted from the map: the layout drops a collapsed node's descendants.
    hiddenCount: current.collapsed === true ? countDescendants(current) : 0,
    hasChildren: current.children.length > 0,
    isRoot,
  };
}

function* preorder(nodes: readonly MindNode[]): Generator<MindNode> {
  for (const current of nodes) {
    yield current;
    yield* preorder(current.children);
  }
}

function flowNodeOf(
  current: MindNode,
  position: MindFlowNode['position'],
  size: NodeSize | undefined,
  isRoot: boolean,
): MindFlowNode {
  const flowNode: MindFlowNode = {
    id: current.id,
    type: 'mindNode',
    position,
    data: dataOf(current, isRoot),
  };
  // React Flow copies `measured` from each new node object and drops a node's handle bounds when
  // it is absent, so a rebuilt node without it is hidden and re-measured: a blink on every layout
  // change. The canvas's own valid measurement keeps it visible; an invalid one (laid out at its
  // estimate) must not mark the node measured.
  if (size !== undefined && isValidNodeSize(size)) {
    flowNode.measured = { width: size.width, height: size.height };
  }
  return flowNode;
}

// React Flow adopts measured nodes before the DOM observer sees the new left
// handle. Supply its bounds in the same update as the first edge that uses it.
function bilateralRoot(node: MindFlowNode) {
  node.sourcePosition = Side.Right;
  node.data.bilateralRoot = true;
  const { width, height } = node.measured ?? {};
  if (width === undefined || height === undefined) return;
  const centre = { y: height / 2, width: 0, height: 0 };
  node.handles = [
    { ...centre, type: 'target', position: Side.Left, x: 0 },
    { ...centre, type: 'source', position: Side.Right, x: width },
    { ...centre, type: 'source', id: Side.Left, position: Side.Left, x: 0 },
  ];
}

// One node per laid-out id, in layout order (layoutForest lists positions in the map's pre-order,
// hidden nodes skipped). Never a width, height or style, and never layout.sizes: estimates written
// back would be measured back and the layout would never converge. `measured` comes only from the
// canvas's measurement state. Pure; throws on nothing, because layoutForest already validated the
// map.
export function toFlowElements(
  map: MindMap,
  layout: ForestLayout,
  measured: ReadonlyMap<NodeId, NodeSize>,
): { nodes: MindFlowNode[]; edges: Edge[] } {
  const nodes: MindFlowNode[] = [];
  const roots = new Set(map.roots.map((root) => root.id));
  // The incoming edge identifies the outward side even on a collapsed branch.
  // Floating anchors can place a left branch anywhere in canvas coordinates.
  const left = new Set<NodeId>();
  const edges = layout.edges.map(({ source, target, sides }) => {
    const edge: Edge = { id: target, source, target };
    if (sides?.source === 'left') {
      left.add(target);
      if (roots.has(source)) edge.sourceHandle = Side.Left;
    }
    return edge;
  });
  for (const current of preorder(map.roots)) {
    const position = layout.positions.get(current.id);
    if (position !== undefined) {
      const node = flowNodeOf(current, position, measured.get(current.id), roots.has(current.id));
      // React Flow remeasures handles when sourcePosition or targetPosition changes,
      // including a side reassignment with unchanged box dimensions.
      if (map.layout === 'TB') {
        node.sourcePosition = Side.Bottom;
        node.targetPosition = Side.Top;
      } else if (left.has(current.id)) {
        node.sourcePosition = Side.Left;
        node.targetPosition = Side.Right;
      } else if (node.data.isRoot && map.layout === 'BOTH') {
        bilateralRoot(node);
      }
      nodes.push(node);
    }
  }
  return { nodes, edges };
}
