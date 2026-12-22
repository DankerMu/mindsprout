import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { type MindMap, UnsupportedSchemaVersionError } from '@/contexts/account/acl/map';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
  versionsForUser: vi.fn(),
  get: vi.fn(),
  restore: vi.fn(),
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

import { GET } from '../../../route';
import { POST } from './route';

const { requireUser, mapsForUser, versionsForUser, get, restore, errorLog, paramsAwaited } = mocks;

const restored: MindMap = {
  id: 'map-id',
  title: '计划',
  createdAt: '2026-11-14T00:00:00.000Z',
  updatedAt: '2026-12-22T10:00:00.000Z',
  roots: [{ id: 'root', text: 'R1', children: [{ id: 'leaf', text: 'Leaf', children: [] }] }],
};
const OK = [200, JSON.stringify({ schemaVersion: 1, map: restored })];
const NOT_FOUND = [404, '{"error":"not-found"}'];
const UNSUPPORTED = [415, '{"error":"unsupported-media-type"}'];
const CONFLICT = [409, '{"error":"unsupported-schema-version","found":2}'];

beforeEach(() => {
  requireUser.mockResolvedValue({ id: 'owner-id' });
  restore.mockResolvedValue(restored);
  mapsForUser.mockReturnValue({ get });
  versionsForUser.mockReturnValue({ restore });
});
afterEach(() => vi.resetAllMocks());

interface Ids {
  id: string;
  versionId: string;
}
// A Promise subclass makes awaiting observable even when the session is refused.
class ObservedParams extends Promise<Ids> {
  override then<TResult1 = Ids, TResult2 = never>(
    onfulfilled?: ((value: Ids) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    paramsAwaited();
    return super.then(onfulfilled, onrejected);
  }
}

function params(id = 'map-id', versionId = '41') {
  return { params: ObservedParams.resolve({ id, versionId }) };
}

// Without a body no Content-Type is implied, so a null content type sends the header absent.
function restoreRequest(headers = {}, type: string | null = 'application/json', body = '{}') {
  return new Request('http://localhost/api/maps/map-id/versions/41/restore', {
    method: 'POST',
    headers: {
      cookie: 'session=x',
      ...(type === null ? {} : { 'content-type': type }),
      ...headers,
    },
    body: type === null ? null : body,
  });
}

async function answer(response: Response | Promise<Response>): Promise<[number, string]> {
  const settled = await response;
  return [settled.status, await settled.text()];
}
// What GET /api/maps/{id} answers for whatever its mocked read resolves or rejects.
const getAnswer = () => answer(GET(new Request('http://localhost/api/maps/map-id'), params()));

describe('POST /api/maps/{id}/versions/{versionId}/restore', () => {
  it.each(['{}', '{ "roots": [] }', 'not json'])(
    'restores once after the session, never reading the body %j',
    async (body) => {
      paramsAwaited.mockImplementation(() => {
        expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
        expect(versionsForUser).not.toHaveBeenCalled();
      });
      const input = restoreRequest({}, 'application/json', body);
      const response = await POST(input, params('map-id', '9007199254740993'));
      expect(paramsAwaited).toHaveBeenCalledOnce();
      expect(versionsForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
      expect(restore).toHaveBeenCalledExactlyOnceWith('map-id', '9007199254740993');
      expect(await answer(response)).toStrictEqual(OK);
      expect(input.bodyUsed).toBe(false);
      expect(input.body?.locked).toBe(false);
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(mapsForUser).not.toHaveBeenCalled();
      expect(errorLog).not.toHaveBeenCalled();
    },
  );

  it('answers the body GET /api/maps/{id} answers for the restored map', async () => {
    const restoreAnswer = await answer(POST(restoreRequest(), params()));
    get.mockResolvedValue(restored);
    expect(await getAnswer()).toStrictEqual(restoreAnswer);
  });

  it.each([
    ['signed out', { cookie: '' }],
    ['a forged session', { cookie: 'mindsprout_session=forged' }],
    ['a stale binding', { 'x-mindsprout-session-binding': 'b3RoZXItdXNlcm5hbWU' }],
    ['an empty binding', { 'x-mindsprout-session-binding': '' }],
  ])('answers the 401 for %s before the content type and the store', async (_label, headers) => {
    const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
    requireUser.mockResolvedValue(denied);
    restore.mockResolvedValue(undefined);
    for (const type of ['application/json', 'text/plain']) {
      const input = restoreRequest(headers, type);
      expect(await POST(input, params('foreign', 'abc'))).toBe(denied);
      expect(requireUser).toHaveBeenLastCalledWith(input);
    }
    expect(paramsAwaited).not.toHaveBeenCalled();
    expect(versionsForUser).not.toHaveBeenCalled();
  });

  it.each([null, 'text/plain', 'application/jsonx', 'application/merge-patch+json'])(
    'answers 415 for the content type %j before the store',
    async (type) => {
      restore.mockResolvedValue(undefined);
      const input = restoreRequest({}, type);
      expect(await answer(POST(input, params('foreign', 'abc')))).toStrictEqual(UNSUPPORTED);
      expect(paramsAwaited).not.toHaveBeenCalled();
      expect(versionsForUser).not.toHaveBeenCalled();
      expect(input.bodyUsed).toBe(false);
    },
  );

  it.each([
    ['a map not owned', 'foreign', '41'],
    ['an unknown version', 'map-id', '999'],
    ['a non-decimal version id', 'map-id', 'abc'],
    ['an out-of-range version id', 'map-id', '99999999999999999999999999'],
    ['a version of another map', 'map-id', '77'],
  ])('answers 404 not-found for %s, passing the ids verbatim', async (_label, id, versionId) => {
    restore.mockResolvedValue(undefined);
    expect(await answer(POST(restoreRequest(), params(id, versionId)))).toStrictEqual(NOT_FOUND);
    expect(versionsForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
    expect(restore).toHaveBeenCalledExactlyOnceWith(id, versionId);
    expect(mapsForUser).not.toHaveBeenCalled();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each(['41', 'abc', '999'])(
    'answers the 409 GET gives for a schema-version-2 map whatever the version id (%s)',
    async (versionId) => {
      const conflict = new UnsupportedSchemaVersionError(2, 1);
      restore.mockRejectedValue(conflict);
      expect(await answer(POST(restoreRequest(), params('map-id', versionId)))).toStrictEqual(
        CONFLICT,
      );
      expect(restore).toHaveBeenCalledExactlyOnceWith('map-id', versionId);
      get.mockRejectedValue(conflict);
      expect(await getAnswer()).toStrictEqual(CONFLICT);
      expect(errorLog).not.toHaveBeenCalled();
    },
  );

  it.each(['session', 'params', 'composition', 'restore'])(
    'returns a safe internal failure for %s errors',
    async (source) => {
      const failure = new Error('private-version-roots-sentinel cookie-secret database-secret');
      const throwFailure = () => {
        throw failure;
      };
      if (source === 'session') requireUser.mockRejectedValue(failure);
      if (source === 'params') paramsAwaited.mockImplementation(throwFailure);
      if (source === 'composition') versionsForUser.mockImplementation(throwFailure);
      if (source === 'restore') restore.mockRejectedValue(failure);
      const response = await POST(restoreRequest(), params());
      expect(await answer(response)).toStrictEqual([500, '{"error":"internal"}']);
      expect(errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'map.versions.restore.failed',
        errorName: 'Error',
      });
      expect(response.headers.get('set-cookie')).toBeNull();
    },
  );
});
