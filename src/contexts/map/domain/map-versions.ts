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
 * Reads and restores the Map versions of one MindMap of the signed-in user. `list` returns at most
 * 20 versions, the newest first, where the newest is the one with the highest id: a version's
 * creation time decides no order. A map with no version lists `[]`. For a map the user does not
 * have, an adapter that cannot tell it from a map with no version lists `[]` (the server store,
 * under RLS); an adapter that can rejects (the browser adapter, answered 404).
 *
 * `restore` puts the `roots` of version `versionId` back into map `mapId` (design D8) and resolves
 * the map as a read of it returns it afterwards: the version's `roots`, a fresh server-set
 * `updatedAt`, everything else unchanged. Before replacing them it stores the map's current `roots`
 * as a version, whatever the age of the newest version and even when they equal the restored ones,
 * then keeps the newest 20. It resolves `undefined` and changes nothing when the user has no map
 * `mapId`, or when `versionId` is not a decimal string, is beyond the range of version ids or names
 * no version of that map. A map whose stored schema version is not 1 rejects with
 * `UnsupportedSchemaVersionError` and changes nothing, whatever `versionId` is.
 *
 * Error contract: any failure rejects with the underlying error and changes nothing; `list` never
 * resolves `[]` and `restore` never resolves `undefined` because of a failure.
 */
export interface MapVersions {
  list(mapId: MindMap['id']): Promise<MapVersionSummary[]>;
  restore(mapId: MindMap['id'], versionId: MapVersionSummary['id']): Promise<MindMap | undefined>;
}
