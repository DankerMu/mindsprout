import { describe, expect, it, vi } from 'vitest';
import { SESSION_BINDING_HEADER } from '@/shared/session-binding';
import { StorageUnauthorizedError } from '../../domain/errors';
import { mapPath, sendBound } from './http-request';

// The adapters' suites cover these helpers through each route; this pins the shared seam itself.
const noContent = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));

describe('shared map requests', () => {
  it.each(['', '.', '..'])('mapPath rejects id %j naming the method', (id) => {
    expect(() => mapPath(id, 'DELETE')).toThrow(
      `DELETE /api/maps cannot address map id ${JSON.stringify(id)}`,
    );
  });

  it('passes init through unchanged without a binding', async () => {
    const init = { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' };
    await sendBound(noContent, undefined, '/x', init);
    expect(noContent).toHaveBeenLastCalledWith('/x', init);
    expect(init.headers).toStrictEqual({ 'Content-Type': 'application/json' });
  });

  it('merges the binding header with an existing content type', async () => {
    const init = { method: 'DELETE', headers: { 'Content-Type': 'application/json' } };
    await sendBound(noContent, '', '/x', init);
    const headers = new Headers(noContent.mock.lastCall?.[1]?.headers);
    expect([...headers]).toStrictEqual([
      ['content-type', 'application/json'],
      [SESSION_BINDING_HEADER, ''],
    ]);
  });

  it('maps HTTP 401 to the ended-session error', async () => {
    const unauthorized = (): Promise<Response> =>
      Promise.resolve(new Response('x', { status: 401 }));
    const result = sendBound(unauthorized, undefined, '/x', { method: 'GET' });
    await expect(result).rejects.toBeInstanceOf(StorageUnauthorizedError);
    await expect(result).rejects.toHaveProperty('message', 'GET /x returned HTTP 401');
  });

  it('wraps a synchronous fetch throw as a plain error with its cause', async () => {
    const cause = new StorageUnauthorizedError('transport is not an HTTP 401');
    const throwing = (): Promise<Response> => {
      throw cause;
    };
    const error: unknown = await sendBound(throwing, undefined, '/x', { method: 'PUT' }).catch(
      (reason: unknown) => reason,
    );
    expect(error instanceof Error && error.constructor).toBe(Error);
    expect(error).toHaveProperty('message', 'PUT /x request failed');
    expect(error).toHaveProperty('cause', cause);
  });
});
