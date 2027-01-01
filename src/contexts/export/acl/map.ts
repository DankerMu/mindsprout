// The export context's one door to the map context (design D1, D15).
import type { MindMap, MindNode } from '../../map/domain/types';
import {
  contentBounds,
  isValidNodeSize,
  layoutForest,
} from '../../map/application/layout/layout-forest';
import type { ImageLayout, ImageSize } from '../domain/image-geometry';
import type { ExportNode } from '../domain/read-model';

// Field by field, so neither `collapsed` nor a position reaches the read model.
function toExportNode(node: MindNode): ExportNode {
  return {
    id: node.id,
    title: node.text,
    ...(node.note === undefined ? {} : { note: node.note }),
    ...(node.color === undefined ? {} : { color: node.color }),
    children: node.children.map(toExportNode),
  };
}

// Every node, collapsed or not: the primary tree first, then the floating roots in `roots` order.
export function toReadModel(map: MindMap): ExportNode[] {
  return map.roots.map(toExportNode);
}

export {
  ESTIMATE_HEIGHT,
  ESTIMATE_MIN_WIDTH,
  ESTIMATE_PADDING,
  NODE_MAX_WIDTH,
} from '../../map/application/layout/layout-forest';

export function expandedLayout(map: MindMap, sizes: ReadonlyMap<string, ImageSize>): ImageLayout {
  const measured = new Map<string, ImageSize>();
  function expand(node: MindNode): MindNode {
    const size = sizes.get(node.id);
    if (!size || !isValidNodeSize(size)) throw new Error('Missing or invalid size for ' + node.id);
    measured.set(node.id, size);
    return { ...node, collapsed: false, children: node.children.map(expand) };
  }
  const forest = { ...map, roots: map.roots.map(expand) };
  const layout = layoutForest(forest, { direction: map.layout ?? 'LR', nodeSize: measured });
  const bounds = contentBounds(layout);
  if (!bounds) throw new Error('Cannot lay out an empty map');
  const incoming = new Map(
    layout.edges.map(({ target, sides }) => [target, sides?.source ?? 'right'] as const),
  );
  return { positions: layout.positions, incoming, sizes: measured, bounds };
}
