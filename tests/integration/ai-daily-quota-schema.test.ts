import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../scripts/db-migrate.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';
import { PostgresAiQuotaStore } from '../../src/contexts/account/infrastructure/ai-quota-store';

interface UsageRow {
  userId: string;
  day: string;
  mode: string;
  calls: number;
}

async function withUsageDatabase(
  run: (database: { owner: Sql; app: Sql; databaseUrl: string }) => Promise<void>,
) {
  await withScratchDatabase(async ({ databaseUrl, migrationDatabaseUrl }) => {
    await migrateDatabase({
      migrationsDir: resolve('db/migrations'),
      databaseUrl: migrationDatabaseUrl,
    });
    const owner = postgres(migrationDatabaseUrl, { max: 1 });
    const app = postgres(databaseUrl, { max: 1 });
    try {
      await run({ owner, app, databaseUrl });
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

describe('quota consumption', () => {
  const today = new Date('2026-12-06T12:00:00Z');
  const day = '2026-12-06';

  it('Last call of the day', async () => {
    await withUsageDatabase(async ({ owner, app }) => {
      const userId = await createUser(owner);
      await insertUsage(app, userId, day, 'generate', 2);
      const store = new PostgresAiQuotaStore(app);
      await expect(store.consumeAiQuota(userId, 'generate', 3, today)).resolves.toBe('counted');
      expect(await usageFor(app, userId)).toEqual([{ userId, day, mode: 'generate', calls: 3 }]);
    });
  });

  it.each([
    ['Over the limit', 3, 0, 'grow'],
    ['Modes share one limit', 2, 1, 'generate'],
  ] as const)('%s', async (_, generate, grow, mode) => {
    await withUsageDatabase(async ({ owner, app }) => {
      const userId = await createUser(owner);
      await insertUsage(app, userId, day, 'generate', generate);
      if (grow) await insertUsage(app, userId, day, 'grow', grow);
      const before = await usageFor(app, userId);
      const store = new PostgresAiQuotaStore(app);
      await expect(store.consumeAiQuota(userId, mode, 3, today)).resolves.toBe('exceeded');
      expect(await usageFor(app, userId)).toEqual(before);
    });
  });

  it('Concurrent last call', async () => {
    await withUsageDatabase(async ({ owner, app, databaseUrl }) => {
      const userId = await createUser(owner);
      await insertUsage(app, userId, day, 'generate', 2);
      const other = postgres(databaseUrl, { max: 1 });
      let results: Promise<PromiseSettledResult<string>[]> | undefined;
      try {
        const [[a], [b]] = await Promise.all([
          app<[{ pid: number }]>`select pg_backend_pid() as pid`,
          other<[{ pid: number }]>`select pg_backend_pid() as pid`,
        ]);
        expect(a.pid).not.toBe(b.pid);
        await owner.begin(async (holder) => {
          await holder`select pg_advisory_xact_lock(hashtext(${`ai_usage:${userId}`}))`;
          results = Promise.allSettled([
            new PostgresAiQuotaStore(app).consumeAiQuota(userId, 'generate', 3, today),
            new PostgresAiQuotaStore(other).consumeAiQuota(userId, 'grow', 3, today),
          ]);
          await expect
            .poll(
              async () => {
                const [row] = await holder<[{ waiters: number }]>`
              select count(distinct w.pid)::int as waiters from pg_locks w
              join pg_locks h using (locktype, database, classid, objid, objsubid)
              where h.pid = pg_backend_pid() and h.granted and h.locktype = 'advisory'
                and w.pid in (${a.pid}, ${b.pid}) and not w.granted`;
                return row.waiters;
              },
              { timeout: 4000 },
            )
            .toBe(2);
        });
        expect(await results).toEqual(
          expect.arrayContaining([
            { status: 'fulfilled', value: 'counted' },
            { status: 'fulfilled', value: 'exceeded' },
          ]),
        );
        const rows = await usageFor(app, userId);
        expect(rows.reduce((sum, row) => sum + row.calls, 0)).toBe(3);
      } finally {
        await results;
        await other.end();
      }
    });
  });

  it('Midnight in Shanghai', async () => {
    await withUsageDatabase(async ({ owner, app }) => {
      const userId = await createUser(owner);
      const store = new PostgresAiQuotaStore(app);
      await expect(
        store.consumeAiQuota(userId, 'grow', 1, new Date('2026-12-06T15:59Z')),
      ).resolves.toBe('counted');
      await expect(
        store.consumeAiQuota(userId, 'grow', 1, new Date('2026-12-06T16:00Z')),
      ).resolves.toBe('counted');
      expect(await usageFor(app, userId)).toEqual([
        { userId, day, mode: 'grow', calls: 1 },
        { userId, day: '2026-12-07', mode: 'grow', calls: 1 },
      ]);
    });
  });

  it('UTC midnight is not a boundary', async () => {
    await withUsageDatabase(async ({ owner, app }) => {
      const userId = await createUser(owner);
      const store = new PostgresAiQuotaStore(app);
      await expect(
        store.consumeAiQuota(userId, 'generate', 1, new Date('2026-12-06T23:59Z')),
      ).resolves.toBe('counted');
      await expect(
        store.consumeAiQuota(userId, 'grow', 1, new Date('2026-12-07T00:01Z')),
      ).resolves.toBe('exceeded');
      expect(await usageFor(app, userId)).toEqual([
        { userId, day: '2026-12-07', mode: 'generate', calls: 1 },
      ]);
    });
  });

  it('leaves another user’s persisted rows untouched', async () => {
    await withUsageDatabase(async ({ owner, app }) => {
      const alice = await createUser(owner);
      const bob = await createUser(owner);
      await insertUsage(app, alice, day, 'generate', 7);
      const store = new PostgresAiQuotaStore(app);
      await expect(store.consumeAiQuota(bob, 'generate', 1, today)).resolves.toBe('counted');
      expect(
        await owner`select user_id, day::text, mode, calls from ai_usage order by calls`,
      ).toEqual([
        { user_id: bob, day, mode: 'generate', calls: 1 },
        { user_id: alice, day, mode: 'generate', calls: 7 },
      ]);
    });
  });
});
