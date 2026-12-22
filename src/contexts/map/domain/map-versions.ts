import type { MindMap } from './types';

// Version port of the map context (design D7, D8). Type-only: adapters live outside domain/.

/**
 * One stored Map version as listed, without its `roots`. `id` is a decimal string: the store's
 * ids are 64-bit integers, which a JavaScript number cannot hold exactly. `createdAt` is an
 * ISO-8601 timestamp.
 */
export interface MapVersionSummary {
  id: string;
  createdAt: string;
  nodeCount: number;
}

/**
 * Reads the Map versions of one MindMap of the signed-in user. `list` returns at most 20 versions,
 * the newest first, where the newest is the one with the highest id: a version's creation time
 * decides no order. A map with no version lists `[]`.
 *
 * Error contract: any failure rejects with the underlying error; `list` never resolves `[]`
 * because of a failure.
 */
export interface MapVersions {
  list(mapId: MindMap['id']): Promise<MapVersionSummary[]>;
}
