import { z } from 'zod';
import { SESSION_BINDING_HEADER } from '@/shared/session-binding';
import { StorageUnauthorizedError, UnsupportedSchemaVersionError } from '../../domain/errors';
import { parseMindMap } from '../../domain/parse-mind-map';
import type { MindMap } from '../../domain/types';

// Request pieces shared by the browser adapters over /api/maps.

export function mapPath(id: MindMap['id'], method: string): string {
  if (id === '' || id === '.' || id === '..') {
    throw new Error(`${method} /api/maps cannot address map id ${JSON.stringify(id)}`);
  }
  return `/api/maps/${encodeURIComponent(id)}`;
}

export function requireSuccess(response: Response, operation: string): void {
  if (!response.ok) throw new Error(`${operation} returned HTTP ${String(response.status)}`);
}

export async function readJson(response: Response, operation: string): Promise<unknown> {
  try {
    return await response.json();
  } catch (cause) {
    throw new Error(`${operation} returned invalid JSON (HTTP ${String(response.status)})`, {
      cause,
    });
  }
}

const envelopeSchema = z.object({ schemaVersion: z.literal(1), map: z.unknown() });
const unsupportedSchema = z.object({
  error: z.literal('unsupported-schema-version'),
  found: z.number(),
});

/**
 * Reads an answer shaped as `GET /api/maps/{id}` answers: 404 resolves `undefined`, a 409
 * `unsupported-schema-version` rejects with `UnsupportedSchemaVersionError`, and any other failure
 * or an unreadable map rejects as a plain Error naming `operation`.
 */
export async function readMap(response: Response, operation: string): Promise<MindMap | undefined> {
  if (response.status === 404) return undefined;
  if (response.status === 409) {
    const unsupported = unsupportedSchema.safeParse(await readJson(response, operation));
    if (unsupported.success) throw new UnsupportedSchemaVersionError(unsupported.data.found, 1);
  }
  requireSuccess(response, operation);
  try {
    const envelope = envelopeSchema.parse(await readJson(response, operation));
    return parseMindMap(envelope.map);
  } catch (cause) {
    throw new Error(`${operation} returned an unreadable map (HTTP ${String(response.status)})`, {
      cause,
    });
  }
}

/**
 * Sends one request carrying the Session binding header when a binding is given; without one,
 * `init` passes through untouched. The request starts in the caller's tick. A fetch failure
 * rejects as a plain Error; HTTP 401 rejects as `StorageUnauthorizedError`.
 */
export async function sendBound(
  send: typeof fetch,
  binding: string | undefined,
  path: string,
  init: RequestInit,
): Promise<Response> {
  if (binding !== undefined) {
    const headers = new Headers(init.headers);
    headers.set(SESSION_BINDING_HEADER, binding);
    init.headers = headers;
  }
  const operation = `${String(init.method)} ${path}`;
  let response: Response;
  try {
    response = await send(path, init);
  } catch (cause) {
    throw new Error(`${operation} request failed`, { cause });
  }
  if (response.status === 401) {
    throw new StorageUnauthorizedError(`${operation} returned HTTP 401`);
  }
  return response;
}
