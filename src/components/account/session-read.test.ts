import { afterEach, expect, it, vi } from 'vitest';
import { loadSession } from './session-read';

// The one session read the session menu and the signed-in notice share (fixture #668):
// GET /api/auth/session, an ok answer gives its JSON, anything else gives no session.

afterEach(() => vi.unstubAllGlobals());

function stubFetch(answer: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>(answer);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it('returns the session the endpoint answers with', async () => {
  const fetch = stubFetch(() =>
    Promise.resolve(Response.json({ username: 'alice', isAdmin: true })),
  );
  await expect(loadSession()).resolves.toEqual({ username: 'alice', isAdmin: true });
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/auth/session');
});

it.each([401, 500])('returns no session for a %i answer', async (status) => {
  stubFetch(() => Promise.resolve(Response.json({ error: 'unauthenticated' }, { status })));
  await expect(loadSession()).resolves.toBeUndefined();
});

it('returns no session when the request fails', async () => {
  stubFetch(() => Promise.reject(new TypeError('network down')));
  await expect(loadSession()).resolves.toBeUndefined();
});

it('returns no session when an ok answer is not JSON', async () => {
  stubFetch(() => Promise.resolve(new Response('<html>', { status: 200 })));
  await expect(loadSession()).resolves.toBeUndefined();
});
