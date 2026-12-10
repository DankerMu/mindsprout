import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../scripts/db-migrate.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';

const OWNER_EXPRESSION =
  "(owner_id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)";

async function withChatDatabase(run: (database: { owner: Sql; app: Sql }) => Promise<void>) {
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

interface TurnRow {
  ownerId: string;
  mapId: string;
  kind: string;
  userText: string | null;
  assistantText: string;
  changes: unknown;
  status: string | null;
  inputTokens: number | null;
  estimatedTokens: number | null;
}

function insertTurn(tx: TransactionSql, ownerId: string, mapId: string, text: string) {
  return tx<{ id: string }[]>`insert into chat_turns
    (owner_id, map_id, kind, user_text, assistant_text, changes, status)
    values (${ownerId}, ${mapId}, 'turn', ${text}, ${`re ${text}`},
      ${tx.json({ added: 1, updated: 0, deleted: 0, moved: 0 })}, 'completed') returning id`;
}

function allTurns(owner: Sql) {
  return owner<TurnRow[]>`select owner_id as "ownerId", map_id as "mapId", kind,
    user_text as "userText", assistant_text as "assistantText", changes, status,
    input_tokens as "inputTokens", estimated_tokens as "estimatedTokens"
    from chat_turns order by id`;
}

describe('chat_turns database boundary (migration 0005)', () => {
  it('persists the exact D7 columns, constraints, index, forced owner policy and grants', async () => {
    await withChatDatabase(async ({ owner, app }) => {
      expect(
        await owner`select column_name, data_type, is_nullable, column_default, is_identity,
          identity_generation from information_schema.columns
          where table_schema = 'public' and table_name = 'chat_turns'
          order by ordinal_position`.values(),
      ).toEqual([
        ['id', 'bigint', 'NO', null, 'YES', 'ALWAYS'],
        ['owner_id', 'uuid', 'NO', null, 'NO', null],
        ['map_id', 'text', 'NO', null, 'NO', null],
        ['kind', 'text', 'NO', null, 'NO', null],
        ['user_text', 'text', 'YES', null, 'NO', null],
        ['assistant_text', 'text', 'NO', null, 'NO', null],
        ['changes', 'jsonb', 'YES', null, 'NO', null],
        ['status', 'text', 'YES', null, 'NO', null],
        ['input_tokens', 'integer', 'YES', null, 'NO', null],
        ['estimated_tokens', 'integer', 'YES', null, 'NO', null],
        ['created_at', 'timestamp with time zone', 'NO', 'now()', 'NO', null],
      ]);
      expect(
        await owner`select conname, pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'chat_turns'::regclass order by conname`.values(),
      ).toEqual([
        ['chat_turns_kind_check', "CHECK ((kind = ANY (ARRAY['turn'::text, 'summary'::text])))"],
        [
          'chat_turns_owner_id_map_id_fkey',
          'FOREIGN KEY (owner_id, map_id) REFERENCES maps(owner_id, id) ON DELETE CASCADE',
        ],
        ['chat_turns_pkey', 'PRIMARY KEY (id)'],
        [
          'chat_turns_status_check',
          "CHECK ((status = ANY (ARRAY['completed'::text, 'stopped'::text, 'failed'::text])))",
        ],
      ]);
      expect(
        await owner`select indexdef from pg_indexes
          where schemaname = 'public' and tablename = 'chat_turns' order by indexname`.values(),
      ).toEqual([
        [
          'CREATE INDEX chat_turns_owner_map_id_id ON public.chat_turns USING btree (owner_id, map_id, id)',
        ],
        ['CREATE UNIQUE INDEX chat_turns_pkey ON public.chat_turns USING btree (id)'],
      ]);
      expect(
        await owner`select relrowsecurity, relforcerowsecurity,
          pg_get_userbyid(relowner) = 'mindsprout_app' as app_owned
          from pg_class where oid = 'chat_turns'::regclass`.values(),
      ).toEqual([[true, true, false]]);
      expect(
        await owner`select polname, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)
          from pg_policy where polrelid = 'chat_turns'::regclass`.values(),
      ).toEqual([['chat_turns_owner', OWNER_EXPRESSION, OWNER_EXPRESSION]]);
      expect(
        await owner`select privilege_type from information_schema.role_table_grants
          where table_schema = 'public' and table_name = 'chat_turns'
            and grantee = 'mindsprout_app' order by privilege_type`.values(),
      ).toEqual([['DELETE'], ['INSERT'], ['SELECT']]);
      expect(
        await owner`select has_sequence_privilege('mindsprout_app',
          pg_get_serial_sequence('public.chat_turns', 'id'), 'USAGE, SELECT, UPDATE')`.values(),
      ).toEqual([[false]]);
      const alice = await userWithMaps(owner, 'M');
      await asUser(app, alice, async (tx) => {
        await tx`insert into chat_turns (owner_id, map_id, kind, assistant_text)
          values (${alice}, 'M', 'summary', 'summary text')`;
      });
      expect(await allTurns(owner)).toEqual([
        {
          ownerId: alice,
          mapId: 'M',
          kind: 'summary',
          userText: null,
          assistantText: 'summary text',
          changes: null,
          status: null,
          inputTokens: null,
          estimatedTokens: null,
        },
      ]);
    });
  });

  it.each([
    ['kind', 'chat_turns_kind_check', 'note', 'completed'],
    ['status', 'chat_turns_status_check', 'turn', 'aborted'],
  ])(
    'refuses an unknown %s with %s and stores no row',
    async (_column, constraint, kind, status) => {
      await withChatDatabase(async ({ owner, app }) => {
        const alice = await userWithMaps(owner, 'M');
        const insertion = asUser(app, alice, async (tx) => {
          await tx`insert into chat_turns (owner_id, map_id, kind, user_text, assistant_text, status)
          values (${alice}, 'M', ${kind}, 'q', 'a', ${status})`;
        });
        await expect(insertion).rejects.toMatchObject({
          code: '23514',
          constraint_name: constraint,
        });
        expect(await allTurns(owner)).toEqual([]);
      });
    },
  );

  it.each([undefined, ''])(
    'identity %s sees no rows and an insert is refused through RLS',
    async (identity) => {
      await withChatDatabase(async ({ owner, app }) => {
        const alice = await userWithMaps(owner, 'M');
        // Seed as owner: a transaction-local set_config on the app backend leaves '' behind, not unset.
        await owner.begin((tx) => insertTurn(tx, alice, 'M', 'first'));
        const before = await allTurns(owner);
        await asUser(app, identity, async (tx) => {
          expect(await tx`select current_setting('app.user_id', true) is null as unset`).toEqual([
            { unset: identity === undefined },
          ]);
          expect(await tx`select * from chat_turns`).toEqual([]);
        });
        const insertion = asUser(app, identity, (tx) => insertTurn(tx, alice, 'M', 'forged'));
        await expect(insertion).rejects.toMatchObject({ code: '42501' });
        await expect(insertion).rejects.toThrow(/row-level security/);
        expect(await allTurns(owner)).toEqual(before);
      });
    },
  );

  it("bob sees and deletes only his own rows of map M and cannot write into alice's", async () => {
    await withChatDatabase(async ({ owner, app }) => {
      const alice = await userWithMaps(owner, 'M', 'alice-only');
      const bob = await userWithMaps(owner, 'M');
      await asUser(app, alice, (tx) => insertTurn(tx, alice, 'M', 'alice'));
      const [bobRow] = await asUser(app, bob, (tx) => insertTurn(tx, bob, 'M', 'bob'));
      const aliceRows = (await allTurns(owner)).filter((row) => row.ownerId === alice);
      expect(aliceRows).toHaveLength(1);
      await asUser(app, bob, async (tx) => {
        expect(await tx`select id, user_text from chat_turns`).toEqual([
          { id: bobRow?.id, user_text: 'bob' },
        ]);
        expect(await tx`delete from chat_turns where map_id = 'M' returning id`).toEqual([
          { id: bobRow?.id },
        ]);
      });
      expect(await allTurns(owner)).toEqual(aliceRows);
      const forged = asUser(app, bob, (tx) => insertTurn(tx, alice, 'M', 'forged'));
      await expect(forged).rejects.toMatchObject({ code: '42501' });
      await expect(forged).rejects.toThrow(/row-level security/);
      const foreignMap = asUser(app, bob, (tx) => insertTurn(tx, bob, 'alice-only', 'x'));
      await expect(foreignMap).rejects.toMatchObject({
        code: '23503',
        constraint_name: 'chat_turns_owner_id_map_id_fkey',
      });
      expect(await allTurns(owner)).toEqual(aliceRows);
    });
  });

  it('refuses an update of an own row for the application role and leaves it unchanged', async () => {
    await withChatDatabase(async ({ owner, app }) => {
      const alice = await userWithMaps(owner, 'M');
      await asUser(app, alice, (tx) => insertTurn(tx, alice, 'M', 'kept'));
      const before = await allTurns(owner);
      const update = asUser(app, alice, (tx) => tx`update chat_turns set assistant_text = 'x'`);
      await expect(update).rejects.toMatchObject({ code: '42501' });
      await expect(update).rejects.toThrow('permission denied for table chat_turns');
      expect(await allTurns(owner)).toEqual(before);
    });
  });

  it('deleting a map or its user deletes its rows; a re-created map starts empty', async () => {
    await withChatDatabase(async ({ owner, app }) => {
      const alice = await userWithMaps(owner, 'M');
      const bob = await userWithMaps(owner, 'M');
      for (const id of [alice, bob]) {
        await asUser(app, id, async (tx) => {
          await insertTurn(tx, id, 'M', 'one');
          await insertTurn(tx, id, 'M', 'two');
        });
      }
      await asUser(app, alice, (tx) => tx`delete from maps where id = 'M'`);
      expect((await allTurns(owner)).map((row) => row.ownerId)).toEqual([bob, bob]);
      await asUser(app, alice, async (tx) => {
        await tx`insert into maps (owner_id, id, schema_version, map)
          values (${alice}, 'M', 1, ${tx.json({ id: 'M' })})`;
        expect(await tx`select * from chat_turns where map_id = 'M'`).toEqual([]);
      });
      await owner`delete from users where id = ${bob}`;
      expect(await allTurns(owner)).toEqual([]);
    });
  });
});
