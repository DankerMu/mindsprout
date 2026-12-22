import { z } from 'zod';
import type { MapRepository, MapSummary } from '../../domain/map-repository';
import type { MapVersions } from '../../domain/map-versions';
import type { MindMap } from '../../domain/types';
import { HttpMapVersions } from './http-map-versions';
import { mapPath, readJson, readMap, requireSuccess, sendBound } from './http-request';

const summariesSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    updatedAt: z.string(),
  }),
);

export class HttpMapRepository implements MapRepository {
  #tail: Promise<void> | undefined;
  /** The session's versions adapter: its requests wait in this repository's queue, bound alike. */
  readonly versions: MapVersions = new HttpMapVersions((path, init) => this.request(path, init));

  constructor(
    private readonly fetchMap: typeof fetch = globalThis.fetch.bind(globalThis),
    private readonly binding?: string,
  ) {}

  async list(): Promise<MapSummary[]> {
    const operation = 'GET /api/maps';
    const response = await this.request('/api/maps', { method: 'GET' });
    requireSuccess(response, operation);
    const result = summariesSchema.safeParse(await readJson(response, operation));
    if (!result.success) {
      throw new Error(`${operation} returned invalid summaries (HTTP ${String(response.status)})`);
    }
    return result.data;
  }

  async get(id: MindMap['id']): Promise<MindMap | undefined> {
    const path = mapPath(id, 'GET');
    return readMap(await this.request(path, { method: 'GET' }), `GET ${path} (map "${id}")`);
  }

  async put(map: MindMap): Promise<void> {
    const path = mapPath(map.id, 'PUT');
    const body = JSON.stringify({ schemaVersion: 1, map });
    const response = await this.request(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: new TextEncoder().encode(body).byteLength <= 60_000,
    });
    requireSuccess(response, `PUT ${path}`);
  }

  async delete(id: MindMap['id']): Promise<void> {
    const path = mapPath(id, 'DELETE');
    const response = await this.request(path, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    requireSuccess(response, `DELETE ${path}`);
  }

  private request(path: string, init: RequestInit): Promise<Response> {
    const send = (): Promise<Response> => sendBound(this.fetchMap, this.binding, path, init);
    const response = this.#tail === undefined ? send() : this.#tail.then(send);
    const release = (): void => {
      if (this.#tail === tail) this.#tail = undefined;
    };
    const tail = response.then(release, release);
    this.#tail = tail;
    return response;
  }
}
