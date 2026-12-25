import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { type ChatEntry, UnsupportedSchemaVersionError } from '@/contexts/account/acl/map';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
  chatHistoryForUser: vi.fn(),
  get: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
  list: vi.fn(),
  clear: vi.fn(),
  modelView: vi.fn(),
  append: vi.fn(),
  errorLog: vi.fn(),
  paramsAwaited: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser: mocks.requireUser,
  mapsForUser: mocks.mapsForUser,
  chatHistoryForUser: mocks.chatHistoryForUser,
}));
vi.mock('@/shared/logger', () => ({ logger: { error: mocks.errorLog } }));

import { DELETE, GET } from './route';

const { requireUser, mapsForUser, chatHistoryForUser, get, list, clear, errorLog } = mocks;

const SUMMARY_SENTINEL = 'private-summary-text-sentinel';
const entries: ChatEntry[] = [
  {
    id: '1',
    kind: 'turn',
    userText: 'Add a branch about roots',
    assistantText: 'Added one branch.',
    changes: { added: 1, updated: 0, deleted: 0, moved: 0 },
    status: 'completed',
    createdAt: '2026-12-10T10:00:00.000Z',
  },
  { id: '2', kind: 'summary', createdAt: '2026-12-10T10:05:00.000Z' },
];

beforeEach(() => {
  requireUser.mockResolvedValue({ id: 'owner-id' });
  get.mockResolvedValue({ id: 'map-id' });
  list.mockResolvedValue({ entries, hasMore: true });
  mocks.modelView.mockResolvedValue({
    summary: SUMMARY_SENTINEL,
    turns: [],
    calibration: { inputTokens: 987654, estimatedTokens: 123456 },
  });
  mapsForUser.mockReturnValue({ get, put: mocks.put, delete: mocks.remove });
  chatHistoryForUser.mockReturnValue({
    list,
    clear,
    modelView: mocks.modelView,
    append: mocks.append,
  });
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

function chatRequest(
  method: 'GET' | 'DELETE',
  headers: Record<string, string> = {},
  query = '',
): Request {
  const write = method === 'DELETE';
  return new Request('http://localhost/api/maps/map-id/chat' + query, {
    method,
    headers: {
      cookie: 'mindsprout_session=valid',
      ...(write ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    ...(write ? { body: 'not JSON' } : {}),
  });
}

function expectNoMapWrite(): void {
  expect(mocks.put).not.toHaveBeenCalled();
  expect(mocks.remove).not.toHaveBeenCalled();
  expect(mocks.append).not.toHaveBeenCalled();
}

describe('GET /api/maps/{id}/chat', () => {
  it('authenticates before params, checks the map before listing, and returns entries verbatim', async () => {
    mocks.paramsAwaited.mockImplementation(() => {
      expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
      expect(mapsForUser).not.toHaveBeenCalled();
    });
    const input = chatRequest('GET');
    const response = await GET(input, params());
    expect(mocks.paramsAwaited).toHaveBeenCalledOnce();
    expect(mapsForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
    expect(get).toHaveBeenCalledExactlyOnceWith('map-id');
    expect(chatHistoryForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
    expect(list).toHaveBeenCalledExactlyOnceWith('map-id', {});
    expect(get.mock.invocationCallOrder[0]).toBeLessThan(list.mock.invocationCallOrder[0] ?? 0);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ entries, hasMore: true });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(clear).not.toHaveBeenCalled();
    expectNoMapWrite();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('returns a terminal empty page after a clear', async () => {
    expect((await DELETE(chatRequest('DELETE'), params())).status).toBe(204);
    list.mockResolvedValue({ entries: [], hasMore: false });
    const response = await GET(chatRequest('GET'), params());
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe('{"entries":[],"hasMore":false}');
  });

  it.each(['', 'abc', '-1', '1.5', '1%0A', '1&before=abc'])(
    'rejects before=%s before checking ownership',
    async (value) => {
      get.mockResolvedValue(undefined);
      const response = await GET(chatRequest('GET', {}, '?before=' + value), params('absent'));
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toStrictEqual({ error: 'invalid-cursor' });
      expect(mocks.paramsAwaited).not.toHaveBeenCalled();
      expect(mapsForUser).not.toHaveBeenCalled();
      expect(chatHistoryForUser).not.toHaveBeenCalled();
    },
  );

  it.each(['0', '00042', '9223372036854775808'])(
    'passes through the decimal bound %s',
    async (before) => {
      const response = await GET(chatRequest('GET', {}, '?before=' + before), params());
      expect(response.status).toBe(200);
      expect(list).toHaveBeenCalledExactlyOnceWith('map-id', { before });
      await expect(response.json()).resolves.toStrictEqual({ entries, hasMore: true });
    },
  );

  it('never reads the model view, so no summary text or calibration number leaves the server', async () => {
    const response = await GET(chatRequest('GET'), params());
    const text = await response.text();
    expect(mocks.modelView).not.toHaveBeenCalled();
    for (const secret of [
      SUMMARY_SENTINEL,
      '987654',
      '123456',
      'Tokens',
      'calibration',
      '"summary":',
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(text).toBe(JSON.stringify({ entries, hasMore: true }));
  });
});

describe.each([
  ['GET', () => GET],
  ['DELETE', () => DELETE],
] as const)('%s /api/maps/{id}/chat', (method, handler) => {
  it.each(['absent', 'foreign', ''])(
    'answers 404 not-found for %j without touching the history',
    async (id) => {
      get.mockResolvedValue(undefined);
      const response = await handler()(chatRequest(method), params(id));
      expect(mapsForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
      expect(get).toHaveBeenCalledExactlyOnceWith(id);
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toStrictEqual({ error: 'not-found' });
      expect(chatHistoryForUser).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
      expect(clear).not.toHaveBeenCalled();
      expectNoMapWrite();
      expect(errorLog).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['signed out', { cookie: '' }],
    ['a forged session', { cookie: 'mindsprout_session=forged' }],
    ['a binding mismatch', { 'x-mindsprout-session-binding': 'b3RoZXItdXNlcm5hbWU' }],
    ['an empty binding', { 'x-mindsprout-session-binding': '' }],
  ])(
    'passes through the 401 for %s before media type, params, map or history',
    async (_label, headers) => {
      const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
      requireUser.mockResolvedValue(denied);
      const input = chatRequest(
        method,
        {
          ...headers,
          'content-type': 'application/x-www-form-urlencoded',
        },
        '?before=abc',
      );
      const headersRead = vi.spyOn(input.headers, 'get');
      const bodyRead = vi.spyOn(input, 'body', 'get');
      const response = await handler()(input, params());
      expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
      expect(response).toBe(denied);
      await expect(response.json()).resolves.toStrictEqual({ error: 'unauthenticated' });
      expect(headersRead).not.toHaveBeenCalled();
      expect(bodyRead).not.toHaveBeenCalled();
      expect(mocks.paramsAwaited).not.toHaveBeenCalled();
      expect(mapsForUser).not.toHaveBeenCalled();
      expect(chatHistoryForUser).not.toHaveBeenCalled();
      expect(errorLog).not.toHaveBeenCalled();
    },
  );

  it('treats a newer-schema map as present', async () => {
    get.mockRejectedValue(new UnsupportedSchemaVersionError(2, 1));
    const response = await handler()(chatRequest(method), params('future'));
    expect(response.status).toBe(method === 'GET' ? 200 : 204);
    expect(chatHistoryForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
    if (method === 'GET') expect(list).toHaveBeenCalledExactlyOnceWith('future', {});
    else expect(clear).toHaveBeenCalledExactlyOnceWith('future');
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each(['session', 'params', 'composition', 'get', 'history'])(
    'returns a safe internal failure for %s errors',
    async (source) => {
      const failure = new Error(`${SUMMARY_SENTINEL} cookie-secret database-secret`);
      if (source === 'session') requireUser.mockRejectedValue(failure);
      if (source === 'params')
        mocks.paramsAwaited.mockImplementation(() => {
          throw failure;
        });
      if (source === 'composition')
        mapsForUser.mockImplementation(() => {
          throw failure;
        });
      if (source === 'get') get.mockRejectedValue(failure);
      if (source === 'history') {
        list.mockRejectedValue(failure);
        clear.mockRejectedValue(failure);
      }
      const response = await handler()(chatRequest(method), params());
      expect(response.status).toBe(500);
      await expect(response.text()).resolves.toBe('{"error":"internal"}');
      expect(errorLog).toHaveBeenCalledExactlyOnceWith({
        event: `map.chat.${method.toLowerCase()}.failed`,
        errorName: 'Error',
      });
      expect(response.headers.get('set-cookie')).toBeNull();
      if (source !== 'history') {
        expect(list).not.toHaveBeenCalled();
        expect(clear).not.toHaveBeenCalled();
      }
    },
  );
});

describe('DELETE /api/maps/{id}/chat media type and clearing', () => {
  it.each([
    undefined,
    'application/x-www-form-urlencoded',
    'text/plain',
    'application/problem+json',
  ])('refuses media type %s before params, map or history', async (contentType) => {
    const input = chatRequest('DELETE', { 'content-length': '1048577' });
    if (contentType) input.headers.set('content-type', contentType);
    else input.headers.delete('content-type');
    const bodyRead = vi.spyOn(input, 'body', 'get');
    const response = await DELETE(input, params());
    expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
    expect(response.status).toBe(415);
    await expect(response.json()).resolves.toStrictEqual({ error: 'unsupported-media-type' });
    expect(bodyRead).not.toHaveBeenCalled();
    expect(mocks.paramsAwaited).not.toHaveBeenCalled();
    expect(mapsForUser).not.toHaveBeenCalled();
    expect(chatHistoryForUser).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('answers 415, not 404, for a form-encoded clear of a map not owned', async () => {
    get.mockResolvedValue(undefined);
    const input = chatRequest('DELETE', { 'content-type': 'application/x-www-form-urlencoded' });
    const response = await DELETE(input, params('foreign'));
    expect(response.status).toBe(415);
    expect(get).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });

  it('clears the history once without reading the body or changing the map', async () => {
    const input = chatRequest('DELETE', { 'content-length': '1048577' });
    const bodyRead = vi.spyOn(input, 'body', 'get');
    const response = await DELETE(input, params());
    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe('');
    expect(get).toHaveBeenCalledExactlyOnceWith('map-id');
    expect(chatHistoryForUser).toHaveBeenCalledExactlyOnceWith('owner-id');
    expect(clear).toHaveBeenCalledExactlyOnceWith('map-id');
    expect(get.mock.invocationCallOrder[0]).toBeLessThan(clear.mock.invocationCallOrder[0] ?? 0);
    expect(bodyRead).not.toHaveBeenCalled();
    expect(input.bodyUsed).toBe(false);
    expect(list).not.toHaveBeenCalled();
    expectNoMapWrite();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('answers 204 for an empty history cleared twice', async () => {
    const first = await DELETE(chatRequest('DELETE'), params());
    const second = await DELETE(chatRequest('DELETE'), params());
    expect([first.status, second.status]).toEqual([204, 204]);
    expect(clear).toHaveBeenCalledTimes(2);
  });

  it('accepts a JSON content type with parameters and any case', async () => {
    const input = chatRequest('DELETE', { 'content-type': 'Application/JSON; charset=utf-8' });
    const response = await DELETE(input, params());
    expect(response.status).toBe(204);
    expect(clear).toHaveBeenCalledExactlyOnceWith('map-id');
  });
});
