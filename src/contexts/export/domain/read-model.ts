// The export context's own read model (design D1). Type-only: the serialisers read it, and
// acl/map.ts is the one place a MindMap becomes it.

// The six colour tokens, declared here so the domain imports nothing of the map context.
export type ExportColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple';

// One node of a root's tree. `id` is the map's node id, the key a size or a position refers to.
// It carries neither `collapsed` nor a position: an export holds every node, expanded.
export interface ExportNode {
  id: string;
  title: string;
  note?: string;
  color?: ExportColor;
  children: ExportNode[];
}
