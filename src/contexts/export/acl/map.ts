// The export context's one door to the map context (design D1, D15). The expanded layout and
// the node geometry constants join this file in task 3.2.
import type { MindMap, MindNode } from '../../map/domain/types';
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
