import { hierarchy, tree, type HierarchyNode } from 'd3-hierarchy';
import type { MindMap, MindNode, NodeId, Position } from '../../domain/types';

// Measured tree layout (design D4 and M7 D6). Pure: no mutation of the map or
// options, no clock, no randomness — the same inputs give toStrictEqual outputs.
//
// Coordinate convention (shared with 3.2, 6.1 and 8.x):
// - a position is the top-left corner of the node's box in canvas pixels (React Flow's position);
// - the primary root's top-left is exactly (0, 0) and each floating root's top-left is exactly its
//   stored position: every tree is laid out by the same routine with its root at (0, 0), then
//   translated by its anchor; columns and rows are computed per tree from that tree's visible
//   nodes only, so an edit in one tree never moves another (trees may overlap each other);
// - advance by the maximum extent at each depth plus the gap: width for LR and each side of BOTH,
//   height for TB;
// - across that axis, d3 separates node centres by half of each box's span plus the gap.
//   A parent is centred on its first and last child. The boxes themselves stay upright.
//
// Every root is laid out: positions, sizes and edges list the primary tree first, then each floating
// tree in roots order, each in pre-order; no edge joins two roots. A collapsed node is positioned,
// its descendants are not. A floating root without a finite position is a corrupt map and throws.

export interface NodeSize {
  width: number;
  height: number;
}

export interface LayoutOptions {
  direction: NonNullable<MindMap['layout']>;
  // Measured sizes from the rendered nodes (task 6.1); invalid or missing entries use the estimate.
  nodeSize?: ReadonlyMap<NodeId, NodeSize>;
  gap?: number;
}

export interface ForestLayout {
  positions: Map<NodeId, Position>;
  // The size actually used for every positioned node: same keys, same order as positions.
  sizes: Map<NodeId, NodeSize>;
  // Rightward edges omit sides and join the parent's right to the child's left.
  edges: {
    source: NodeId;
    target: NodeId;
    sides?: { source: 'bottom'; target: 'top' } | { source: 'left'; target: 'right' };
  }[];
}

// Used when options.gap is absent, not finite or negative; 0 lets boxes touch, never overlap.
export const DEFAULT_GAP = 32;

// The widest a node box may be, indicators included (design D8). The one source for every reader.
export const NODE_MAX_WIDTH = 280;

export const ESTIMATE_HEIGHT = 32;
// Each wrapped line adds the node title's rendered line height: `leading-5` (20 px) in
// src/components/canvas/MindNodeView.tsx.
const ESTIMATE_LINE_HEIGHT = 20;
export const ESTIMATE_MIN_WIDTH = 48;
export const ESTIMATE_PADDING = 24;
const ESTIMATE_LINE_WIDTH = NODE_MAX_WIDTH - ESTIMATE_PADDING;
const WIDE_CODE_POINT_WIDTH = 14;
const NARROW_CODE_POINT_WIDTH = 8;

// CJK and full-width ranges charged as wide. Anything else (astral CJK, emoji included) counts as
// narrow; measurement corrects it.
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x2e80, 0x9fff],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0xff00, 0xffef],
];

// The title renders under `white-space: normal`, which collapses a run of exactly these four
// characters into one space and drops it at the start of a line. Never \s or trim(): they also
// match U+00A0, U+3000 and U+FEFF, which keep their width.
const COLLAPSIBLE_RUN = /[ \t\n\r]+/g;
const LEADING_COLLAPSIBLE = /^[ \t\n\r]+/;

function collapseWhiteSpace(text: string): string {
  return text.replace(LEADING_COLLAPSIBLE, '').replace(COLLAPSIBLE_RUN, ' ');
}

function isWide(char: string): boolean {
  const codePoint = char.codePointAt(0) ?? 0;
  return WIDE_RANGES.some(([low, high]) => codePoint >= low && codePoint <= high);
}

function codePointWidth(char: string): number {
  return isWide(char) ? WIDE_CODE_POINT_WIDTH : NARROW_CODE_POINT_WIDTH;
}

// Unbroken runs of code points. A run ends after a space and between two wide code points, where
// CSS breaks a line; a run keeps its trailing space.
function segmentsOf(text: string): string[][] {
  const chars = Array.from(text);
  const segments: string[][] = [];
  let current: string[] = [];
  chars.forEach((char, index) => {
    current.push(char);
    const next = chars[index + 1];
    if (char === ' ' || (next !== undefined && isWide(char) && isWide(next))) {
      segments.push(current);
      current = [];
    }
  });
  if (current.length > 0) segments.push(current);
  return segments;
}

interface Lines {
  count: number;
  // Widest finished line, its hanging trailing spaces excluded.
  widest: number;
  // The current line with and without its hanging trailing spaces; visible 0 means empty.
  full: number;
  visible: number;
}

function breakLine(lines: Lines): void {
  lines.widest = Math.max(lines.widest, lines.visible);
  lines.count += 1;
  lines.full = 0;
  lines.visible = 0;
}

// A run's width with and without its trailing space, which hangs at a line break.
function widthsOf(run: readonly string[]): { full: number; visible: number } {
  const full = run.reduce((sum, char) => sum + codePointWidth(char), 0);
  return { full, visible: run.at(-1) === ' ' ? full - NARROW_CODE_POINT_WIDTH : full };
}

// Greedy fill: a run goes on the current line when it fits without its trailing space. A lone
// space has no visible width: it only hangs, so it never opens or breaks a line.
function place(lines: Lines, run: readonly string[]): void {
  const { full, visible } = widthsOf(run);
  if (visible === 0) {
    lines.full += full;
    return;
  }
  if (lines.visible > 0 && lines.full + visible > ESTIMATE_LINE_WIDTH) breakLine(lines);
  lines.visible = lines.full + visible;
  lines.full += full;
}

// First-paint estimate before a node is measured: the title wraps at NODE_MAX_WIDTH (D8). A run
// wider than a line starts a fresh line and breaks at any code point. The last line keeps its
// trailing space, so a one-line title is as wide as before wrapping existed.
export function estimateNodeSize(text: string): NodeSize {
  const lines: Lines = { count: 1, widest: 0, full: 0, visible: 0 };
  for (const segment of segmentsOf(collapseWhiteSpace(text))) {
    if (widthsOf(segment).visible <= ESTIMATE_LINE_WIDTH) {
      place(lines, segment);
      continue;
    }
    if (lines.visible > 0) breakLine(lines);
    for (const char of segment) place(lines, [char]);
  }
  const widest = Math.max(lines.widest, lines.full);
  return {
    width: Math.min(NODE_MAX_WIDTH, Math.max(ESTIMATE_MIN_WIDTH, ESTIMATE_PADDING + widest)),
    height: ESTIMATE_HEIGHT + (lines.count - 1) * ESTIMATE_LINE_HEIGHT,
  };
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

// The one acceptance test for a measured size: both sides positive and finite. Anything else (a
// 0×0 box from a hidden container, NaN, Infinity) falls back to the estimate.
export function isValidNodeSize(size: NodeSize): boolean {
  return isPositiveFinite(size.width) && isPositiveFinite(size.height);
}

function sizeOf(current: MindNode, nodeSize: LayoutOptions['nodeSize']): NodeSize {
  const measured = nodeSize?.get(current.id);
  if (measured !== undefined && isValidNodeSize(measured)) {
    return { width: measured.width, height: measured.height };
  }
  return estimateNodeSize(current.text);
}

function gapOf(gap: number | undefined): number {
  return gap !== undefined && Number.isFinite(gap) && gap >= 0 ? gap : DEFAULT_GAP;
}

// The visible tree with each node's size resolved once; collapsed nodes contribute no children.
interface SizedNode {
  id: NodeId;
  size: NodeSize;
  children: SizedNode[];
}

function sizedTree(current: MindNode, nodeSize: LayoutOptions['nodeSize']): SizedNode {
  const visible = current.collapsed === true ? [] : current.children;
  return {
    id: current.id,
    size: sizeOf(current, nodeSize),
    children: visible.map((child) => sizedTree(child, nodeSize)),
  };
}

function depthOffsets(root: HierarchyNode<SizedNode>, axis: keyof NodeSize, gap: number) {
  const extents: number[] = [];
  root.each(({ depth, data }) => {
    extents[depth] = Math.max(extents[depth] ?? 0, data.size[axis]);
  });
  let offset = 0;
  return extents.map((extent) => {
    const start = offset;
    offset = offset + extent + gap;
    return start;
  });
}

// Project one side in place on the private d3 hierarchy. Mirror box edges, not
// just their origins, so a wide left child stays entirely beyond its parent.
function projectSide(
  root: HierarchyNode<SizedNode>,
  side: 'right' | 'left' | 'bottom',
  gap: number,
) {
  const down = side === 'bottom';
  const offsets = depthOffsets(root, down ? 'height' : 'width', gap);
  const span = down ? 'width' : 'height';
  const rows = tree<SizedNode>()
    .nodeSize([1, 1])
    .separation((a, b) => (a.data.size[span] + b.data.size[span]) / 2 + gap)(root);
  const start = rows.x - rows.data.size[span] / 2;
  rows.eachBefore((current) => {
    const { size } = current.data;
    const advance = offsets[current.depth] ?? 0;
    const across = current.x - size[span] / 2 - start;
    current.x = down ? across : advance;
    current.y = down ? advance : across;
    if (side === 'left') current.x = root.data.size.width - advance - size.width;
  });
  return rows;
}

function projectTree(root: HierarchyNode<SizedNode>, options: LayoutOptions) {
  const gap = gapOf(options.gap);
  const branches = root.children;
  if (options.direction === 'TB') return projectSide(root, 'bottom', gap);
  if (options.direction !== 'BOTH' || !branches || branches.length === 1)
    return projectSide(root, 'right', gap);

  // Both passes operate on the same node objects. Restore the original child
  // array before emitting any results so preorder never becomes side order.
  root.children = branches.filter((_, index) => index % 2 === 1);
  projectSide(root, 'left', gap);
  root.children = branches.filter((_, index) => index % 2 === 0);
  const result = projectSide(root, 'right', gap);
  root.children = branches;
  return result;
}

function layoutTree(
  treeRoot: MindNode,
  anchor: Position,
  options: LayoutOptions,
  out: ForestLayout,
): void {
  const root = projectTree(hierarchy(sizedTree(treeRoot, options.nodeSize)), options);
  root.eachBefore(({ data: { id, size }, x, y, parent }) => {
    out.positions.set(id, { x: anchor.x + x, y: anchor.y + y });
    out.sizes.set(id, size);
    if (!parent) return;
    const edge = { source: parent.data.id, target: id };
    if (options.direction === 'TB')
      out.edges.push({ ...edge, sides: { source: 'bottom', target: 'top' } });
    else if (x < 0) out.edges.push({ ...edge, sides: { source: 'left', target: 'right' } });
    else out.edges.push(edge);
  });
}

const ORIGIN: Position = { x: 0, y: 0 };

// A floating root's stored position, its top-left. No TreeOp produces a floating root without a
// finite one; a hand-edited persisted record can, and it is never laid out at an invented place.
function anchorOf(floating: MindNode): Position {
  const { position } = floating;
  if (position === undefined || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    throw new Error(`layoutForest: floating root ${floating.id} has no finite position`);
  }
  return position;
}

export function layoutForest(map: MindMap, options: LayoutOptions): ForestLayout {
  const out: ForestLayout = { positions: new Map(), sizes: new Map(), edges: [] };
  for (const [index, treeRoot] of map.roots.entries()) {
    layoutTree(treeRoot, index === 0 ? ORIGIN : anchorOf(treeRoot), options, out);
  }
  return out;
}

export interface ContentBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// The union of every laid-out box (all trees), from positions plus the sizes the layout used;
// undefined when nothing is laid out. A position without a size breaks ForestLayout's contract.
export function contentBounds(layout: ForestLayout): ContentBounds | undefined {
  if (layout.positions.size === 0) return undefined;
  const bounds: ContentBounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
  for (const [id, { x, y }] of layout.positions) {
    const size = layout.sizes.get(id);
    if (size === undefined) throw new Error(`contentBounds: node ${id} has a position but no size`);
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x + size.width);
    bounds.maxY = Math.max(bounds.maxY, y + size.height);
  }
  return bounds;
}
