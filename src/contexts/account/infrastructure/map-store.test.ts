import type { Sql, TransactionSql } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import { mapOf, node } from '../../../../tests/support/map-domain';
import { UnsupportedSchemaVersionError } from '../acl/map';
import { PostgresMapStore } from './map-store';

function database() {
  const query = vi.fn();
  const transaction = vi
    .fn<(parts: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>>()
    .mockResolvedValue([]);
  const json = vi.fn((value: unknown) => ({ serialized: JSON.stringify(value) }));
  const begin = vi.fn(async (callback: (tx: TransactionSql) => Promise<unknown>) =>
    callback(Object.assign(transaction, { json }) as unknown as TransactionSql),
  );
  return {
    sql: Object.assign(query, { begin }) as unknown as Sql,
    query,
    transaction,
    json,
    begin,
  };
}

function statement(call: [TemplateStringsArray, ...unknown[]] | undefined): string {
  if (!call) throw new Error('Expected a database statement');
  return call[0].join('?').replace(/\s+/g, ' ').trim();
}

const MAP = mapOf(node('root'));
const LOCK = 'select schema_version from maps where id = ? for no key update';
const SNAPSHOT =
  "insert into map_versions (owner_id, map_id, roots, node_count) select m.owner_id, m.id, m.map->'roots', ( with recursive nodes(node) as ( select jsonb_array_elements(m.map->'roots') union all select jsonb_array_elements(node->'children') from nodes ) select count(*) from nodes ) from maps m where m.id = ? and m.schema_version = 1 and (? or ( m.map->'roots' <> (?::jsonb)->'roots' and coalesce(( select v.created_at <= now() - interval '10 minutes' from map_versions v where v.owner_id = m.owner_id and v.map_id = m.id order by v.id desc limit 1 ), true) )) returning id";
const TRIM =
  'delete from map_versions where id in ( select id from map_versions where map_id = ? order by id desc offset 20 )';
const INSERT =
  'insert into maps (owner_id, id, schema_version, map) values (?, ?, 1, ?) on conflict (owner_id, id) do nothing returning id';
const UPDATE = 'update maps set schema_version = 1, map = ? where owner_id = ? and id = ?';
const VERSIONS =
  'select id, created_at, node_count from map_versions where map_id = ? order by id desc limit 20';
const VERSION = 'select 1 from map_versions where id = ? and map_id = ?';
const RESTORE =
  "update maps m set map = m.map || jsonb_build_object( 'roots', v.roots, 'updatedAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') ) from map_versions v where m.id = ? and v.id = ? and v.owner_id = m.owner_id and v.map_id = m.id returning m.map";
const facades = (store: PostgresMapStore, userId: string) => ({
  maps: store.forUser(userId),
  versions: store.versionsForUser(userId),
});
const operations: [string, (facade: ReturnType<typeof facades>) => Promise<unknown>][] = [
  ['list', ({ maps }) => maps.list()],
  ['get', ({ maps }) => maps.get('m1')],
  ['put', ({ maps }) => maps.put(MAP)],
  ['delete', ({ maps }) => maps.delete('m1')],
  ['versions list', ({ versions }) => versions.list('m1')],
  ['versions restore', ({ versions }) => versions.restore('m1', '7')],
];

describe('PostgresMapStore', () => {
  it.each(operations)(
    '%s awaits transaction-local identity before map SQL on every call',
    async (operation, run) => {
      const db = database();
      // Empty results for both locking and insertion would simulate endless contention.
      if (operation === 'put') db.transaction.mockResolvedValue([{ schema_version: 1 }]);
      const store = new PostgresMapStore(db.sql);
      const alice = facades(store, 'alice');
      let resolve!: (rows: unknown[]) => void;
      db.transaction.mockReturnValueOnce(
        new Promise((release) => {
          resolve = release;
        }),
      );
      const pending = run(alice);
      expect(db.transaction).toHaveBeenCalledTimes(1);
      expect(statement(db.transaction.mock.calls[0])).toBe(
        "select set_config('app.user_id', ?, true)",
      );
      expect(db.transaction.mock.calls[0]?.slice(1)).toEqual(['alice']);
      resolve([]);
      await pending;
      const perCall = db.transaction.mock.calls.length;
      await run(alice);
      await run(facades(store, 'bob'));
      expect(db.begin).toHaveBeenCalledTimes(3);
      expect(db.transaction).toHaveBeenCalledTimes(3 * perCall);
      expect(statement(db.transaction.mock.calls[perCall])).toBe(
        "select set_config('app.user_id', ?, true)",
      );
      expect(db.transaction.mock.calls[perCall]?.slice(1)).toEqual(['alice']);
      expect(statement(db.transaction.mock.calls[2 * perCall])).toBe(
        "select set_config('app.user_id', ?, true)",
      );
      expect(db.transaction.mock.calls[2 * perCall]?.slice(1)).toEqual(['bob']);
      expect(db.query).not.toHaveBeenCalled();
    },
  );

  it('creates a missing map with verbatim JSON under the facade owner and current schema', async () => {
    const db = database();
    db.transaction
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ id: 'm1' }]);
    const input = { ...MAP, ownerId: 'untrusted-owner' };
    await expect(new PostgresMapStore(db.sql).forUser('alice').put(input)).resolves.toBeUndefined();
    expect(db.json).toHaveBeenCalledExactlyOnceWith(input);
    expect(db.transaction.mock.calls.map(statement).slice(1)).toEqual([LOCK, INSERT]);
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['m1']);
    expect(db.transaction.mock.calls[2]?.slice(1)).toEqual([
      'alice',
      'm1',
      { serialized: JSON.stringify(input) },
    ]);
  });

  it.each([
    ['stores no version', [], [LOCK, SNAPSHOT, UPDATE]],
    ['trims after storing a version', [{ id: '7' }], [LOCK, SNAPSHOT, TRIM, UPDATE]],
  ])('over a stored row %s, all before the update', async (_, inserted, statements) => {
    const db = database();
    db.transaction
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ schema_version: 1 }])
      .mockResolvedValueOnce(inserted)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockRejectedValue(new Error('unexpected retry'));
    await new PostgresMapStore(db.sql).forUser('alice').put(MAP);
    expect(db.transaction.mock.calls.map(statement).slice(1)).toEqual(statements);
    const document = { serialized: JSON.stringify(MAP) };
    expect(db.transaction.mock.calls[2]?.slice(1)).toEqual(['m1', false, document]);
    if (inserted.length) expect(db.transaction.mock.calls[3]?.slice(1)).toEqual(['m1']);
    expect(db.transaction.mock.calls.at(-1)?.slice(1)).toEqual([document, 'alice', 'm1']);
  });

  it.each([
    ['locks the winner before checking versions', [{ schema_version: 1 }], [SNAPSHOT, UPDATE]],
    ['creates the map if the winner was deleted before the lock', [], [INSERT]],
  ])('after losing the first insert, %s', async (_, winner, remaining) => {
    const db = database();
    db.transaction
      .mockResolvedValueOnce([]) // identity
      .mockResolvedValueOnce([]) // missing map
      .mockResolvedValueOnce([]) // conflicting insert
      .mockResolvedValueOnce(winner)
      .mockResolvedValueOnce(winner.length ? [] : [{ id: 'm1' }])
      .mockResolvedValueOnce([])
      .mockRejectedValue(new Error('unexpected retry'));
    await new PostgresMapStore(db.sql).forUser('alice').put(MAP);
    expect(db.begin).toHaveBeenCalledTimes(1);
    const calls = db.transaction.mock.calls.slice(1);
    expect(calls.map(statement)).toEqual([LOCK, INSERT, LOCK, ...remaining]);
    expect(calls[2]?.slice(1)).toEqual(['m1']);
    if (!winner.length) expect(calls[3]?.slice(1)).toEqual(calls[1]?.slice(1));
  });

  it('propagates a failed first insert without retrying it as a conflict', async () => {
    const db = database();
    const failure = new Error('insert refused');
    db.transaction
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(failure);
    await expect(new PostgresMapStore(db.sql).forUser('alice').put(MAP)).rejects.toBe(failure);
    expect(db.transaction.mock.calls.map(statement).slice(1)).toEqual([LOCK, INSERT]);
  });

  it('gets stored JSON and reports absence without translating errors', async () => {
    const db = database();
    db.transaction
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ map: MAP, schema_version: 1 }]);
    const repository = new PostgresMapStore(db.sql).forUser('alice');
    expect(await repository.get('m1')).toEqual(MAP);
    expect(statement(db.transaction.mock.calls[1])).toBe(
      'select map, schema_version from maps where id = ?',
    );
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['m1']);
    expect(await repository.get('missing')).toBeUndefined();
  });

  it('rejects only newer versions with the shared error and exact version fields', async () => {
    const db = database();
    db.transaction
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ map: MAP, schema_version: 2 }]);
    await expect(new PostgresMapStore(db.sql).forUser('alice').get('m1')).rejects.toEqual(
      new UnsupportedSchemaVersionError(2, 1),
    );
  });

  it('lists summaries in canonical recency and code-unit order without a schema version filter', async () => {
    const db = database();
    const summaries = [
      { id: 'm1', title: 'older', updatedAt: '2001-01-01T00:00:00.000Z' },
      { id: '\uE000', title: 'BMP', updatedAt: '2001-01-02T00:00:00.000Z' },
      { id: '\u{10000}', title: 'supplementary', updatedAt: '2001-01-02T00:00:00.000Z' },
    ];
    db.transaction.mockResolvedValueOnce([]).mockResolvedValueOnce(summaries);
    const repository = new PostgresMapStore(db.sql).forUser('alice');
    expect(await repository.list()).toStrictEqual([
      { id: '\u{10000}', title: 'supplementary', updatedAt: '2001-01-02T00:00:00.000Z' },
      { id: '\uE000', title: 'BMP', updatedAt: '2001-01-02T00:00:00.000Z' },
      { id: 'm1', title: 'older', updatedAt: '2001-01-01T00:00:00.000Z' },
    ]);
    expect(statement(db.transaction.mock.calls[1])).toBe(
      'select id, title, updated_at as "updatedAt" from maps where title is not null and updated_at is not null order by updated_at desc, id collate "C" asc',
    );
    expect(await repository.list()).toEqual([]);
  });

  it('lists the newest 20 versions of the map by id as id, ISO createdAt and node count', async () => {
    const db = database();
    db.transaction.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: '10', created_at: new Date('2026-01-01T00:00:00.000Z'), node_count: 5 },
      { id: '9', created_at: new Date('2026-01-02T03:04:05.678Z'), node_count: 3 },
    ]);
    const versions = new PostgresMapStore(db.sql).versionsForUser('alice');
    expect(await versions.list('m1')).toStrictEqual([
      { id: '10', createdAt: '2026-01-01T00:00:00.000Z', nodeCount: 5 },
      { id: '9', createdAt: '2026-01-02T03:04:05.678Z', nodeCount: 3 },
    ]);
    expect(statement(db.transaction.mock.calls[1])).toBe(VERSIONS);
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['m1']);
    expect(db.transaction).toHaveBeenCalledTimes(2);
    expect(await versions.list('missing')).toEqual([]);
  });

  it('restores under the lock: version check, unconditional snapshot, replacement, then trim', async () => {
    const db = database();
    const restored = { ...MAP, updatedAt: '2026-12-22T00:00:00.000Z' };
    db.transaction
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ schema_version: 1 }])
      .mockResolvedValueOnce([{ '?column?': 1 }])
      .mockResolvedValueOnce([{ id: '8' }])
      .mockResolvedValueOnce([{ map: restored }]);
    const versions = new PostgresMapStore(db.sql).versionsForUser('alice');
    expect(await versions.restore('m1', '9223372036854775807')).toBe(restored);
    expect(db.transaction.mock.calls.map(statement).slice(1)).toEqual([
      LOCK,
      VERSION,
      SNAPSHOT,
      RESTORE,
      TRIM,
    ]);
    expect(db.transaction.mock.calls.slice(1).map((call) => call.slice(1))).toEqual([
      ['m1'],
      ['9223372036854775807', 'm1'],
      ['m1', true, null],
      ['m1', '9223372036854775807'],
      ['m1'],
    ]);
  });

  it.each([
    ['an absent map', [], '7'],
    ['a non-decimal id', [{ schema_version: 1 }], '7a'],
    ['a signed id', [{ schema_version: 1 }], '+7'],
    ['an empty id', [{ schema_version: 1 }], ''],
    ['an id beyond bigint', [{ schema_version: 1 }], '9223372036854775808'],
  ])('restores nothing and issues no version SQL for %s', async (_, locked, versionId) => {
    const db = database();
    db.transaction.mockResolvedValueOnce([]).mockResolvedValueOnce(locked);
    const versions = new PostgresMapStore(db.sql).versionsForUser('alice');
    expect(await versions.restore('m1', versionId)).toBeUndefined();
    expect(db.transaction.mock.calls.map(statement).slice(1)).toEqual([LOCK]);
  });

  it('restores nothing for an id naming no version of the map', async () => {
    const db = database();
    db.transaction.mockResolvedValueOnce([]).mockResolvedValueOnce([{ schema_version: 1 }]);
    const versions = new PostgresMapStore(db.sql).versionsForUser('alice');
    expect(await versions.restore('m1', '0')).toBeUndefined();
    expect(db.transaction.mock.calls.map(statement).slice(1)).toEqual([LOCK, VERSION]);
  });

  it.each([2, 0])(
    'rejects a stored schema version %i before reading the version id',
    async (found) => {
      const db = database();
      db.transaction.mockResolvedValueOnce([]).mockResolvedValueOnce([{ schema_version: found }]);
      const versions = new PostgresMapStore(db.sql).versionsForUser('alice');
      await expect(versions.restore('m1', 'abc')).rejects.toEqual(
        new UnsupportedSchemaVersionError(found, 1),
      );
      expect(db.transaction).toHaveBeenCalledTimes(2);
    },
  );

  it('deletes only the requested id without reading its schema version', async () => {
    const db = database();
    await expect(
      new PostgresMapStore(db.sql).forUser('alice').delete('missing'),
    ).resolves.toBeUndefined();
    expect(statement(db.transaction.mock.calls[1])).toBe('delete from maps where id = ?');
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['missing']);
    expect(db.transaction).toHaveBeenCalledTimes(2);
  });

  it.each(operations)(
    '%s propagates identity, query and transaction failures unchanged',
    async (_, run) => {
      const db = database();
      const repository = facades(new PostgresMapStore(db.sql), 'alice');
      const failure = new Error('database unavailable');
      db.transaction.mockRejectedValueOnce(failure);
      await expect(run(repository)).rejects.toBe(failure);
      expect(db.transaction).toHaveBeenCalledTimes(1);
      db.transaction.mockResolvedValueOnce([]).mockRejectedValueOnce(failure);
      await expect(run(repository)).rejects.toBe(failure);
      db.begin.mockRejectedValueOnce(failure);
      await expect(run(repository)).rejects.toBe(failure);
    },
  );
});
