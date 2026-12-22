import { describe, expectTypeOf, it } from 'vitest';
import type { MapVersions, MapVersionSummary } from './map-versions';
import type { MindMap } from './types';

// map-versions.ts is type-only; these assertions are checked by `pnpm typecheck` (tsc), not at runtime.
describe('map versions port', () => {
  it('MapVersionSummary is exactly a decimal-string id, an ISO createdAt and a node count', () => {
    expectTypeOf<MapVersionSummary>().toEqualTypeOf<{
      id: string;
      createdAt: string;
      nodeCount: number;
    }>();
  });

  it('MapVersions exposes list keyed by the MindMap id', () => {
    expectTypeOf<keyof MapVersions>().toEqualTypeOf<'list'>();
    expectTypeOf<MapVersions['list']>().toEqualTypeOf<
      (mapId: MindMap['id']) => Promise<MapVersionSummary[]>
    >();
  });
});
