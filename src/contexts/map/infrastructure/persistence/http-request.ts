import { SESSION_BINDING_HEADER } from '@/shared/session-binding';
import { StorageUnauthorizedError } from '../../domain/errors';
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
