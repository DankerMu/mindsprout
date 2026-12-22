import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { UnsupportedSchemaVersionError } from '@/contexts/account/acl/map';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
  versionsForUser: vi.fn(),
  get: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
  list: vi.fn(),
  errorLog: vi.fn(),
  paramsAwaited: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser: mocks.requireUser,
  mapsForUser: mocks.mapsForUser,
  versionsForUser: mocks.versionsForUser,
}));
vi.mock('@/shared/logger', () => ({ logger: { error: mocks.errorLog } }));

import { GET } from './route';

const { requireUser, mapsForUser, versionsForUser, get, put, remove, list, errorLog } = mocks;

const ROOTS_SENTINEL = 'private-version-roots-sentinel';
const newer = { id: '9007199254740993', createdAt: '2026-12-20T10:20:00.000Z', nodeCount: 5 };
const older = { id: '41', createdAt: '2026-12-20T10:00:00.000Z', nodeCount: 3 };

beforeEach(() => {
  requireUser.mockResolvedValue({ id: 'owner-id' });
  get.mockResolvedValue({ id: 'map-id' });
  list.mockResolvedValue([newer, older]);
  mapsForUser.mockReturnValue({ get, put, delete: remove });
  versionsForUser.mockReturnValue({ list });
});
afterEach(() => vi.resetAllMocks());

// A Promise subclass makes awaiting observable even when the session is refused.
class ObservedParams extends Promise<{ id: string }> {
  override then<TResult1 = { id: string }, TResult2 = never>(
    onfulfilled?: ((value: { id: string }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    mocks.paramsAwaited();
    return super.then(onfulfilled, onrejected);
  }
}

function params(id = 'map-id') {
  return { params: ObservedParams.resolve({ id }) };
}

function versionsRequest(headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/maps/map-id/versions', {
    headers: { cookie: 'mindsprout_session=valid', ...headers },
  });
}

function expectNothingWritten(): void {
  expect(put).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
}

describe('GET /api/maps/{id}/versions', () => {
  it('authenticates before params and checks the map before listing its versions', async () => {
    mocks.paramsAwaited.mockImplementation(() => {
      expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
      expect(mapsForUser).not.toHaveBeenCalled();
    });
    const input = versionsRequest();
    const response = await GET(input, params());
    expect(mocks.paramsAwaited).toHaveBeenCalledOnce();
    expect(mapsForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
    expect(get).toHaveBeenCalledExactlyOnceWith('map-id');
    expect(versionsForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
    expect(list).toHaveBeenCalledExactlyOnceWith('map-id');
    expect(get.mock.invocationCallOrder[0]).toBeLessThan(list.mock.invocationCallOrder[0] ?? 0);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ versions: [newer, older] });
    expect(response.headers.get('set-cookie')).toBeNull();
    expectNothingWritten();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('returns only id, createdAt and nodeCount of each version, never its roots', async () => {
    list.mockResolvedValue([
      { ...newer, roots: [{ id: 'r', text: ROOTS_SENTINEL, children: [] }], ownerId: 'owner-id' },
      { ...older, mapId: 'map-id' },
    ]);
    const response = await GET(versionsRequest(), params());
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(text).toBe(JSON.stringify({ versions: [newer, older] }));
    for (const leak of [ROOTS_SENTINEL, 'roots', 'ownerId', 'owner-id', 'mapId']) {
      expect(text).not.toContain(leak);
    }
  });

  it('answers an empty versions list for a map without versions', async () => {
    list.mockResolvedValue([]);
    const response = await GET(versionsRequest(), params());
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe('{"versions":[]}');
  });

  it('keeps the store order of 20 versions, newest first', async () => {
    const twenty = Array.from({ length: 20 }, (_, index) => ({
      id: String(120 - index),
      createdAt: new Date(Date.UTC(2026, 11, 20, 12, 0) - index * 600_000).toISOString(),
      nodeCount: index + 1,
    }));
    list.mockResolvedValue(twenty);
    const response = await GET(versionsRequest(), params());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ versions: twenty });
  });

  it('lists the versions of a newer-schema map, which is still the user’s map', async () => {
    get.mockRejectedValue(new UnsupportedSchemaVersionError(2, 1));
    const response = await GET(versionsRequest(), params('future'));
    expect(response.status).toBe(200);
    expect(list).toHaveBeenCalledExactlyOnceWith('future');
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each(['absent', 'foreign', ''])(
    'answers 404 not-found for %j without reading a version or writing anything',
    async (id) => {
      get.mockResolvedValue(undefined);
      const response = await GET(versionsRequest(), params(id));
      expect(mapsForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
      expect(get).toHaveBeenCalledExactlyOnceWith(id);
      expect(response.status).toBe(404);
      await expect(response.text()).resolves.toBe('{"error":"not-found"}');
      expect(versionsForUser).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
      expectNothingWritten();
      expect(errorLog).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['signed out', { cookie: '' }],
    ['a forged session', { cookie: 'mindsprout_session=forged' }],
    ['a binding mismatch', { 'x-mindsprout-session-binding': 'b3RoZXItdXNlcm5hbWU' }],
    ['an empty binding', { 'x-mindsprout-session-binding': '' }],
  ])('passes through the 401 for %s before params, map or versions', async (_label, headers) => {
    const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
    requireUser.mockResolvedValue(denied);
    get.mockResolvedValue(undefined);
    const input = versionsRequest(headers);
    const response = await GET(input, params('foreign'));
    expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
    expect(response).toBe(denied);
    await expect(response.json()).resolves.toStrictEqual({ error: 'unauthenticated' });
    expect(mocks.paramsAwaited).not.toHaveBeenCalled();
    expect(mapsForUser).not.toHaveBeenCalled();
    expect(versionsForUser).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each(['session', 'params', 'composition', 'get', 'versions', 'list'])(
    'returns a safe internal failure for %s errors',
    async (source) => {
      const failure = new Error(`${ROOTS_SENTINEL} cookie-secret database-secret`);
      const throwFailure = () => {
        throw failure;
      };
      if (source === 'session') requireUser.mockRejectedValue(failure);
      if (source === 'params') mocks.paramsAwaited.mockImplementation(throwFailure);
      if (source === 'composition') mapsForUser.mockImplementation(throwFailure);
      if (source === 'get') get.mockRejectedValue(failure);
      if (source === 'versions') versionsForUser.mockImplementation(throwFailure);
      if (source === 'list') list.mockRejectedValue(failure);
      const response = await GET(versionsRequest(), params());
      expect(response.status).toBe(500);
      await expect(response.text()).resolves.toBe('{"error":"internal"}');
      expect(errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'map.versions.get.failed',
        errorName: 'Error',
      });
      expect(response.headers.get('set-cookie')).toBeNull();
      expectNothingWritten();
    },
  );
});
