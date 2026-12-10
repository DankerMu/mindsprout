import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../scripts/db-migrate.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';

interface ProviderRow {
  userId: string;
  protocol: string;
  baseUrl: string;
  encryptedKey: string | null;
  model: string;
  updatedAt: Date;
}

async function withProviderDatabase(run: (database: { owner: Sql; app: Sql }) => Promise<void>) {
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

function providersFor(app: Sql, identity: string) {
  return app.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${identity}, true)`;
    return tx<ProviderRow[]>`select user_id as "userId", protocol, base_url as "baseUrl",
      encrypted_key as "encryptedKey", model, updated_at as "updatedAt"
      from user_providers order by user_id`;
  });
}

async function insertProvider(app: Sql, userId: string, protocol = 'anthropic') {
  await asUser(app, userId, async (tx) => {
    await tx`insert into user_providers (user_id, protocol, base_url, encrypted_key, model, updated_at)
      values (${userId}, ${protocol}, 'https://provider.example.test',
        ${protocol === 'anthropic' ? 'ciphertext' : null}, 'test-model', '2026-01-02T03:04:05Z')`;
  });
}

describe('provider settings database boundary', () => {
  it('persists the exact D2 schema, checks, keys, forced policy and application grants', async () => {
    await withProviderDatabase(async ({ owner, app }) => {
      expect(
        await owner`select ordinal_position as position, column_name as name, data_type as type,
          is_nullable as nullable, column_default as "default"
          from information_schema.columns
          where table_schema = 'public' and table_name = 'user_providers'
          order by ordinal_position`,
      ).toEqual([
        { position: 1, name: 'user_id', type: 'uuid', nullable: 'NO', default: null },
        { position: 2, name: 'protocol', type: 'text', nullable: 'NO', default: null },
        { position: 3, name: 'base_url', type: 'text', nullable: 'NO', default: null },
        { position: 4, name: 'encrypted_key', type: 'text', nullable: 'YES', default: null },
        { position: 5, name: 'model', type: 'text', nullable: 'NO', default: null },
        {
          position: 6,
          name: 'updated_at',
          type: 'timestamp with time zone',
          nullable: 'NO',
          default: 'now()',
        },
        { position: 7, name: 'context_tokens', type: 'integer', nullable: 'YES', default: null },
      ]);
      expect(
        await owner`select conname as name, contype as type, pg_get_constraintdef(oid) as definition
          from pg_constraint where conrelid = 'user_providers'::regclass order by conname`,
      ).toEqual([
        {
          name: 'user_providers_check',
          type: 'c',
          definition: "CHECK (((protocol <> 'anthropic'::text) OR (encrypted_key IS NOT NULL)))",
        },
        {
          name: 'user_providers_context_tokens_check',
          type: 'c',
          definition: 'CHECK (((context_tokens >= 1000) AND (context_tokens <= 10000000)))',
        },
        { name: 'user_providers_pkey', type: 'p', definition: 'PRIMARY KEY (user_id)' },
        {
          name: 'user_providers_protocol_check',
          type: 'c',
          definition:
            "CHECK ((protocol = ANY (ARRAY['anthropic'::text, 'openai-compatible'::text])))",
        },
        {
          name: 'user_providers_user_id_fkey',
          type: 'f',
          definition: 'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
        },
      ]);
      const security = await owner<{ enabled: boolean; forced: boolean; owner: string }[]>`
        select relrowsecurity as enabled, relforcerowsecurity as forced,
        pg_get_userbyid(relowner) as owner from pg_class where oid = 'user_providers'::regclass`;
      expect(security).toHaveLength(1);
      expect(security[0]?.enabled).toBe(true);
      expect(security[0]?.forced).toBe(true);
      expect(security[0]?.owner).not.toBe('mindsprout_app');
      expect(
        await owner`select polname as name, pg_get_expr(polqual, polrelid) as using,
          pg_get_expr(polwithcheck, polrelid) as check from pg_policy
          where polrelid = 'user_providers'::regclass`,
      ).toEqual([
        {
          name: 'user_providers_owner',
          using: "(user_id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)",
          check: "(user_id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)",
        },
      ]);
      expect(
        await owner`select privilege_type as privilege from information_schema.role_table_grants
          where table_schema = 'public' and table_name = 'user_providers'
            and grantee = 'mindsprout_app' order by privilege_type`,
      ).toEqual([
        { privilege: 'DELETE' },
        { privilege: 'INSERT' },
        { privilege: 'SELECT' },
        { privilege: 'UPDATE' },
      ]);
      expect(await app`select current_user as name`).toEqual([{ name: 'mindsprout_app' }]);
    });
  });

  it('rejects an invalid protocol and an Anthropic null key with check violations and no row', async () => {
    await withProviderDatabase(async ({ owner, app }) => {
      const id = await createUser(owner);
      for (const [protocol, constraint] of [
        ['unsupported', 'user_providers_protocol_check'],
        ['anthropic', 'user_providers_check'],
      ] as const) {
        const insertion = asUser(app, id, async (tx) => {
          await tx`insert into user_providers (user_id, protocol, base_url, encrypted_key, model)
            values (${id}, ${protocol}, 'https://provider.example.test', null, 'test-model')`;
        });
        await expect(insertion).rejects.toMatchObject({
          code: '23514',
          constraint_name: constraint,
        });
      }
      expect(await providersFor(app, id)).toHaveLength(0);
    });
  });

  it('accepts context lengths 1000, 10000000 and null and rejects 999, 10000001, 0 and -1', async () => {
    await withProviderDatabase(async ({ owner, app }) => {
      const id = await createUser(owner);
      const insert = (value: number | null) =>
        asUser(app, id, async (tx) => {
          await tx`insert into user_providers (user_id, protocol, base_url, model, context_tokens)
            values (${id}, 'openai-compatible', 'https://provider.example.test', 'test-model', ${value})`;
        });
      for (const value of [999, 10000001, 0, -1]) {
        await expect(insert(value)).rejects.toMatchObject({
          code: '23514',
          constraint_name: 'user_providers_context_tokens_check',
        });
      }
      expect(await providersFor(app, id)).toHaveLength(0);
      for (const value of [1000, 10000000, null]) {
        await insert(value);
        await asUser(app, id, async (tx) => {
          expect(
            await tx`delete from user_providers returning context_tokens as "contextTokens"`,
          ).toEqual([{ contextTokens: value }]);
        });
      }
    });
  });

  it.each([undefined, ''])(
    'identity %s hides rows, makes update/delete no-ops and rejects inserts through RLS',
    async (identity) => {
      await withProviderDatabase(async ({ owner, app }) => {
        const alice = await createUser(owner);
        const bob = await createUser(owner);
        await insertProvider(app, alice);
        const before = await providersFor(app, alice);
        await asUser(app, identity, async (tx) => {
          expect(await tx`select * from user_providers`).toHaveLength(0);
          expect(await tx`update user_providers set model = 'changed' returning user_id`).toEqual(
            [],
          );
          expect(await tx`delete from user_providers returning user_id`).toEqual([]);
        });
        const insertion = asUser(app, identity, async (tx) => {
          await tx`insert into user_providers (user_id, protocol, base_url, model)
            values (${bob}, 'openai-compatible', 'http://localhost:11434/v1', 'test-model')`;
        });
        await expect(insertion).rejects.toMatchObject({ code: '42501' });
        await expect(insertion).rejects.toThrow(/row-level security/);
        expect(await providersFor(app, alice)).toEqual(before);
        expect(await providersFor(app, bob)).toHaveLength(0);
      });
    },
  );

  it("another user's row is invisible and cannot be inserted, changed or deleted", async () => {
    await withProviderDatabase(async ({ owner, app }) => {
      const alice = await createUser(owner);
      const bob = await createUser(owner);
      await insertProvider(app, alice);
      const before = await providersFor(app, alice);
      expect(before).toEqual([
        {
          userId: alice,
          protocol: 'anthropic',
          baseUrl: 'https://provider.example.test',
          encryptedKey: 'ciphertext',
          model: 'test-model',
          updatedAt: new Date('2026-01-02T03:04:05Z'),
        },
      ]);
      await asUser(app, bob, async (tx) => {
        expect(await tx`select * from user_providers`).toHaveLength(0);
        expect(
          await tx`update user_providers set model = 'stolen' where user_id = ${alice} returning user_id`,
        ).toEqual([]);
        expect(
          await tx`delete from user_providers where user_id = ${alice} returning user_id`,
        ).toEqual([]);
      });
      const insertion = asUser(app, bob, async (tx) => {
        await tx`insert into user_providers (user_id, protocol, base_url, encrypted_key, model)
          values (${alice}, 'anthropic', 'https://attacker.example.test', 'stolen', 'stolen')`;
      });
      await expect(insertion).rejects.toMatchObject({ code: '42501' });
      await expect(insertion).rejects.toThrow(/row-level security/);
      expect(await providersFor(app, alice)).toEqual(before);
    });
  });

  it("deleting a user cascades only that user's provider, session and map rows", async () => {
    await withProviderDatabase(async ({ owner, app }) => {
      const alice = await createUser(owner);
      const bob = await createUser(owner);
      for (const id of [alice, bob]) {
        await insertProvider(app, id, id === alice ? 'anthropic' : 'openai-compatible');
        await asUser(app, id, async (tx) => {
          await tx`insert into sessions (token_hash, user_id, expires_at)
            values (${`session-${id}`}, ${id}, '2027-01-01T00:00:00Z')`;
          await tx`insert into maps (owner_id, id, schema_version, map)
            values (${id}, 'shared', 1, ${tx.json({ id: 'shared', title: id, updatedAt: '2026-01-01' })})`;
        });
      }
      const bobProviders = await providersFor(app, bob);
      await owner`delete from users where id = ${alice}`;
      expect(await providersFor(app, alice)).toHaveLength(0);
      expect(await providersFor(app, bob)).toEqual(bobProviders);
      expect(await owner`select user_id from sessions order by user_id`).toEqual([
        { user_id: bob },
      ]);
      for (const [id, count] of [
        [alice, 0],
        [bob, 1],
      ] as const) {
        await asUser(app, id, async (tx) => {
          expect(await tx`select id from maps`).toHaveLength(count);
        });
      }
    });
  });
});
