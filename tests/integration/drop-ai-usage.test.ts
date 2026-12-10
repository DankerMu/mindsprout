import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import postgres, { type Sql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../scripts/db-migrate.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';

const HISTORY = ['0001_accounts_and_maps.sql', '0002_user_providers.sql', '0003_ai_usage.sql'];
const DROP = '0004_drop_ai_usage.sql';

function usageTable(sql: Sql) {
  return sql`select to_regclass('public.ai_usage') as usage`;
}

function usagePolicies(sql: Sql) {
  return sql`select policyname from pg_policies
    where schemaname = 'public' and tablename = 'ai_usage'`;
}

function usageGrants(sql: Sql) {
  return sql`select privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'ai_usage' and grantee = 'mindsprout_app'
    order by privilege_type`;
}

describe('ai_usage is dropped by migration 0004', () => {
  it('Fresh database: the table is absent after migrating', async () => {
    await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
      await migrateDatabase({
        migrationsDir: resolve('db/migrations'),
        databaseUrl: migrationDatabaseUrl,
      });
      const sql = postgres(migrationDatabaseUrl, { max: 1 });
      try {
        expect(await usageTable(sql)).toEqual([{ usage: null }]);
        expect(await sql`select name from schema_migrations where name = ${DROP}`).toEqual([
          { name: DROP },
        ]);
      } finally {
        await sql.end();
      }
    });
  });

  it('Database that had ai_usage: 0004 drops the table with its rows, policy and grants', async () => {
    await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
      const directory = await mkdtemp(join(tmpdir(), 'mindsprout-migrations-'));
      const options = { migrationsDir: directory, databaseUrl: migrationDatabaseUrl };
      const sql = postgres(migrationDatabaseUrl, { max: 1 });
      try {
        for (const name of HISTORY) {
          await copyFile(resolve('db/migrations', name), join(directory, name));
        }
        await migrateDatabase(options);
        const userId = randomUUID();
        await sql`insert into users (id, username, password_hash) values (${userId}, ${userId}, 'hash')`;
        await sql`insert into ai_usage (user_id, day, mode, calls)
          values (${userId}, '2026-12-06', 'generate', 3)`;
        expect(await usageTable(sql)).toEqual([{ usage: 'ai_usage' }]);
        expect(await usagePolicies(sql)).toEqual([{ policyname: 'ai_usage_owner' }]);
        expect(await usageGrants(sql)).toEqual([
          { privilege_type: 'INSERT' },
          { privilege_type: 'SELECT' },
          { privilege_type: 'UPDATE' },
        ]);

        await copyFile(resolve('db/migrations', DROP), join(directory, DROP));
        await migrateDatabase(options);

        expect(await usageTable(sql)).toEqual([{ usage: null }]);
        expect(await usagePolicies(sql)).toEqual([]);
        expect(await usageGrants(sql)).toEqual([]);
        expect(await sql`select name from schema_migrations order by name`).toEqual(
          [...HISTORY, DROP].map((name) => ({ name })),
        );
        expect(await sql`select count(*)::int as count from users`).toEqual([{ count: 1 }]);
      } finally {
        await sql.end();
        await rm(directory, { recursive: true, force: true });
      }
    });
  });
});
