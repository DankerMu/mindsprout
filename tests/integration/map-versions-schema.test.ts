import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../scripts/db-migrate.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';

const OWNER_EXPRESSION =
  "(owner_id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)";

const ROOTS = [{ id: 'r', text: 'root', children: [{ id: 'c', text: 'child', children: [] }] }];

async function withVersionDatabase(run: (database: { owner: Sql; app: Sql }) => Promise<void>) {
  await withScratchDatabase(async ({ databaseUrl, migrationDatabaseUrl }) => {
    await migrateDatabase({
      migrationsDir: resolve('db/migrations'),
      databaseUrl: migrationDatabaseUrl,
    });
    const owner = postgres(migrationDatabaseUrl, { max: 1 });
    const app = postgres(databaseUrl, { max: 1 });
    try {
      await run({ owner, app });
    } finally {
      await Promise.all([app.end(), owner.end()]);
    }
  });
}

function asUser<T>(app: Sql, identity: string | undefined, run: (sql: TransactionSql) => T) {
  return app.begin(async (tx) => {
    if (identity !== undefined) await tx`select set_config('app.user_id', ${identity}, true)`;
    return run(tx);
  });
}

async function userWithMaps(owner: Sql, ...mapIds: string[]) {
  const id = randomUUID();
  await owner`insert into users (id, username, password_hash) values (${id}, ${id}, 'hash')`;
  for (const mapId of mapIds) {
    await owner`insert into maps (owner_id, id, schema_version, map)
      values (${id}, ${mapId}, 1, ${owner.json({ id: mapId })})`;
  }
  return id;
}

interface VersionRow {
  id: string;
  ownerId: string;
  mapId: string;
  roots: unknown;
  nodeCount: number;
}

function insertVersion(tx: TransactionSql, ownerId: string, mapId: string, nodeCount: number) {
  return tx<{ id: string }[]>`insert into map_versions (owner_id, map_id, roots, node_count)
    values (${ownerId}, ${mapId}, ${tx.json(ROOTS)}, ${nodeCount}) returning id`;
}

function allVersions(owner: Sql) {
  return owner<VersionRow[]>`select id, owner_id as "ownerId", map_id as "mapId", roots,
    node_count as "nodeCount" from map_versions order by id`;
}

describe('map_versions database boundary (migration 0007)', () => {
  it('persists the exact D7 columns, key, index, forced owner policy and grants', async () => {
    await withVersionDatabase(async ({ owner, app }) => {
      expect(
        await owner`select column_name, data_type, is_nullable, column_default, is_identity,
          identity_generation from information_schema.columns
          where table_schema = 'public' and table_name = 'map_versions'
          order by ordinal_position`.values(),
      ).toEqual([
        ['id', 'bigint', 'NO', null, 'YES', 'ALWAYS'],
        ['owner_id', 'uuid', 'NO', null, 'NO', null],
        ['map_id', 'text', 'NO', null, 'NO', null],
        ['roots', 'jsonb', 'NO', null, 'NO', null],
        ['node_count', 'integer', 'NO', null, 'NO', null],
        ['created_at', 'timestamp with time zone', 'NO', 'now()', 'NO', null],
      ]);
      expect(
        await owner`select conname, pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'map_versions'::regclass order by conname`.values(),
      ).toEqual([
        [
          'map_versions_owner_id_map_id_fkey',
          'FOREIGN KEY (owner_id, map_id) REFERENCES maps(owner_id, id) ON DELETE CASCADE',
        ],
        ['map_versions_pkey', 'PRIMARY KEY (id)'],
      ]);
      expect(
        await owner`select indexdef from pg_indexes
          where schemaname = 'public' and tablename = 'map_versions' order by indexname`.values(),
      ).toEqual([
        [
          'CREATE INDEX map_versions_owner_map_id_id ON public.map_versions USING btree (owner_id, map_id, id)',
        ],
        ['CREATE UNIQUE INDEX map_versions_pkey ON public.map_versions USING btree (id)'],
      ]);
      expect(
        await owner`select relrowsecurity, relforcerowsecurity,
          pg_get_userbyid(relowner) = 'mindsprout_app' as app_owned
          from pg_class where oid = 'map_versions'::regclass`.values(),
      ).toEqual([[true, true, false]]);
      expect(
        await owner`select polname, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)
          from pg_policy where polrelid = 'map_versions'::regclass`.values(),
      ).toEqual([['map_versions_owner', OWNER_EXPRESSION, OWNER_EXPRESSION]]);
      expect(
        await owner`select privilege_type from information_schema.role_table_grants
          where table_schema = 'public' and table_name = 'map_versions'
            and grantee = 'mindsprout_app' order by privilege_type`.values(),
      ).toEqual([['DELETE'], ['INSERT'], ['SELECT']]);
      expect(
        await owner`select has_sequence_privilege('mindsprout_app',
          pg_get_serial_sequence('public.map_versions', 'id'), 'USAGE, SELECT, UPDATE')`.values(),
      ).toEqual([[false]]);
      const alice = await userWithMaps(owner, 'M');
      const [row] = await asUser(app, alice, (tx) => insertVersion(tx, alice, 'M', 2));
      expect(await allVersions(owner)).toEqual([
        { id: row?.id, ownerId: alice, mapId: 'M', roots: ROOTS, nodeCount: 2 },
      ]);
      expect(
        await owner`select now() - created_at < interval '1 minute' as fresh
          from map_versions`.values(),
      ).toEqual([[true]]);
    });
  });

  it.each([undefined, ''])(
    'identity %s sees no rows and an insert is refused through RLS',
    async (identity) => {
      await withVersionDatabase(async ({ owner, app }) => {
        const alice = await userWithMaps(owner, 'M');
        // Seed as owner: a transaction-local set_config on the app backend leaves '' behind, not unset.
        await owner.begin((tx) => insertVersion(tx, alice, 'M', 2));
        const before = await allVersions(owner);
        await asUser(app, identity, async (tx) => {
          expect(await tx`select current_setting('app.user_id', true) is null as unset`).toEqual([
            { unset: identity === undefined },
          ]);
          expect(await tx`select * from map_versions`).toEqual([]);
        });
        const insertion = asUser(app, identity, (tx) => insertVersion(tx, alice, 'M', 2));
        await expect(insertion).rejects.toMatchObject({ code: '42501' });
        await expect(insertion).rejects.toThrow(/row-level security/);
        expect(await allVersions(owner)).toEqual(before);
      });
    },
  );

  it("bob lists only his own version of map M and alice's two stay unchanged", async () => {
    await withVersionDatabase(async ({ owner, app }) => {
      const alice = await userWithMaps(owner, 'M', 'alice-only');
      const bob = await userWithMaps(owner, 'M');
      await asUser(app, alice, async (tx) => {
        await insertVersion(tx, alice, 'M', 2);
        await insertVersion(tx, alice, 'M', 3);
      });
      const [bobRow] = await asUser(app, bob, (tx) => insertVersion(tx, bob, 'M', 4));
      const aliceRows = (await allVersions(owner)).filter((row) => row.ownerId === alice);
      expect(aliceRows.map((row) => row.nodeCount)).toEqual([2, 3]);
      await asUser(app, bob, async (tx) => {
        expect(await tx`select id, node_count from map_versions where map_id = 'M'`).toEqual([
          { id: bobRow?.id, node_count: 4 },
        ]);
        expect(await tx`delete from map_versions returning id`).toEqual([{ id: bobRow?.id }]);
      });
      expect(await allVersions(owner)).toEqual(aliceRows);
      const forged = asUser(app, bob, (tx) => insertVersion(tx, alice, 'M', 9));
      await expect(forged).rejects.toMatchObject({ code: '42501' });
      await expect(forged).rejects.toThrow(/row-level security/);
      const foreignMap = asUser(app, bob, (tx) => insertVersion(tx, bob, 'alice-only', 9));
      await expect(foreignMap).rejects.toMatchObject({
        code: '23503',
        constraint_name: 'map_versions_owner_id_map_id_fkey',
      });
      expect(await allVersions(owner)).toEqual(aliceRows);
    });
  });

  it('refuses an update of an own version for the application role and leaves it unchanged', async () => {
    await withVersionDatabase(async ({ owner, app }) => {
      const alice = await userWithMaps(owner, 'M');
      await asUser(app, alice, (tx) => insertVersion(tx, alice, 'M', 2));
      const before = await allVersions(owner);
      const update = asUser(app, alice, (tx) => tx`update map_versions set node_count = 0`);
      await expect(update).rejects.toMatchObject({ code: '42501' });
      await expect(update).rejects.toThrow('permission denied for table map_versions');
      expect(await allVersions(owner)).toEqual(before);
    });
  });

  it('deleting a map deletes its three versions; the map saved again under M has none', async () => {
    await withVersionDatabase(async ({ owner, app }) => {
      const alice = await userWithMaps(owner, 'M');
      const bob = await userWithMaps(owner, 'M');
      await asUser(app, alice, async (tx) => {
        for (const count of [1, 2, 3]) await insertVersion(tx, alice, 'M', count);
      });
      await asUser(app, bob, (tx) => insertVersion(tx, bob, 'M', 5));
      await asUser(app, alice, (tx) => tx`delete from maps where id = 'M'`);
      expect((await allVersions(owner)).map((row) => row.ownerId)).toEqual([bob]);
      await asUser(app, alice, async (tx) => {
        await tx`insert into maps (owner_id, id, schema_version, map)
          values (${alice}, 'M', 1, ${tx.json({ id: 'M' })})`;
        expect(await tx`select * from map_versions where map_id = 'M'`).toEqual([]);
      });
      expect(
        await owner`select count(*)::int as count from map_versions where owner_id = ${alice}`,
      ).toEqual([{ count: 0 }]);
      await owner`delete from users where id = ${bob}`;
      expect(await allVersions(owner)).toEqual([]);
    });
  });
});
