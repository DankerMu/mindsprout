import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../scripts/db-migrate.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';

interface UsageRow {
  userId: string;
  day: string;
  mode: string;
  calls: number;
}

async function withUsageDatabase(run: (database: { owner: Sql; app: Sql }) => Promise<void>) {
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

async function createUser(owner: Sql) {
  const id = randomUUID();
  await owner`insert into users (id, username, password_hash) values (${id}, ${id}, 'hash')`;
  return id;
}

async function asUser(
  app: Sql,
  identity: string | undefined,
  run: (sql: TransactionSql) => Promise<void>,
) {
  await app.begin(async (tx) => {
    if (identity !== undefined) await tx`select set_config('app.user_id', ${identity}, true)`;
    await run(tx);
  });
}

function usageFor(app: Sql, identity: string) {
  return app.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${identity}, true)`;
    return tx<UsageRow[]>`select user_id as "userId", day::text as day, mode, calls
      from ai_usage order by day, mode`;
  });
}

async function insertUsage(
  app: Sql,
  userId: string,
  day = '2026-12-06',
  mode = 'generate',
  calls = 1,
) {
  await asUser(app, userId, async (tx) => {
    await tx`insert into ai_usage (user_id, day, mode, calls)
      values (${userId}, ${day}, ${mode}, ${calls})`;
  });
}

describe('ai-daily-quota', () => {
  it('Schema', async () => {
    await withUsageDatabase(async ({ owner }) => {
      expect(
        await owner`select ordinal_position as position, column_name as name, data_type as type,
          is_nullable as nullable, column_default as "default"
          from information_schema.columns
          where table_schema = 'public' and table_name = 'ai_usage'
          order by ordinal_position`,
      ).toEqual([
        { position: 1, name: 'user_id', type: 'uuid', nullable: 'NO', default: null },
        { position: 2, name: 'day', type: 'date', nullable: 'NO', default: null },
        { position: 3, name: 'mode', type: 'text', nullable: 'NO', default: null },
        { position: 4, name: 'calls', type: 'integer', nullable: 'NO', default: null },
      ]);
      expect(
        await owner`select conname as name, contype as type, pg_get_constraintdef(oid) as definition
          from pg_constraint where conrelid = 'ai_usage'::regclass order by conname`,
      ).toEqual([
        { name: 'ai_usage_calls_check', type: 'c', definition: 'CHECK ((calls > 0))' },
        {
          name: 'ai_usage_mode_check',
          type: 'c',
          definition: "CHECK ((mode = ANY (ARRAY['generate'::text, 'grow'::text])))",
        },
        {
          name: 'ai_usage_pkey',
          type: 'p',
          definition: 'PRIMARY KEY (user_id, day, mode)',
        },
        {
          name: 'ai_usage_user_id_fkey',
          type: 'f',
          definition: 'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
        },
      ]);
      expect(
        await owner`select relrowsecurity as enabled, relforcerowsecurity as forced
          from pg_class where oid = 'ai_usage'::regclass`,
      ).toEqual([{ enabled: true, forced: true }]);
      expect(
        await owner`select polname as name, pg_get_expr(polqual, polrelid) as using,
          pg_get_expr(polwithcheck, polrelid) as check from pg_policy
          where polrelid = 'ai_usage'::regclass`,
      ).toEqual([
        {
          name: 'ai_usage_owner',
          using: "(user_id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)",
          check: "(user_id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)",
        },
      ]);
    });
  });

  it('Isolation', async () => {
    await withUsageDatabase(async ({ owner, app }) => {
      const alice = await createUser(owner);
      const bob = await createUser(owner);
      await insertUsage(app, alice, '2026-12-06', 'generate', 2);
      const before = await usageFor(app, alice);
      await asUser(app, bob, async (tx) => {
        expect(await tx`select * from ai_usage`).toHaveLength(0);
        expect(
          await tx`update ai_usage set calls = 99 where user_id = ${alice} returning user_id`,
        ).toEqual([]);
      });
      const insertion = asUser(app, bob, async (tx) => {
        await tx`insert into ai_usage (user_id, day, mode, calls)
          values (${alice}, '2026-12-06', 'grow', 1)`;
      });
      await expect(insertion).rejects.toMatchObject({ code: '42501' });
      await expect(insertion).rejects.toThrow(/row-level security/);
      expect(await usageFor(app, alice)).toEqual(before);
      expect(await usageFor(app, bob)).toHaveLength(0);
    });
  });

  it.each([undefined, ''])('Missing identity (%s)', async (identity) => {
    await withUsageDatabase(async ({ owner, app }) => {
      const alice = await createUser(owner);
      const bob = await createUser(owner);
      await insertUsage(app, alice);
      const before = await usageFor(app, alice);
      await asUser(app, identity, async (tx) => {
        expect(await tx`select * from ai_usage`).toHaveLength(0);
        expect(await tx`update ai_usage set calls = 99 returning user_id`).toEqual([]);
      });
      const insertion = asUser(app, identity, async (tx) => {
        await tx`insert into ai_usage (user_id, day, mode, calls)
          values (${bob}, '2026-12-06', 'generate', 1)`;
      });
      await expect(insertion).rejects.toMatchObject({ code: '42501' });
      await expect(insertion).rejects.toThrow(/row-level security/);
      expect(await usageFor(app, alice)).toEqual(before);
      expect(await usageFor(app, bob)).toHaveLength(0);
    });
  });

  it('Grants', async () => {
    await withUsageDatabase(async ({ owner, app }) => {
      const alice = await createUser(owner);
      await insertUsage(app, alice);
      const security = await owner<{ owner: string }[]>`
        select pg_get_userbyid(relowner) as owner from pg_class where oid = 'ai_usage'::regclass`;
      expect(security).toHaveLength(1);
      expect(security[0]?.owner).not.toBe('mindsprout_app');
      expect(
        await owner`select privilege_type as privilege from information_schema.role_table_grants
          where table_schema = 'public' and table_name = 'ai_usage'
            and grantee = 'mindsprout_app' order by privilege_type`,
      ).toEqual([{ privilege: 'INSERT' }, { privilege: 'SELECT' }, { privilege: 'UPDATE' }]);
      expect(await app`select current_user as name`).toEqual([{ name: 'mindsprout_app' }]);
      const deletion = asUser(app, alice, async (tx) => {
        await tx`delete from ai_usage where user_id = ${alice}`;
      });
      await expect(deletion).rejects.toMatchObject({ code: '42501' });
      await expect(deletion).rejects.toThrow(/permission denied for table ai_usage/);
      await expect(insertUsage(app, alice)).rejects.toMatchObject({
        code: '23505',
        constraint_name: 'ai_usage_pkey',
      });
      expect(await usageFor(app, alice)).toEqual([
        { userId: alice, day: '2026-12-06', mode: 'generate', calls: 1 },
      ]);
    });
  });

  it('User deletion cascades', async () => {
    await withUsageDatabase(async ({ owner, app }) => {
      const alice = await createUser(owner);
      const bob = await createUser(owner);
      await insertUsage(app, alice, '2026-12-06', 'generate', 2);
      await insertUsage(app, alice, '2026-12-06', 'grow', 3);
      await insertUsage(app, alice, '2026-12-05', 'generate', 4);
      await insertUsage(app, bob, '2026-12-06', 'generate', 5);
      await insertUsage(app, bob, '2026-12-06', 'grow', 6);
      const bobBefore = await usageFor(app, bob);
      expect(await usageFor(app, alice)).toHaveLength(3);
      await owner`delete from users where id = ${alice}`;
      expect(await usageFor(app, alice)).toHaveLength(0);
      expect(await usageFor(app, bob)).toEqual(bobBefore);
    });
  });

  it('Invalid rows', async () => {
    await withUsageDatabase(async ({ owner, app }) => {
      const alice = await createUser(owner);
      for (const [mode, calls, constraint] of [
        ['generate', 0, 'ai_usage_calls_check'],
        ['summarize', 1, 'ai_usage_mode_check'],
      ] as const) {
        await expect(insertUsage(app, alice, '2026-12-06', mode, calls)).rejects.toMatchObject({
          code: '23514',
          constraint_name: constraint,
        });
      }
      expect(await usageFor(app, alice)).toHaveLength(0);
    });
  });
});
