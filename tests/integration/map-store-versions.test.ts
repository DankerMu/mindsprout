import { randomUUID } from 'node:crypto';
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { setupDatabase } from '../../scripts/db-setup.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';
import { type MindMap, UnsupportedSchemaVersionError } from '../../src/contexts/account/acl/map';
import { PostgresChatHistoryStore } from '../../src/contexts/account/infrastructure/chat-history-store';
import { PostgresMapStore } from '../../src/contexts/account/infrastructure/map-store';
import { renameMap } from '../../src/contexts/map/application/rename-map';
import { mapOf, node } from '../support/map-domain';

const { requireUser, mapsForUser, versionsForUser } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
  versionsForUser: vi.fn(),
}));
// Only the session lookup and the composition root are replaced; the store is the real one.
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser,
  mapsForUser,
  versionsForUser,
}));

import { GET as listMaps } from '../../src/app/api/maps/route';
import { GET, PUT } from '../../src/app/api/maps/[id]/route';
import { POST as restore } from '../../src/app/api/maps/[id]/versions/[versionId]/restore/route';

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
// A floating root at (300, 200) with a collapsed, coloured child that carries a note.
const FLOATING = mapOf(
  node('p'),
  node('f', [node('c', [node('c1')], { collapsed: true, color: 'green', note: '备注' })], {
    position: { x: 300, y: 200 },
  }),
);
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

// Runs `before` and `after` around the repository statements, inside their transaction.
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

const lockWaits = async ({ owner }: Database) =>
  (
    await owner`select pid from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'`
  ).length;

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

async function saveAndRead({ store, userId }: Database, map: MindMap) {
  mapsForUser.mockImplementation((id: string) => store.forUser(id));
  expect((await save(userId, { schemaVersion: 1, map })).status).toBe(204);
  expect(await store.forUser(userId).get('m1')).toStrictEqual(map);
}

describe('PostgresMapStore stores the overwritten roots as a version on save', () => {
  it('keeps the full version window and its timestamps on layout and title edits', async () => {
    await withDatabase(async (database) => {
      const { userId, store } = database;
      const maps = store.forUser(userId);
      await maps.put(SIX);
      const renamed = { ...SIX, title: 'Renamed', updatedAt: '2026-11-05T10:01:00.000Z' };
      await saveAndRead(database, { ...renamed, layout: 'TB' });
      expect(await versions(database)).toEqual([]);

      const ids = await seed(database, 'm1', 20, '11 minutes');
      const history = store.versionsForUser(userId);
      const rows = await versions(database);
      const summaries = await history.list('m1');
      await saveAndRead(database, {
        ...renamed,
        layout: 'BOTH',
        updatedAt: '2026-11-05T10:02:00.000Z',
      });
      await saveAndRead(database, {
        ...renamed,
        layout: 'LR',
        title: 'Again',
        updatedAt: '2026-11-05T10:03:00.000Z',
      });
      expect(await versions(database)).toStrictEqual(rows);
      expect(await history.list('m1')).toStrictEqual(summaries);
      const mixed: MindMap = { ...ONE, layout: 'TB', updatedAt: '2026-11-05T10:04:00.000Z' };
      await saveAndRead(database, mixed);
      const kept = await versions(database);
      expect(kept).toHaveLength(20);
      expect(kept.slice(0, 19).map((row) => row.id)).toEqual(ids.slice(1));
      expect(kept.at(-1)).toMatchObject({ roots: SIX.roots, nodeCount: 6 });
      const newest = kept.at(-1)?.id ?? '';
      await aged(database, { [newest]: '1 minute' }).put({ ...FLOATING, layout: 'BOTH' });
      expect(await versions(database)).toStrictEqual(kept);
      await aged(database, { [newest]: '10 minutes' }).put(mixed);
      const next = await versions(database);
      expect(next).toHaveLength(20);
      expect(next.at(-1)).toMatchObject({ roots: FLOATING.roots, nodeCount: 4 });
    });
  });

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

  it('keeps both versions when only the lower id is old enough', async () => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      await maps.put(ONE);
      const [lower = '', higher = ''] = await seed(database, 'm1', 2, '0 minutes');
      await aged(database, { [lower]: '11 minutes', [higher]: '1 minute' }).put(SIX);
      expect((await versions(database)).map(({ id }) => id)).toEqual([lower, higher]);
      expect(await maps.get('m1')).toEqual(SIX);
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

  it.each([
    { name: 'existing map keeps only the original roots', existing: true, second: SIX, prior: ONE },
    {
      name: 'new map keeps the first roots',
      existing: false,
      second: SIX,
      prior: changed('first'),
    },
    {
      name: 'new map with identical roots stores no version',
      existing: false,
      second: { ...changed('first'), title: 'Renamed' },
      prior: undefined,
    },
  ])('serializes concurrent saves: $name', async ({ existing, second, prior }) => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      if (existing) await maps.put(ONE);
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
      await Promise.race([holding, firstSave]);
      const secondSave = maps.put(second);
      try {
        await expect.poll(() => lockWaits(database)).toBe(1);
      } finally {
        release();
        await Promise.all([firstSave, secondSave]);
      }
      expect(await contents(database)).toEqual(prior ? [{ roots: prior.roots, nodeCount: 1 }] : []);
      expect(await maps.get('m1')).toEqual(second);
    });
  });

  it.each(['put', 'restore'])(
    'allows a chat turn to commit while %s holds the map lock',
    async (write) => {
      await withDatabase(async ({ app, store, userId }) => {
        const maps = store.forUser(userId);
        await maps.put(ONE);
        await maps.put(SIX);
        const [version] = await store.versionsForUser(userId).list('m1');
        const chat = new PostgresChatHistoryStore(
          hooked(app, async (tx) => {
            // Fail on a conflicting foreign-key lock instead of waiting for the outer transaction.
            await tx`set local lock_timeout = '1s'`;
          }),
        ).forUser(userId);
        const writer = new PostgresMapStore(
          hooked(
            app,
            () => undefined,
            () =>
              chat.append('m1', {
                kind: 'turn',
                userText: 'question',
                assistantText: 'answer',
                status: 'completed',
                changes: { added: 0, updated: 0, deleted: 0, moved: 0 },
                inputTokens: null,
                estimatedTokens: null,
              }),
          ),
        );
        if (write === 'put') await writer.forUser(userId).put(ONE);
        else await writer.versionsForUser(userId).restore('m1', version?.id ?? '');
        expect((await maps.get('m1'))?.roots).toEqual(ONE.roots);
        expect((await chat.list('m1', {})).entries).toMatchObject([
          { kind: 'turn', userText: 'question', assistantText: 'answer', status: 'completed' },
        ]);
      });
    },
  );

  it("trims only this user's history when another owner has 20 versions of the same map id", async () => {
    await withDatabase(async (database) => {
      const bob = randomUUID();
      await database.owner`insert into users (id, username, password_hash) values (${bob}, ${bob}, 'h')`;
      const other = { ...database, userId: bob };
      await database.store.forUser(bob).put(FLOATING);
      await seed(other, 'm1', 20, '11 minutes');
      const untouched = await versions(other);
      expect(untouched).toHaveLength(20);
      const maps = database.store.forUser(database.userId);
      await maps.put(SIX);
      const ids = await seed(database, 'm1', 20, '11 minutes');
      await maps.put(ONE);
      const kept = await versions(database);
      expect(kept).toHaveLength(20);
      expect(kept.slice(0, 19).map(({ id }) => id)).toEqual(ids.slice(1));
      expect(kept.at(-1)).toMatchObject({ roots: SIX.roots, nodeCount: 6 });
      expect(await versions(other)).toEqual(untouched);
      expect(await database.store.forUser(bob).get('m1')).toEqual(FLOATING);
    });
  });

  it('rolls back the snapshot, trim and replacement together on a late save failure', async () => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      await maps.put(SIX);
      await seed(database, 'm1', 20, '11 minutes');
      const before = await versions(database);
      const failing = hooked(
        database.app,
        () => undefined,
        async (tx) => {
          const [saved] = await tx`select map from maps where id = 'm1'`;
          expect(saved?.map).toEqual(ONE);
          const rows = await tx`select id, roots from map_versions where map_id = 'm1' order by id`;
          expect(rows).toHaveLength(20);
          expect(rows[0]?.id).toBe(before[1]?.id);
          expect(rows.at(-1)?.roots).toEqual(SIX.roots);
          await tx`select 1 / 0`;
        },
      );
      await expect(
        new PostgresMapStore(failing).forUser(database.userId).put(ONE),
      ).rejects.toMatchObject({
        code: '22012',
      });
      expect(await versions(database)).toEqual(before);
      expect(await maps.get('m1')).toEqual(SIX);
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

describe('PostgresMapStore restores a version of a map', () => {
  const restorer = (database: Database, sql: Sql = database.app) =>
    new PostgresMapStore(sql).versionsForUser(database.userId);
  // Every row of both tables, compared before and after a restore that must change nothing.
  const everything = async ({ owner }: Database) => [
    ...(await owner`select owner_id, id, schema_version, map from maps order by owner_id, id`),
    ...(await owner`select * from map_versions order by id`),
  ];

  it.each([{}, { layout: 'BOTH' }] as const)(
    'keeps live layout %j through restore, GET and recency ordering under owner isolation',
    async (preference) => {
      await withDatabase(async (database) => {
        const { userId, store } = database;
        const maps = store.forUser(userId);
        const second = { ...ONE, id: 'm2', updatedAt: '2026-11-06T00:00:00.000Z' };
        await maps.put(SIX);
        await maps.put(second);
        await saveAndRead(database, {
          ...SIX,
          layout: 'TB',
          updatedAt: '2026-11-05T10:01:00.000Z',
        });
        expect(await versions(database)).toEqual([]);
        const current = { ...ONE, ...preference, updatedAt: '2026-11-05T10:02:00.000Z' };
        await saveAndRead(database, current);
        expect(await contents(database)).toEqual([{ roots: SIX.roots, nodeCount: 6 }]);
        const [stored] = await versions(database);
        const versionId = stored?.id ?? '';
        const renamed = { ...current, title: '新标题', updatedAt: '2026-11-05T10:03:00.000Z' };
        await renameMap(maps, 'm1', renamed.title, { now: () => new Date(renamed.updatedAt) });
        expect(await maps.get('m1')).toStrictEqual(renamed);
        expect((await maps.list()).map((m) => m.id)).toEqual(['m2', 'm1']);

        versionsForUser.mockImplementation((id: string) => store.versionsForUser(id));
        const url = 'http://localhost/api/maps/m1';
        const read = () => GET(new Request(url), { params: Promise.resolve({ id: 'm1' }) });
        const restoreVersion = () =>
          restore(
            new Request(url + '/versions/' + versionId + '/restore', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
            }),
            { params: Promise.resolve({ id: 'm1', versionId }) },
          );
        const bob = randomUUID();
        await database.owner`insert into users (id, username, password_hash) values (${bob}, ${bob}, 'h')`;
        requireUser.mockResolvedValue({ id: bob });
        expect((await read()).status).toBe(404);
        const other: MindMap = { ...FLOATING, layout: 'LR' };
        await saveAndRead({ ...database, userId: bob }, other);
        expect(await (await read()).json()).toStrictEqual({ schemaVersion: 1, map: other });
        expect(await maps.get('m1')).toStrictEqual(renamed);
        const before = await everything(database);
        expect((await restoreVersion()).status).toBe(404);
        expect(await everything(database)).toEqual(before);

        const invalid = await save(userId, { schemaVersion: 1, map: { ...SIX, layout: 'tb' } });
        expect(invalid.status).toBe(400);
        expect(await invalid.json()).toEqual({ error: 'invalid-map' });
        expect(await everything(database)).toEqual(before);
        requireUser.mockResolvedValue({ id: userId });
        const response = await restoreVersion();
        expect(response.status).toBe(200);
        // The restore snapshot and the updated map use the same database transaction clock.
        const [snapshot] = await store.versionsForUser(userId).list('m1');
        const clock = snapshot?.createdAt;
        const expected = { ...renamed, roots: SIX.roots, updatedAt: clock };
        const envelope = { schemaVersion: 1, map: expected };
        expect(await response.json()).toStrictEqual(envelope);
        const next = await read();
        expect(next.status).toBe(200);
        expect(await next.json()).toStrictEqual(envelope);
        const list = await listMaps(new Request('http://localhost/api/maps'));
        expect(list.status).toBe(200);
        expect(await list.json()).toStrictEqual([
          { id: 'm1', title: renamed.title, updatedAt: clock },
          { id: 'm2', title: second.title, updatedAt: second.updatedAt },
        ]);
        expect(await contents(database)).toEqual([
          { roots: SIX.roots, nodeCount: 6 },
          { roots: ONE.roots, nodeCount: 1 },
        ]);
        expect(await store.forUser(bob).get('m1')).toStrictEqual(other);
        expect(await store.versionsForUser(bob).list('m1')).toEqual([]);
      });
    },
  );
  // Holds the restore right after its map-row lock statement until `pause` settles; restore
  // issues only plain statements, so the transaction is replaced by a plain tag.
  const pausedAfterLock = (sql: Sql, pause: () => Promise<void>) => {
    const begin = (callback: (tx: TransactionSql) => Promise<unknown>) =>
      sql.begin(async (tx) => {
        const run = async (parts: TemplateStringsArray, ...values: never[]) => {
          const rows = await tx(parts, ...values);
          if (parts.join('?').includes('select schema_version from maps')) await pause();
          return rows;
        };
        return callback(run as unknown as TransactionSql);
      });
    return { begin } as unknown as Sql;
  };

  it('restores roots without loss, the overwritten roots of a save included', async () => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      await maps.put(FLOATING);
      await maps.put(SIX);
      const [stored = { id: '' }] = await versions(database);
      const restored = await restorer(database).restore('m1', stored.id);
      expect(restored?.roots).toEqual(FLOATING.roots);
      expect(await maps.get('m1')).toEqual(restored);
    });
  });

  it('stores the current roots whatever the newest version and can be taken back', async () => {
    await withDatabase(async (database) => {
      await database.store.forUser(database.userId).put(SIX);
      const [older = '', newer = ''] = await seed(database, 'm1', 2, '1 minute');
      expect((await restorer(database).restore('m1', older))?.roots).toEqual(ONE.roots);
      const listed = (await restorer(database).list('m1')).map((version) => version.id);
      expect(listed.slice(1)).toEqual([newer, older]);
      expect(await contents(database)).toContainEqual({ roots: SIX.roots, nodeCount: 6 });
      expect((await restorer(database).restore('m1', listed[0] ?? ''))?.roots).toEqual(SIX.roots);
      const [, , ofSix = { id: '' }] = await versions(database);
      expect((await restorer(database).restore('m1', ofSix.id))?.roots).toEqual(SIX.roots);
      expect((await contents(database)).slice(2)).toEqual([
        { roots: SIX.roots, nodeCount: 6 },
        { roots: ONE.roots, nodeCount: 1 },
        { roots: SIX.roots, nodeCount: 6 },
      ]);
    });
  });

  it("keeps the title and sets updatedAt to the server's time, listing the map first", async () => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      await maps.put({ ...ONE, title: '旧标题' });
      await maps.put({ ...SIX, title: '新标题' });
      await maps.put({ ...ONE, id: 'm2', updatedAt: '2026-11-06T00:00:00.000Z' });
      const [stored = { id: '' }] = await versions(database);
      let clock = '';
      const timed = hooked(database.app, async (tx) => {
        const [row] = await tx<[{ now: Date }]>`select now()`;
        clock = row.now.toISOString();
      });
      const restored = await restorer(database, timed).restore('m1', stored.id);
      expect(restored).toEqual({ ...SIX, title: '新标题', roots: ONE.roots, updatedAt: clock });
      expect(await maps.get('m1')).toEqual(restored);
      expect((await maps.list()).map((summary) => summary.id)).toEqual(['m1', 'm2']);
    });
  });

  it("restores nothing from a bad, unknown or foreign id, another user's map or schema 2", async () => {
    await withDatabase(async (database) => {
      const bob = randomUUID();
      await database.owner`insert into users (id, username, password_hash) values (${bob}, ${bob}, 'h')`;
      const maps = database.store.forUser(database.userId);
      for (const id of ['m1', 'm2']) await maps.put({ ...ONE, id });
      const [own = ''] = await seed(database, 'm1', 1, '0 minutes');
      const [foreign = ''] = await seed(database, 'm2', 1, '0 minutes');
      await database.owner`insert into maps (owner_id, id, schema_version, map)
        values (${database.userId}, 'm3', 2, ${database.owner.json({ ...SIX, id: 'm3' })})`;
      const [future = ''] = await seed(database, 'm3', 1, '0 minutes');
      await database.store.forUser(bob).put({ ...ONE, id: 'm2' });
      const before = await everything(database);
      const bobs = restorer({ ...database, userId: bob });
      expect([await bobs.restore('m1', own), await bobs.restore('m2', foreign)]).toEqual([
        undefined,
        undefined,
      ]);
      const bad = ['abc', '', '-1', '1.5', ' 1', '99999999999999999999999999'];
      for (const id of [foreign, '9223372036854775807', '9223372036854775808', ...bad])
        expect(await restorer(database).restore('m1', id)).toBeUndefined();
      expect(await restorer(database).restore('unknown', own)).toBeUndefined();
      for (const id of [future, 'abc', '9223372036854775807'])
        await expect(restorer(database).restore('m3', id)).rejects.toEqual(
          new UnsupportedSchemaVersionError(2, 1),
        );
      expect(await everything(database)).toEqual(before);
    });
  });

  it('restores the oldest of 20 and drops it; a failing step changes nothing', async () => {
    await withDatabase(async (database) => {
      await database.store.forUser(database.userId).put(SIX);
      const [oldest = '', ...rest] = await seed(database, 'm1', 20, '0 minutes');
      await database.owner`update map_versions
        set roots = ${database.owner.json(FLOATING.roots)} where id = ${oldest}`;
      expect((await restorer(database).restore('m1', oldest))?.roots).toEqual(FLOATING.roots);
      const kept = await versions(database);
      expect(kept.map((row) => row.id).slice(0, 19)).toEqual(rest);
      expect(kept.at(-1)).toMatchObject({ roots: SIX.roots, nodeCount: 6 });
      const before = await everything(database);
      await database.owner`create function refuse_map() returns trigger language plpgsql
        as $$ begin raise exception 'map refused'; end $$`;
      await database.owner`create trigger refuse_map before update on maps
        for each row execute function refuse_map()`;
      try {
        await expect(restorer(database).restore('m1', rest[0] ?? '')).rejects.toMatchObject({
          code: 'P0001',
        });
      } finally {
        await database.owner`drop trigger refuse_map on maps`;
      }
      expect(await everything(database)).toEqual(before);
    });
  });

  it('a save during a held restore waits and stores none, nor a changed save a minute later', async () => {
    await withDatabase(async (database) => {
      const maps = database.store.forUser(database.userId);
      await maps.put(ONE);
      await maps.put(SIX);
      const [stored = { id: '' }] = await versions(database);
      let held!: () => void;
      let release!: () => void;
      const holding = new Promise<void>((resolve) => (held = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      const paused = pausedAfterLock(database.app, async () => {
        held();
        await released;
      });
      const restoring = restorer(database, paused).restore('m1', stored.id);
      await holding;
      const saving = maps.put(changed('during'));
      try {
        await expect.poll(() => lockWaits(database)).toBe(1);
      } finally {
        release();
      }
      expect((await restoring)?.roots).toEqual(ONE.roots);
      await saving;
      expect(await maps.get('m1')).toEqual(changed('during'));
      const [, ofRestore = { id: '' }] = await versions(database);
      expect(await contents(database)).toEqual([
        { roots: ONE.roots, nodeCount: 1 },
        { roots: SIX.roots, nodeCount: 6 },
      ]);
      await aged(database, { [ofRestore.id]: '1 minute' }).put(changed('later'));
      expect(await contents(database)).toHaveLength(2);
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
