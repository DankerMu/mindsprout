import { setImmediate as drainMacrotask } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';
import { SESSION_BINDING_HEADER } from '@/shared/session-binding';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import { heldResult } from '../../../../../tests/support/map-library';
import { StorageUnauthorizedError, UnsupportedSchemaVersionError } from '../../domain/errors';
import type { MapVersions } from '../../domain/map-versions';
import { HttpMapRepository } from './http-map-repository';

// The versions adapter is reached the way the session reaches it: through its map repository.

const map = mapOf(node('r', [node('a')]));
const summaries = [
  { id: '12', createdAt: '2026-12-20T10:00:00.000Z', nodeCount: 5 },
  { id: '9', createdAt: '2026-12-21T10:00:00.000Z', nodeCount: 3 },
];
const postInit = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' };
const listPath = '/api/maps/m1/versions';
const restorePath = '/api/maps/m1/versions/12/restore';
const operations = [
  { method: 'GET', path: listPath, call: (versions: MapVersions) => versions.list('m1') },
  {
    method: 'POST',
    path: restorePath,
    call: (versions: MapVersions) => versions.restore('m1', '12'),
  },
];

// Answers each request with the next answer, in order.
function fakeFetch(...answers: (() => Response | Promise<Response>)[]) {
  return vi.fn<typeof fetch>(async () => {
    const answer = answers.shift();
    if (answer === undefined) throw new Error('unexpected request');
    return answer();
  });
}

function versionsOver(fetchMap: typeof fetch, binding?: string): MapVersions {
  return new HttpMapRepository(fetchMap, binding).versions;
}

async function plainError(promise: Promise<unknown>, ...context: string[]): Promise<void> {
  const error: unknown = await promise.catch((cause: unknown) => cause);
  expect(error instanceof Error && error.constructor).toBe(Error);
  for (const text of context)
    expect(error).toHaveProperty('message', expect.stringContaining(text));
}

describe('HTTP map versions requests', () => {
  it('lists and restores over encoded paths without a binding', async () => {
    const fetchMap = fakeFetch(
      () => Response.json({ versions: [] }),
      () => Response.json({ schemaVersion: 1, map }),
    );
    const versions = versionsOver(fetchMap);
    await versions.list('a/b ?#%雪');
    await versions.restore('a/b ?#%雪', '1/2 ?#');
    expect(fetchMap.mock.calls).toStrictEqual([
      ['/api/maps/a%2Fb%20%3F%23%25%E9%9B%AA/versions', { method: 'GET' }],
      ['/api/maps/a%2Fb%20%3F%23%25%E9%9B%AA/versions/1%2F2%20%3F%23/restore', postInit],
    ]);
  });

  it.each(['QWxpY2U', ''])('sends binding %j on both requests', async (binding) => {
    const fetchMap = fakeFetch(
      () => Response.json({ versions: [] }),
      () => Response.json({ schemaVersion: 1, map }),
    );
    const versions = versionsOver(fetchMap, binding);
    await versions.list('m1');
    await versions.restore('m1', '12');
    const [list, restore] = fetchMap.mock.calls.map(([, init]) => init);
    expect(new Headers(list?.headers).get(SESSION_BINDING_HEADER)).toBe(binding);
    expect([restore?.method, restore?.body]).toStrictEqual(['POST', '{}']);
    const headers = new Headers(restore?.headers);
    expect(headers.get(SESSION_BINDING_HEADER)).toBe(binding);
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it.each(['', '.', '..'])('rejects map id %j before issuing a request', async (id) => {
    const fetchMap = fakeFetch();
    const versions = versionsOver(fetchMap);
    await plainError(versions.list(id), 'GET', JSON.stringify(id));
    await plainError(versions.restore(id, '12'), 'POST', JSON.stringify(id));
    expect(fetchMap).not.toHaveBeenCalled();
  });

  it.each(['', '.', '..'])('resolves version id %j as no version without a request', async (id) => {
    const fetchMap = fakeFetch();
    await expect(versionsOver(fetchMap).restore('m1', id)).resolves.toBeUndefined();
    expect(fetchMap).not.toHaveBeenCalled();
  });
});

describe('HTTP map versions answers', () => {
  it('lists the versions in the route order', async () => {
    const versions = versionsOver(fakeFetch(() => Response.json({ versions: summaries })));
    expect(await versions.list('m1')).toStrictEqual(summaries);
  });

  it('lists a map without versions as []', async () => {
    const versions = versionsOver(fakeFetch(() => Response.json({ versions: [] })));
    expect(await versions.list('m1')).toStrictEqual([]);
  });

  it('rejects a list answered 404 as a failed read', async () => {
    const answer = () => Response.json({ error: 'not-found' }, { status: 404 });
    await plainError(versionsOver(fakeFetch(answer)).list('m1'), 'GET', listPath, '404');
  });

  it.each([
    null,
    [],
    {},
    { versions: {} },
    { versions: [{ ...summaries[0], nodeCount: 1.5 }] },
    { versions: [{ ...summaries[0], nodeCount: '5' }] },
    { versions: [{ ...summaries[0], id: 12 }] },
    { versions: [{ createdAt: '2026-12-20T10:00:00.000Z', nodeCount: 5 }] },
    { versions: [{ ...summaries[0], roots: [node('r')] }] },
  ])('rejects unreadable list body %#', async (body) => {
    const versions = versionsOver(fakeFetch(() => Response.json(body)));
    await plainError(versions.list('m1'), 'GET', listPath, '200');
  });

  it('restores to the map of the answer', async () => {
    const versions = versionsOver(fakeFetch(() => Response.json({ schemaVersion: 1, map })));
    expect(await versions.restore('m1', '12')).toStrictEqual(map);
  });

  it('resolves a restore answered 404 as no map or version', async () => {
    const answer = () => Response.json({ error: 'not-found' }, { status: 404 });
    await expect(versionsOver(fakeFetch(answer)).restore('m1', '12')).resolves.toBeUndefined();
  });

  it('rejects a restore of an unsupported stored schema version', async () => {
    const answer = () =>
      Response.json({ error: 'unsupported-schema-version', found: 2 }, { status: 409 });
    const result = versionsOver(fakeFetch(answer)).restore('m1', '12');
    await expect(result).rejects.toBeInstanceOf(UnsupportedSchemaVersionError);
    await expect(result).rejects.toMatchObject({ found: 2, supported: 1 });
  });

  it.each([
    [409, { error: 'other', found: 2 }],
    [200, { map }],
    [200, { schemaVersion: 2, map }],
    [200, { schemaVersion: 1, map: { ...map, roots: [] } }],
  ])('rejects an unreadable restore answer %i %#', async (status, body) => {
    const versions = versionsOver(fakeFetch(() => Response.json(body, { status })));
    await plainError(versions.restore('m1', '12'), 'POST', restorePath, String(status));
  });

  describe.each(operations)('$method $path', ({ method, path, call }) => {
    it('rejects an ended session as StorageUnauthorizedError', async () => {
      const answer = () => Response.json({ error: 'unauthenticated' }, { status: 401 });
      await expect(call(versionsOver(fakeFetch(answer)))).rejects.toBeInstanceOf(
        StorageUnauthorizedError,
      );
    });

    it.each([400, 415, 500])('rejects HTTP %i as a plain error', async (status) => {
      const answer = () => Response.json({ error: 'internal' }, { status });
      await plainError(call(versionsOver(fakeFetch(answer))), method, path, String(status));
    });

    it('rejects a failed fetch as a plain error', async () => {
      const answer = () => Promise.reject(new TypeError('network down'));
      await plainError(call(versionsOver(fakeFetch(answer))), method, path, 'request failed');
    });

    it('rejects invalid JSON as a plain error', async () => {
      await plainError(call(versionsOver(fakeFetch(() => new Response('{')))), method, path, '200');
    });
  });
});

describe('HTTP map versions session queue', () => {
  it.each([
    ['list', 'resolves'],
    ['restore', 'resolves'],
    ['restore', 'rejects'],
  ] as const)('sends a %s only after an earlier save %s', async (method, outcome) => {
    const held = heldResult<Response>();
    const fetchMap = fakeFetch(
      () => held.promise,
      () =>
        method === 'list'
          ? Response.json({ versions: summaries })
          : Response.json({ schemaVersion: 1, map }),
    );
    const repository = new HttpMapRepository(fetchMap, 'QWxpY2U');
    const saving = repository.put(map).catch((error: unknown) => error);
    const later =
      method === 'list' ? repository.versions.list('m1') : repository.versions.restore('m1', '12');
    await drainMacrotask();
    const beforeRelease = fetchMap.mock.calls.length;
    if (outcome === 'resolves') held.resolve(new Response(null, { status: 204 }));
    else held.reject(new TypeError('connection ended'));
    const [saved, result] = await Promise.all([saving, later]);

    expect.soft(beforeRelease).toBe(1);
    expect.soft(saved instanceof Error).toBe(outcome === 'rejects');
    expect(result).toStrictEqual(method === 'list' ? summaries : map);
    expect(fetchMap.mock.calls.map(([, init]) => init?.method)).toStrictEqual([
      'PUT',
      method === 'list' ? 'GET' : 'POST',
    ]);
  });

  it('holds a later save until the restore settles', async () => {
    const held = heldResult<Response>();
    const fetchMap = fakeFetch(
      () => held.promise,
      () => new Response(null, { status: 204 }),
    );
    const repository = new HttpMapRepository(fetchMap);
    const restoring = repository.versions.restore('m1', '12');
    const saving = repository.put(map);
    await drainMacrotask();
    const beforeRelease = fetchMap.mock.calls.length;
    held.resolve(Response.json({ schemaVersion: 1, map }));
    await Promise.all([restoring, saving]);

    expect.soft(beforeRelease).toBe(1);
    expect(fetchMap.mock.calls.map(([, init]) => init?.method)).toStrictEqual(['POST', 'PUT']);
  });

  it('sends a queued restore with the invoking binding after another account signed in', async () => {
    const held = heldResult<Response>();
    const fetchMap = fakeFetch(
      () => held.promise,
      () => Response.json({ error: 'unauthenticated' }, { status: 401 }),
    );
    const alice = new HttpMapRepository(fetchMap, 'QWxpY2U');
    const saving = alice.put(map);
    const restoring = alice.versions.restore('m1', '12').catch((error: unknown) => error);
    await drainMacrotask();
    held.resolve(new Response(null, { status: 204 }));
    await saving;

    expect(await restoring).toBeInstanceOf(StorageUnauthorizedError);
    const restore = fetchMap.mock.calls[1];
    expect(restore?.[0]).toBe(restorePath);
    expect(new Headers(restore?.[1]?.headers).get(SESSION_BINDING_HEADER)).toBe('QWxpY2U');
  });
});
