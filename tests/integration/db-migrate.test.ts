import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../scripts/db-migrate.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';
import { PostgresProviderSettingsStore } from '../../src/contexts/account/infrastructure/provider-settings-store';

const cli = resolve('scripts/db-migrate.mjs');

async function fixture(run: (root: string, directory: string) => Promise<void> | void) {
  const root = await mkdtemp(join(tmpdir(), 'mindsprout-migrations-'));
  const directory = join(root, 'db/migrations');
  await mkdir(directory, { recursive: true });
  try {
    await run(root, directory);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function command(root: string, databaseUrl: string) {
  return spawnSync(process.execPath, [cli], {
    cwd: root,
    env: { ...process.env, MIGRATION_DATABASE_URL: databaseUrl },
    encoding: 'utf8',
    timeout: 10_000,
  });
}

function undisclosed(output: string, databaseUrl: string) {
  const url = new URL(databaseUrl);
  for (const value of [databaseUrl, url.username, url.password]) {
    if (value) expect(output).not.toContain(decodeURIComponent(value));
  }
}

describe('ordered database migrations', () => {
  it('Fresh database: applies files in name order and records each timestamp; Re-run is a no-op', async () => {
    await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
      await fixture(async (root, migrationsDir) => {
        await writeFile(
          join(migrationsDir, '0002_second.sql'),
          "insert into migration_order values (2, 'second');",
        );
        await writeFile(
          join(migrationsDir, '0001_first.sql'),
          "create table migration_order (position int, label text); insert into migration_order values (1, 'first');",
        );
        await writeFile(join(migrationsDir, 'notes.sql'), 'invalid SQL ignored');
        await mkdir(join(migrationsDir, '0003_directory.sql'));
        await migrateDatabase({ migrationsDir, databaseUrl: migrationDatabaseUrl });
        const sql = postgres(migrationDatabaseUrl, { max: 1 });
        try {
          expect(await sql`select * from migration_order order by position`).toEqual([
            { position: 1, label: 'first' },
            { position: 2, label: 'second' },
          ]);
          const records = await sql<
            { name: string; appliedAt: Date }[]
          >`select name, applied_at as "appliedAt" from schema_migrations order by name`;
          expect(records.map((row) => row.name)).toEqual(['0001_first.sql', '0002_second.sql']);
          expect(records.every((row) => row.appliedAt instanceof Date)).toBe(true);
          // Any re-executed statement fails, independently of the metadata assertions.
          await writeFile(join(migrationsDir, '0001_first.sql'), 'invalid SQL must never execute');
          const result = command(root, migrationDatabaseUrl);
          expect(result.status).toBe(0);
          undisclosed(result.stdout + result.stderr, migrationDatabaseUrl);
          expect(
            await sql`select name, applied_at as "appliedAt" from schema_migrations order by name`,
          ).toEqual(records);
          expect(await sql`select count(*)::int as count from migration_order`).toEqual([
            { count: 2 },
          ]);
        } finally {
          await sql.end();
        }
      });
    });
  });

  it('Failing migration: rolls back every statement and its record, retains earlier files and stops before later files', async () => {
    await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
      await fixture(async (root, directory) => {
        await writeFile(join(directory, '0001_first.sql'), 'create table committed (id int);');
        await writeFile(
          join(directory, '0002_failure.sql'),
          "create table partial (id int); do $$ begin raise exception 'credential-marker'; end $$;",
        );
        await writeFile(join(directory, '0003_later.sql'), 'create table later (id int);');
        const result = command(root, migrationDatabaseUrl);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Migration failed');
        expect(result.stdout + result.stderr).not.toContain('credential-marker');
        undisclosed(result.stdout + result.stderr, migrationDatabaseUrl);
        const sql = postgres(migrationDatabaseUrl, { max: 1 });
        try {
          expect(
            await sql`select tablename from pg_tables where schemaname = 'public' order by tablename`,
          ).toEqual([{ tablename: 'committed' }, { tablename: 'schema_migrations' }]);
          expect(await sql`select name from schema_migrations`).toEqual([
            { name: '0001_first.sql' },
          ]);
        } finally {
          await sql.end();
        }
      });
    });
  });

  it('Actual 0002: rolls back its table, policy, grants and record while retaining 0001', async () => {
    await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
      await fixture(async (_root, directory) => {
        const first = '0001_accounts_and_maps.sql';
        const second = '0002_user_providers.sql';
        await copyFile(resolve('db/migrations', first), join(directory, first));
        const options = { migrationsDir: directory, databaseUrl: migrationDatabaseUrl };
        await migrateDatabase(options);
        const sql = postgres(migrationDatabaseUrl, { max: 1 });
        try {
          await sql
            .unsafe(
              `
            create function reject_0002_provider_record() returns trigger
            language plpgsql as $$
            begin
              if new.name = '0002_user_providers.sql' then
                raise exception 'reject 0002 provider record';
              end if;
              return new;
            end;
            $$;
            create trigger reject_0002_provider_record before insert on schema_migrations
            for each row execute function reject_0002_provider_record();
          `,
            )
            .simple();
          await copyFile(resolve('db/migrations', second), join(directory, second));
          await expect(migrateDatabase(options)).rejects.toMatchObject({ code: 'P0001' });
          expect(await sql`select name from schema_migrations order by name`).toEqual([
            { name: first },
          ]);
          expect(
            await sql`select to_regclass('public.users') as users,
              to_regclass('public.user_providers') as providers`,
          ).toEqual([{ users: 'users', providers: null }]);
          expect(
            await sql`select policyname from pg_policies where schemaname = 'public'
              and tablename = 'user_providers'`,
          ).toEqual([]);
          expect(
            await sql`select privilege_type from information_schema.role_table_grants
              where table_schema = 'public' and table_name = 'user_providers'
                and grantee = 'mindsprout_app'`,
          ).toEqual([]);
          await sql`drop trigger reject_0002_provider_record on schema_migrations`;
          await sql`drop function reject_0002_provider_record()`;
          await migrateDatabase(options);
          const records = await sql<
            { name: string; appliedAt: Date }[]
          >`select name, applied_at as "appliedAt" from schema_migrations order by applied_at, name`;
          expect(records.map((record) => record.name)).toEqual([first, second]);
          expect(records[0]?.appliedAt.getTime()).toBeLessThanOrEqual(
            records[1]?.appliedAt.getTime() ?? 0,
          );
          expect(await sql`select to_regclass('public.user_providers') as providers`).toEqual([
            { providers: 'user_providers' },
          ]);
          expect(
            await sql`select policyname from pg_policies where schemaname = 'public'
              and tablename = 'user_providers'`,
          ).toEqual([{ policyname: 'user_providers_owner' }]);
          expect(
            await sql`select privilege_type from information_schema.role_table_grants
              where table_schema = 'public' and table_name = 'user_providers'
                and grantee = 'mindsprout_app' order by privilege_type`,
          ).toEqual([
            { privilege_type: 'DELETE' },
            { privilege_type: 'INSERT' },
            { privilege_type: 'SELECT' },
            { privilege_type: 'UPDATE' },
          ]);
          await migrateDatabase(options);
          expect(
            await sql`select name, applied_at as "appliedAt" from schema_migrations order by applied_at, name`,
          ).toEqual(records);
        } finally {
          await sql.end();
        }
      });
    });
  });

  it('Actual 0003: rolls back its table, policy, grants and record while retaining 0001 and 0002', async () => {
    await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
      await fixture(async (_root, directory) => {
        const first = '0001_accounts_and_maps.sql';
        const second = '0002_user_providers.sql';
        const third = '0003_ai_usage.sql';
        await copyFile(resolve('db/migrations', first), join(directory, first));
        await copyFile(resolve('db/migrations', second), join(directory, second));
        const options = { migrationsDir: directory, databaseUrl: migrationDatabaseUrl };
        await migrateDatabase(options);
        const sql = postgres(migrationDatabaseUrl, { max: 1 });
        try {
          await sql
            .unsafe(
              `
            create function reject_0003_usage_record() returns trigger
            language plpgsql as $$
            begin
              if new.name = '0003_ai_usage.sql' then
                raise exception 'reject 0003 usage record';
              end if;
              return new;
            end;
            $$;
            create trigger reject_0003_usage_record before insert on schema_migrations
            for each row execute function reject_0003_usage_record();
          `,
            )
            .simple();
          await copyFile(resolve('db/migrations', third), join(directory, third));
          await expect(migrateDatabase(options)).rejects.toMatchObject({ code: 'P0001' });
          expect(await sql`select name from schema_migrations order by name`).toEqual([
            { name: first },
            { name: second },
          ]);
          expect(
            await sql`select to_regclass('public.users') as users,
              to_regclass('public.user_providers') as providers,
              to_regclass('public.ai_usage') as usage`,
          ).toEqual([{ users: 'users', providers: 'user_providers', usage: null }]);
          expect(
            await sql`select policyname from pg_policies where schemaname = 'public'
              and tablename = 'ai_usage'`,
          ).toEqual([]);
          expect(
            await sql`select privilege_type from information_schema.role_table_grants
              where table_schema = 'public' and table_name = 'ai_usage'
                and grantee = 'mindsprout_app'`,
          ).toEqual([]);
          await sql`drop trigger reject_0003_usage_record on schema_migrations`;
          await sql`drop function reject_0003_usage_record()`;
          await migrateDatabase(options);
          const records = await sql<
            { name: string; appliedAt: Date }[]
          >`select name, applied_at as "appliedAt" from schema_migrations order by applied_at, name`;
          expect(records.map((record) => record.name)).toEqual([first, second, third]);
          expect(records[0]?.appliedAt.getTime()).toBeLessThanOrEqual(
            records[1]?.appliedAt.getTime() ?? 0,
          );
          expect(records[1]?.appliedAt.getTime()).toBeLessThanOrEqual(
            records[2]?.appliedAt.getTime() ?? 0,
          );
          expect(await sql`select to_regclass('public.ai_usage') as usage`).toEqual([
            { usage: 'ai_usage' },
          ]);
          expect(
            await sql`select policyname from pg_policies where schemaname = 'public'
              and tablename = 'ai_usage'`,
          ).toEqual([{ policyname: 'ai_usage_owner' }]);
          expect(
            await sql`select privilege_type from information_schema.role_table_grants
              where table_schema = 'public' and table_name = 'ai_usage'
                and grantee = 'mindsprout_app' order by privilege_type`,
          ).toEqual([
            { privilege_type: 'INSERT' },
            { privilege_type: 'SELECT' },
            { privilege_type: 'UPDATE' },
          ]);
          await migrateDatabase(options);
          expect(
            await sql`select name, applied_at as "appliedAt" from schema_migrations order by applied_at, name`,
          ).toEqual(records);
        } finally {
          await sql.end();
        }
      });
    });
  });

  it('Actual 0005: rolls back its table, policy, grants and record while retaining 0001–0004', async () => {
    await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
      await fixture(async (_root, directory) => {
        const earlier = [
          '0001_accounts_and_maps.sql',
          '0002_user_providers.sql',
          '0003_ai_usage.sql',
          '0004_drop_ai_usage.sql',
        ];
        const fifth = '0005_chat_turns.sql';
        for (const name of earlier) {
          await copyFile(resolve('db/migrations', name), join(directory, name));
        }
        const options = { migrationsDir: directory, databaseUrl: migrationDatabaseUrl };
        await migrateDatabase(options);
        const sql = postgres(migrationDatabaseUrl, { max: 1 });
        const state = async () => ({
          records: await sql`select name from schema_migrations order by name`.values(),
          table: await sql`select to_regclass('public.chat_turns')::text`.values(),
          policies: await sql`select policyname from pg_policies where schemaname = 'public'
            and tablename = 'chat_turns'`.values(),
          grants: await sql`select privilege_type from information_schema.role_table_grants
            where table_schema = 'public' and table_name = 'chat_turns'
              and grantee = 'mindsprout_app' order by privilege_type`.values(),
        });
        try {
          await sql
            .unsafe(
              `
            create function reject_0005_chat_record() returns trigger
            language plpgsql as $$
            begin
              if new.name = '0005_chat_turns.sql' then
                raise exception 'reject 0005 chat record';
              end if;
              return new;
            end;
            $$;
            create trigger reject_0005_chat_record before insert on schema_migrations
            for each row execute function reject_0005_chat_record();
          `,
            )
            .simple();
          await copyFile(resolve('db/migrations', fifth), join(directory, fifth));
          await expect(migrateDatabase(options)).rejects.toMatchObject({ code: 'P0001' });
          expect(await state()).toEqual({
            records: earlier.map((name) => [name]),
            table: [[null]],
            policies: [],
            grants: [],
          });
          await sql`drop trigger reject_0005_chat_record on schema_migrations`;
          await sql`drop function reject_0005_chat_record()`;
          await migrateDatabase(options);
          expect(await state()).toEqual({
            records: [...earlier, fifth].map((name) => [name]),
            table: [['chat_turns']],
            policies: [['chat_turns_owner']],
            grants: [['DELETE'], ['INSERT'], ['SELECT']],
          });
          const records = await sql`select name, applied_at from schema_migrations order by name`;
          await migrateDatabase(options);
          expect(await sql`select name, applied_at from schema_migrations order by name`).toEqual(
            records,
          );
        } finally {
          await sql.end();
        }
      });
    });
  });

  it('Actual 0006: rolls back its column, check and record while retaining 0001–0005; existing rows read as absent', async () => {
    await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
      await fixture(async (_root, directory) => {
        const earlier = [
          '0001_accounts_and_maps.sql',
          '0002_user_providers.sql',
          '0003_ai_usage.sql',
          '0004_drop_ai_usage.sql',
          '0005_chat_turns.sql',
        ];
        const sixth = '0006_user_provider_context_tokens.sql';
        for (const name of earlier) {
          await copyFile(resolve('db/migrations', name), join(directory, name));
        }
        const options = { migrationsDir: directory, databaseUrl: migrationDatabaseUrl };
        await migrateDatabase(options);
        const sql = postgres(migrationDatabaseUrl, { max: 1 });
        const userId = randomUUID();
        const existing = {
          protocol: 'openai-compatible',
          baseUrl: 'https://provider.example.test/v1',
          encryptedKey: null,
          model: 'existing-model',
        } as const;
        const state = async () => ({
          records: await sql`select name from schema_migrations order by name`.values(),
          columns: await sql`select data_type, is_nullable, column_default
            from information_schema.columns where table_schema = 'public'
              and table_name = 'user_providers' and column_name = 'context_tokens'`.values(),
          constraints: await sql`select conname from pg_constraint
            where conrelid = 'user_providers'::regclass order by conname`.values(),
          models: await sql.begin(async (tx) => {
            await tx`select set_config('app.user_id', ${userId}, true)`;
            return tx`select model from user_providers`.values();
          }),
        });
        const constraints = [
          ['user_providers_check'],
          ['user_providers_pkey'],
          ['user_providers_protocol_check'],
          ['user_providers_user_id_fkey'],
        ];
        try {
          await sql`insert into users (id, username, password_hash) values (${userId}, ${userId}, 'hash')`;
          await sql.begin(async (tx) => {
            await tx`select set_config('app.user_id', ${userId}, true)`;
            await tx`insert into user_providers (user_id, protocol, base_url, model)
              values (${userId}, ${existing.protocol}, ${existing.baseUrl}, ${existing.model})`;
          });
          await sql
            .unsafe(
              `
            create function reject_0006_context_record() returns trigger
            language plpgsql as $$
            begin
              if new.name = '0006_user_provider_context_tokens.sql' then
                raise exception 'reject 0006 context record';
              end if;
              return new;
            end;
            $$;
            create trigger reject_0006_context_record before insert on schema_migrations
            for each row execute function reject_0006_context_record();
          `,
            )
            .simple();
          await copyFile(resolve('db/migrations', sixth), join(directory, sixth));
          await expect(migrateDatabase(options)).rejects.toMatchObject({ code: 'P0001' });
          expect(await state()).toEqual({
            records: earlier.map((name) => [name]),
            columns: [],
            constraints,
            models: [[existing.model]],
          });
          await sql`drop trigger reject_0006_context_record on schema_migrations`;
          await sql`drop function reject_0006_context_record()`;
          await migrateDatabase(options);
          expect(await state()).toEqual({
            records: [...earlier, sixth].map((name) => [name]),
            columns: [['integer', 'YES', null]],
            constraints: [
              constraints[0],
              ['user_providers_context_tokens_check'],
              ...constraints.slice(1),
            ],
            models: [[existing.model]],
          });
          const read = await new PostgresProviderSettingsStore(sql).forUser(userId).get();
          expect(read).toStrictEqual(existing);
          expect(read).not.toHaveProperty('contextTokens');
          const records = await sql`select name, applied_at from schema_migrations order by name`;
          await migrateDatabase(options);
          expect(await sql`select name, applied_at from schema_migrations order by name`).toEqual(
            records,
          );
        } finally {
          await sql.end();
        }
      });
    });
  });

  it('Actual 0007: rolls back its table, policy, grants and record while retaining 0001–0006 and existing maps', async () => {
    await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
      await fixture(async (_root, directory) => {
        const earlier = [
          '0001_accounts_and_maps.sql',
          '0002_user_providers.sql',
          '0003_ai_usage.sql',
          '0004_drop_ai_usage.sql',
          '0005_chat_turns.sql',
          '0006_user_provider_context_tokens.sql',
        ];
        const seventh = '0007_map_versions.sql';
        for (const name of earlier) {
          await copyFile(resolve('db/migrations', name), join(directory, name));
        }
        const options = { migrationsDir: directory, databaseUrl: migrationDatabaseUrl };
        await migrateDatabase(options);
        const sql = postgres(migrationDatabaseUrl, { max: 1 });
        const userId = randomUUID();
        const state = async () => ({
          records: await sql`select name from schema_migrations order by name`.values(),
          table: await sql`select to_regclass('public.map_versions')::text`.values(),
          policies: await sql`select policyname from pg_policies where schemaname = 'public'
            and tablename = 'map_versions'`.values(),
          grants: await sql`select privilege_type from information_schema.role_table_grants
            where table_schema = 'public' and table_name = 'map_versions'
              and grantee = 'mindsprout_app' order by privilege_type`.values(),
          maps: await sql`select owner_id, id, map from maps`.values(),
        });
        try {
          await sql`insert into users (id, username, password_hash) values (${userId}, ${userId}, 'hash')`;
          await sql`insert into maps (owner_id, id, schema_version, map)
            values (${userId}, 'M', 1, ${sql.json({ id: 'M', title: 'kept' })})`;
          const maps = [[userId, 'M', { id: 'M', title: 'kept' }]];
          await sql
            .unsafe(
              `
            create function reject_0007_version_record() returns trigger
            language plpgsql as $$
            begin
              if new.name = '0007_map_versions.sql' then
                raise exception 'reject 0007 version record';
              end if;
              return new;
            end;
            $$;
            create trigger reject_0007_version_record before insert on schema_migrations
            for each row execute function reject_0007_version_record();
          `,
            )
            .simple();
          await copyFile(resolve('db/migrations', seventh), join(directory, seventh));
          await expect(migrateDatabase(options)).rejects.toMatchObject({ code: 'P0001' });
          expect(await state()).toEqual({
            records: earlier.map((name) => [name]),
            table: [[null]],
            policies: [],
            grants: [],
            maps,
          });
          await sql`drop trigger reject_0007_version_record on schema_migrations`;
          await sql`drop function reject_0007_version_record()`;
          await migrateDatabase(options);
          expect(await state()).toEqual({
            records: [...earlier, seventh].map((name) => [name]),
            table: [['map_versions']],
            policies: [['map_versions_owner']],
            grants: [['DELETE'], ['INSERT'], ['SELECT']],
            maps,
          });
          const records = await sql`select name, applied_at from schema_migrations order by name`;
          await migrateDatabase(options);
          expect(await sql`select name, applied_at from schema_migrations order by name`).toEqual(
            records,
          );
        } finally {
          await sql.end();
        }
      });
    });
  });

  it.each(['missing', 'empty'])(
    '%s migration directory exits zero with only metadata',
    async (kind) => {
      await withScratchDatabase(async ({ migrationDatabaseUrl }) => {
        await fixture(async (root, directory) => {
          if (kind === 'missing') await rm(directory, { recursive: true });
          const result = command(root, migrationDatabaseUrl);
          expect(result.status).toBe(0);
          undisclosed(result.stdout + result.stderr, migrationDatabaseUrl);
          const sql = postgres(migrationDatabaseUrl, { max: 1 });
          try {
            expect(await sql`select tablename from pg_tables where schemaname = 'public'`).toEqual([
              { tablename: 'schema_migrations' },
            ]);
            expect(await sql`select * from schema_migrations`).toHaveLength(0);
          } finally {
            await sql.end();
          }
        });
      });
    },
  );

  it('CLI rejects missing and malformed owner URLs without disclosing values', async () => {
    await fixture((root) => {
      for (const value of ['', 'not-a-url-credential-marker']) {
        const result = command(root, value);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Migration failed');
        expect(result.stderr).not.toContain('credential-marker');
      }
    });
  });
});
