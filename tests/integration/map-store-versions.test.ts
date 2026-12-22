import { randomUUID } from 'node:crypto';
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { setupDatabase } from '../../scripts/db-setup.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';
import type { MindMap } from '../../src/contexts/account/acl/map';
import { PostgresMapStore } from '../../src/contexts/account/infrastructure/map-store';
import { mapOf, node } from '../support/map-domain';

const { requireUser, mapsForUser } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
}));
// Only the session lookup and the composition root are replaced; the store is the real one.
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser,
  mapsForUser,
}));

import { PUT } from '../../src/app/api/maps/[id]/route';

type Hook = (tx: TransactionSql) => Promise<void> | void;
interface Database {
  owner: Sql;
  app: Sql;
  userId: string;
  store: PostgresMapStore;
}

// Primary root with two children, one collapsed with a child, and a floating root with a child.
const SIX = mapOf(
  node('r', [node('a'), node('b', [node('b1')], { collapsed: true })]),
  node('f', [node('f1')], { position: { x: 300, y: 200 } }),
);
const ONE = mapOf(node('one'));
const changed = (text: string): MindMap => mapOf(node(text));

async function withDatabase(run: (database: Database) => Promise<void>) {
  await withScratchDatabase(async ({ databaseUrl, migrationDatabaseUrl }) => {
    await setupDatabase({ databaseUrl: migrationDatabaseUrl });
    const owner = postgres(migrationDatabaseUrl, { max: 1, onnotice: () => undefined });
    const app = postgres(databaseUrl, { max: 2 });
    try {
      const userId = randomUUID();
      await owner`insert into users (id, username, password_hash) values (${userId}, ${userId}, 'h')`;
      await run({ owner, app, userId, store: new PostgresMapStore(app) });
    } finally {
      await Promise.all([app.end(), owner.end()]);
    }
  });
}

// Runs `before` and `after` inside put's own transaction, around its statements.
function hooked(sql: Sql, before: Hook, after: Hook = () => undefined): Sql {
  const begin = (callback: (tx: TransactionSql) => Promise<unknown>) =>
    sql.begin(async (tx) => {
      await before(tx);
      const result = await callback(tx);
      await after(tx);
      return result;
    });
  return { begin } as unknown as Sql;
}

// The clock the rule reads is put's transaction now(); ages are set against that exact instant.
function aged(database: Database, ages: Record<string, string>) {
  const sql = hooked(database.app, async (tx) => {
    const [clock] = await tx<[{ now: string }]>`select now()::text as now`;
    for (const [id, age] of Object.entries(ages)) {
      await database.owner`update map_versions
        set created_at = ${clock.now}::timestamptz - ${age}::interval where id = ${id}`;
    }
  });
  return new PostgresMapStore(sql).forUser(database.userId);
}

async function seed({ owner, userId }: Database, mapId: string, count: number, age: string) {
  const rows = await owner<{ id: string }[]>`
    insert into map_versions (owner_id, map_id, roots, node_count, created_at)
    select ${userId}, ${mapId}, ${owner.json(ONE.roots)}, n, now() - ${age}::interval
    from generate_series(1, ${count}) n returning id`;
  return rows.map((row) => row.id);
}

function versions({ owner, userId }: Database, mapId = 'm1') {
  return owner<{ id: string; roots: unknown; nodeCount: number }[]>`
    select id, roots, node_count as "nodeCount" from map_versions
    where owner_id = ${userId} and map_id = ${mapId} order by id`;
}

const contents = async (database: Database, mapId = 'm1') =>
  (await versions(database, mapId)).map(({ roots, nodeCount }) => ({ roots, nodeCount }));

function save(userId: string, body: unknown) {
  requireUser.mockResolvedValue({ id: userId });
  return PUT(
    new Request('http://localhost/api/maps/m1', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: 'm1' }) },
  );
}

describe('PostgresMapStore stores the overwritten roots as a version on save', () => {
  it('stores none on the first save and the overwritten roots with every node counted', async () => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      await maps.put(SIX);
      expect(await contents(database)).toEqual([]);
      await maps.put(changed('next'));
      expect(await contents(database)).toEqual([{ roots: SIX.roots, nodeCount: 6 }]);
      expect(await maps.get('m1')).toEqual(changed('next'));
    });
  });

  it('stores none 9 minutes after the newest version and one at exactly 10 minutes', async () => {
    await withDatabase(async (database) => {
      await database.store.forUser(database.userId).put(ONE);
      const [newest = ''] = await seed(database, 'm1', 1, '0 minutes');
      await aged(database, { [newest]: '9 minutes' }).put(SIX);
      expect(await contents(database)).toHaveLength(1);
      await aged(database, { [newest]: '10 minutes' }).put(changed('later'));
      expect((await contents(database))[1]).toEqual({ roots: SIX.roots, nodeCount: 6 });
    });
  });

  it('reads the version with the highest id, whatever its creation time', async () => {
    await withDatabase(async (database) => {
      await database.store.forUser(database.userId).put(ONE);
      const [lower = '', higher = ''] = await seed(database, 'm1', 2, '0 minutes');
      await aged(database, { [lower]: '1 minute', [higher]: '11 minutes' }).put(SIX);
      expect(await contents(database)).toHaveLength(3);
    });
  });

  it('stores none for a title-only, an unchanged or a key-order-only save', async () => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      await maps.put(SIX);
      await maps.put({ ...SIX, title: 'Renamed' });
      expect((await maps.get('m1'))?.title).toBe('Renamed');
      await maps.put({ ...SIX, title: 'Renamed', updatedAt: '2026-11-06T00:00:00.000Z' });
      const reordered = SIX.roots.map(({ children, position, text, id }) => ({
        children,
        ...(position && { position }),
        text,
        id,
      }));
      await maps.put({ ...SIX, roots: reordered });
      expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(SIX.roots));
      expect(await contents(database)).toEqual([]);
      expect((await maps.get('m1'))?.title).toBe(SIX.title);
      await maps.put(ONE);
      expect(await contents(database)).toEqual([{ roots: SIX.roots, nodeCount: 6 }]);
    });
  });

  it('stores none over a stored row of schema version 2', async () => {
    await withDatabase(async (database) => {
      await database.owner`insert into maps (owner_id, id, schema_version, map)
        values (${database.userId}, 'm1', 2, ${database.owner.json(SIX)})`;
      const maps = database.store.forUser(database.userId);
      await maps.put(ONE);
      expect(await contents(database)).toEqual([]);
      await maps.put(SIX);
      expect(await contents(database)).toEqual([{ roots: ONE.roots, nodeCount: 1 }]);
    });
  });

  it('stores one version of the roots before both of two concurrent changed saves', async () => {
    await withDatabase(async (database) => {
      await database.store.forUser(database.userId).put(ONE);
      let held!: () => void;
      let release!: () => void;
      const holding = new Promise<void>((resolve) => (held = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      const first = hooked(
        database.app,
        () => undefined,
        async () => {
          held();
          await released;
        },
      );
      const firstSave = new PostgresMapStore(first).forUser(database.userId).put(changed('first'));
      await holding;
      const secondSave = database.store.forUser(database.userId).put(SIX);
      await expect
        .poll(
          async () =>
            (
              await database.owner`select pid from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'`
            ).length,
        )
        .toBe(1);
      release();
      await Promise.all([firstSave, secondSave]);
      expect(await contents(database)).toEqual([{ roots: ONE.roots, nodeCount: 1 }]);
      expect(await database.store.forUser(database.userId).get('m1')).toEqual(SIX);
    });
  });

  it('keeps the newest 20 of a map, leaves another map alone and expires nothing by age', async () => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      for (const id of ['a', 'b', 'c']) await maps.put({ ...ONE, id });
      const a = await seed(database, 'a', 20, '11 minutes');
      const b = await seed(database, 'b', 20, '11 minutes');
      const c = await seed(database, 'c', 3, '90 days');
      await maps.put({ ...SIX, id: 'a' });
      await maps.put({ ...SIX, id: 'c' });
      const kept = (await versions(database, 'a')).map((row) => row.id);
      expect(kept).toHaveLength(20);
      expect(kept.slice(0, 19)).toEqual(a.slice(1));
      expect((await versions(database, 'b')).map((row) => row.id)).toEqual(b);
      expect((await versions(database, 'c')).map((row) => row.id).slice(0, 3)).toEqual(c);
      expect(await versions(database, 'c')).toHaveLength(4);
    });
  });
});

describe('PostgresMapStore lists the versions of a map', () => {
  const byIdDescending = (ids: string[]) =>
    [...ids].sort((a, b) => (BigInt(b) > BigInt(a) ? 1 : -1));

  it('lists newest first by id whatever the creation times, each as only id, createdAt and nodeCount', async () => {
    await withDatabase(async (database) => {
      await database.store.forUser(database.userId).put(ONE);
      const [lower = '', higher = ''] = await seed(database, 'm1', 2, '0 minutes');
      await database.owner`update map_versions
        set created_at = '2026-01-02T03:04:05.678Z' where id = ${lower}`;
      await database.owner`update map_versions
        set created_at = '2026-01-01T00:00:00.000Z' where id = ${higher}`;
      const listed = await database.store.versionsForUser(database.userId).list('m1');
      expect(listed).toStrictEqual([
        { id: higher, createdAt: '2026-01-01T00:00:00.000Z', nodeCount: 2 },
        { id: lower, createdAt: '2026-01-02T03:04:05.678Z', nodeCount: 1 },
      ]);
      for (const version of listed) expect(version.id).toMatch(/^[1-9]\d*$/);
    });
  });

  it('lists only the 20 highest ids of that map, even when more rows are stored', async () => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      for (const id of ['m1', 'm2']) await maps.put({ ...ONE, id });
      const stored = await seed(database, 'm1', 25, '0 minutes');
      await seed(database, 'm2', 3, '0 minutes');
      const listed = await database.store.versionsForUser(database.userId).list('m1');
      expect(listed.map((version) => version.id)).toEqual(byIdDescending(stored).slice(0, 20));
    });
  });

  it('lists none for a map without versions and for an unknown map', async () => {
    await withDatabase(async (database) => {
      await database.store.forUser(database.userId).put(ONE);
      const versions = database.store.versionsForUser(database.userId);
      expect(await versions.list('m1')).toEqual([]);
      expect(await versions.list('unknown')).toEqual([]);
    });
  });

  it("never lists another user's versions of the same map id", async () => {
    await withDatabase(async (database) => {
      const bob = randomUUID();
      await database.owner`insert into users (id, username, password_hash) values (${bob}, ${bob}, 'h')`;
      await database.store.forUser(database.userId).put(ONE);
      const alices = await seed(database, 'm1', 2, '0 minutes');
      expect(await database.store.versionsForUser(bob).list('m1')).toEqual([]);
      await database.store.forUser(bob).put(SIX);
      const [bobs = ''] = await seed({ ...database, userId: bob }, 'm1', 1, '0 minutes');
      const listed = await database.store.versionsForUser(bob).list('m1');
      expect(listed.map((version) => version.id)).toEqual([bobs]);
      expect((await versions(database)).map((row) => row.id)).toEqual(alices);
      const own = await database.store.versionsForUser(database.userId).list('m1');
      expect(own.map((version) => version.id)).toEqual(byIdDescending(alices));
    });
  });
});

describe('PUT /api/maps/{id} over the real store keeps its contract', () => {
  it('a refused save stores none; a versioning save answers 204 with no body', async () => {
    await withDatabase(async (database) => {
      mapsForUser.mockImplementation((id: string) => database.store.forUser(id));
      await database.store.forUser(database.userId).put(SIX);
      const refused = await save(database.userId, { schemaVersion: 2, map: ONE });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({ error: 'invalid-map' });
      expect(await contents(database)).toEqual([]);
      const saved = await save(database.userId, { schemaVersion: 1, map: ONE });
      expect(saved.status).toBe(204);
      expect(await saved.text()).toBe('');
      expect(await contents(database)).toEqual([{ roots: SIX.roots, nodeCount: 6 }]);
      expect(await database.store.forUser(database.userId).get('m1')).toEqual(ONE);
    });
  });

  it('a failing version insert leaves the map unchanged and the route answers 500', async () => {
    await withDatabase(async (database) => {
      mapsForUser.mockImplementation((id: string) => database.store.forUser(id));
      const maps = database.store.forUser(database.userId);
      await maps.put(SIX);
      await database.owner`create function refuse_version() returns trigger language plpgsql
        as $$ begin raise exception 'version refused'; end $$`;
      await database.owner`create trigger refuse_version before insert on map_versions
        for each row execute function refuse_version()`;
      try {
        await expect(maps.put({ ...ONE, title: 'Other' })).rejects.toMatchObject({
          code: 'P0001',
        });
        const response = await save(database.userId, { schemaVersion: 1, map: ONE });
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ error: 'internal' });
      } finally {
        await database.owner`drop trigger refuse_version on map_versions`;
      }
      expect(await maps.get('m1')).toEqual(SIX);
      expect(await contents(database)).toEqual([]);
    });
  });
});
