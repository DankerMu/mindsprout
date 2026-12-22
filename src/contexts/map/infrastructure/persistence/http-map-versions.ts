import { z } from 'zod';
import type { MapVersions, MapVersionSummary } from '../../domain/map-versions';
import type { MindMap } from '../../domain/types';
import { mapPath, readJson, readMap, requireSuccess } from './http-request';

const versionListSchema = z.object({
  versions: z.array(
    z.strictObject({ id: z.string(), createdAt: z.string(), nodeCount: z.number().int() }),
  ),
});

// Browser adapter of the MapVersions port over /api/maps/{id}/versions. Only HttpMapRepository
// builds it, handing it its own `request`: every version request waits in that session queue and
// carries that Session binding (design D8).
export class HttpMapVersions implements MapVersions {
  constructor(private readonly request: (path: string, init: RequestInit) => Promise<Response>) {}

  async list(mapId: MindMap['id']): Promise<MapVersionSummary[]> {
    const path = `${mapPath(mapId, 'GET')}/versions`;
    const operation = `GET ${path}`;
    const response = await this.request(path, { method: 'GET' });
    requireSuccess(response, operation);
    const result = versionListSchema.safeParse(await readJson(response, operation));
    if (!result.success) {
      throw new Error(`${operation} returned invalid versions (HTTP ${String(response.status)})`);
    }
    return result.data.versions;
  }

  async restore(
    mapId: MindMap['id'],
    versionId: MapVersionSummary['id'],
  ): Promise<MindMap | undefined> {
    const mapUrl = mapPath(mapId, 'POST');
    // An empty or dot segment would address another route; such an id names no version.
    if (versionId === '' || versionId === '.' || versionId === '..') return undefined;
    const path = `${mapUrl}/versions/${encodeURIComponent(versionId)}/restore`;
    const response = await this.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    return readMap(response, `POST ${path}`);
  }
}
