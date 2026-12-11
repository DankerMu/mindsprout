import { describe, expect, it, vi } from 'vitest';
import { SESSION_BINDING_HEADER } from '@/shared/session-binding';
import type { ChatEntry, ChatHistory } from '../../domain/chat-history';
import { StorageUnauthorizedError } from '../../domain/errors';
import { HttpChatHistory } from './http-chat-history';

const turn: ChatEntry = {
  id: 't1',
  kind: 'turn',
  userText: '把第二个分支展开',
  assistantText: '已展开',
  changes: { added: 3, updated: 1, deleted: 0, moved: 2 },
  status: 'completed',
  createdAt: '2026-12-01T08:00:00.000Z',
};
const summary: ChatEntry = { id: 's1', kind: 'summary', createdAt: '2026-12-01T09:00:00.000Z' };
const deleteInit = {
  method: 'DELETE',
  headers: { 'Content-Type': 'application/json' },
  body: '{}',
};
const methods = [
  { method: 'GET', call: (history: ChatHistory) => history.list('m1') },
  { method: 'DELETE', call: (history: ChatHistory) => history.clear('m1') },
];

function fakeFetch(respond: () => Response = () => Response.json({ entries: [] })) {
  return vi.fn<typeof fetch>(() => Promise.resolve(respond()));
}

async function plainError(promise: Promise<unknown>, ...context: string[]): Promise<Error> {
  const error: unknown = await promise.catch((cause: unknown) => cause);
  if (!(error instanceof Error) || error.constructor !== Error) {
    throw new Error('expected a plain Error rejection');
  }
  for (const text of context) expect(error.message).toContain(text);
  return error;
}

describe('HTTP chat history requests', () => {
  it('reads and clears one encoded map path without a binding', async () => {
    const fetchHistory = fakeFetch();
    const history = new HttpChatHistory(fetchHistory);
    await history.list('a/b ?#%雪');
    fetchHistory.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(history.clear('a/b ?#%雪')).resolves.toBeUndefined();
    const path = '/api/maps/a%2Fb%20%3F%23%25%E9%9B%AA/chat';
    expect(fetchHistory.mock.calls).toStrictEqual([
      [path, { method: 'GET' }],
      [path, deleteInit],
    ]);
    const resolved = new URL(path, 'https://app.example/base/');
    expect([resolved.pathname, resolved.search, resolved.hash]).toStrictEqual([path, '', '']);
  });

  it.each(['QWxpY2U', ''])('sends binding %j on both requests', async (binding) => {
    const fetchHistory = fakeFetch();
    const history = new HttpChatHistory(fetchHistory, binding);
    await history.list('m1');
    await history.clear('m1');
    const [list, clear] = fetchHistory.mock.calls.map(([, init]) => init);
    expect(list?.method).toBe('GET');
    expect(new Headers(list?.headers).get(SESSION_BINDING_HEADER)).toBe(binding);
    expect([clear?.method, clear?.body]).toStrictEqual(['DELETE', '{}']);
    const clearHeaders = new Headers(clear?.headers);
    expect(clearHeaders.get(SESSION_BINDING_HEADER)).toBe(binding);
    expect(clearHeaders.get('Content-Type')).toBe('application/json');
  });

  it('binds the default fetch to globalThis without making a real request', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(function (this: unknown) {
      expect(this).toBe(globalThis);
      return Promise.resolve(Response.json({ entries: [] }));
    });
    try {
      expect(await new HttpChatHistory().list('m1')).toStrictEqual([]);
      expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/maps/m1/chat', { method: 'GET' });
    } finally {
      fetch.mockRestore();
    }
  });

  it('clears without reading the response body', async () => {
    const response = new Response('not JSON', { status: 200 });
    await expect(new HttpChatHistory(fakeFetch(() => response)).clear('m1')).resolves.toBe(
      undefined,
    );
    expect(response.bodyUsed).toBe(false);
  });
});

describe.each(['list', 'clear'] as const)('HTTP chat history %s path safety', (method) => {
  it.each(['', '.', '..'])('rejects id %j before issuing a request', async (id) => {
    const fetchHistory = fakeFetch();
    const verb = method === 'list' ? 'GET' : 'DELETE';
    await plainError(new HttpChatHistory(fetchHistory)[method](id), verb, JSON.stringify(id));
    expect(fetchHistory).not.toHaveBeenCalled();
  });
});

describe('HTTP chat history parsing', () => {
  it('keeps both entry kinds in server order', async () => {
    const history = new HttpChatHistory(
      fakeFetch(() => Response.json({ entries: [turn, summary] })),
    );
    expect(await history.list('m1')).toStrictEqual([turn, summary]);
  });

  it('lists an empty history as []', async () => {
    expect(await new HttpChatHistory(fakeFetch()).list('m1')).toStrictEqual([]);
  });

  it.each([
    ['an unknown kind', { entries: [{ ...summary, kind: 'note' }] }],
    ['an unknown status', { entries: [turn, { ...turn, status: 'pending' }] }],
    ['an extra key', { entries: [{ ...summary, text: 'leaked summary' }] }],
    ['missing entries', {}],
    ['entries that are not an array', { entries: {} }],
    ['a top-level array', [turn]],
    ['null', null],
  ])('rejects %s as a whole', async (_, body) => {
    const history = new HttpChatHistory(fakeFetch(() => Response.json(body)));
    await plainError(history.list('m1'), 'GET /api/maps/m1/chat', 'unreadable history', '200');
  });

  it('rejects a body that is not JSON', async () => {
    const history = new HttpChatHistory(fakeFetch(() => new Response('{')));
    const error = await plainError(history.list('m1'), 'GET /api/maps/m1/chat', '200');
    expect(error.cause).toBeInstanceOf(Error);
  });

  it('keeps entry text out of a parse failure', async () => {
    const sentinel = 'SENTINEL-user-text-7f3a';
    const body = { entries: [{ ...turn, userText: sentinel, status: 'pending' }] };
    const history = new HttpChatHistory(fakeFetch(() => Response.json(body)));
    const error = await plainError(history.list('m1'), 'unreadable history');
    expect(error.message).not.toContain(sentinel);
    expect(error.cause).toBeInstanceOf(Error);
    expect(error.cause instanceof Error && error.cause.message).toContain('status');
    expect(error.cause instanceof Error && error.cause.message).not.toContain(sentinel);
  });
});

describe.each(methods)('HTTP chat history $method failures', ({ method, call }) => {
  const path = '/api/maps/m1/chat';

  it('maps HTTP 401 to the ended-session error even with an unreadable body', async () => {
    const fetchHistory = fakeFetch(() => new Response('not JSON', { status: 401 }));
    const result = call(new HttpChatHistory(fetchHistory));
    await expect(result).rejects.toBeInstanceOf(StorageUnauthorizedError);
    await expect(result).rejects.toHaveProperty('message', `${method} ${path} returned HTTP 401`);
    expect(fetchHistory).toHaveBeenCalledOnce();
  });

  it('rejects a missing map rather than reading its body', async () => {
    const history = new HttpChatHistory(
      fakeFetch(() => Response.json({ entries: [] }, { status: 404 })),
    );
    await plainError(call(history), method, path, '404');
  });

  it.each([400, 403, 404, 415, 500, 503])('reports HTTP %i as a plain error', async (status) => {
    const history = new HttpChatHistory(fakeFetch(() => new Response('not JSON', { status })));
    await plainError(call(history), method, path, String(status));
  });

  it.each([
    ['an async rejection', (cause: Error) => () => Promise.reject(cause)],
    [
      'a synchronous throw',
      (cause: Error) => () => {
        throw cause;
      },
    ],
  ])('wraps %s of fetch with its cause', async (_, failing) => {
    const cause = new TypeError('network down');
    const error = await plainError(call(new HttpChatHistory(failing(cause))), method, path);
    expect(error.message).toBe(`${method} ${path} request failed`);
    expect(error.cause).toBe(cause);
  });
});
