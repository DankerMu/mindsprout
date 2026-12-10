import { randomUUID } from 'node:crypto';
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { setupDatabase } from '../../scripts/db-setup.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';
import { saveProviderSettings } from '../../src/contexts/account/application/provider-settings';
import type {
  ProviderSettings,
  ProviderSettingsRepository,
  ProviderSettingsView,
} from '../../src/contexts/account/domain/provider-settings';
import { PostgresProviderSettingsStore } from '../../src/contexts/account/infrastructure/provider-settings-store';
import { AesGcmSecretCipher } from '../../src/contexts/account/infrastructure/secret-cipher';

const OPENAI = {
  protocol: 'openai-compatible',
  baseUrl: 'https://provider.example.test/v1',
} as const;
const INITIAL_KEY = 'sk-test-fixture-only-initial';
const REPLACEMENT_KEY = 'sk-test-fixture-only-replacement';
const CIPHER = new AesGcmSecretCipher(new Uint8Array(32));
const FOR_UPDATE = /select protocol, base_url, encrypted_key, model, context_tokens .* for update/;

interface DatabaseContext {
  app: Sql;
  owner: Sql;
  databaseUrl: string;
}

async function withProviderDatabase(run: (context: DatabaseContext) => Promise<void>) {
  await withScratchDatabase(async ({ databaseUrl, migrationDatabaseUrl }) => {
    await setupDatabase({ databaseUrl: migrationDatabaseUrl });
    const app = postgres(databaseUrl, { max: 1 });
    const owner = postgres(migrationDatabaseUrl, { max: 1 });
    try {
      expect(await app`select current_user as name`).toEqual([{ name: 'mindsprout_app' }]);
      await run({ app, owner, databaseUrl });
    } finally {
      await Promise.all([app.end(), owner.end()]);
    }
  });
}

async function freshUser(owner: Sql): Promise<string> {
  const id = randomUUID();
  await owner`insert into users (id, username, password_hash) values (${id}, ${id}, 'fixture-hash')`;
  return id;
}

function settingsFor(sql: Sql, userId: string): ProviderSettingsRepository {
  return new PostgresProviderSettingsStore(sql).forUser(userId);
}

function save(
  userId: string,
  sql: Sql,
  input: { model: string; apiKey?: string; baseUrl?: string; protocol?: 'anthropic' },
) {
  return saveProviderSettings(
    userId,
    { ...OPENAI, ...input },
    { settings: settingsFor(sql, userId), cipher: CIPHER },
  );
}

async function expectNoPoolIdentity(sql: Sql): Promise<number> {
  const [row] = await sql<[{ identity: string | null; pid: number }]>`
    select current_setting('app.user_id', true) as identity, pg_backend_pid() as pid
  `;
  expect(row.identity === null || row.identity === '').toBe(true);
  return row.pid;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

interface Gate {
  client: Sql;
  reached: Promise<void>;
  release: () => void;
}

// Every statement still executes in Postgres; only completion of the matched statement is gated.
function barrier(sql: Sql, pattern: RegExp): Gate {
  const reached = deferred<undefined>();
  const released = deferred<undefined>();
  const query = (parts: TemplateStringsArray, ...values: (string | null)[]) =>
    sql(parts, ...values);
  const begin = (callback: (tx: TransactionSql) => Promise<unknown>) =>
    sql.begin(async (tx) => {
      const tagged = async (parts: TemplateStringsArray, ...values: (string | null)[]) => {
        const rows = await tx(parts, ...values);
        if (pattern.test(parts.join('?').replace(/\s+/g, ' ').trim())) {
          reached.resolve(undefined);
          await released.promise;
        }
        return rows;
      };
      return callback(tagged as unknown as TransactionSql);
    });
  return {
    client: Object.assign(query, { begin }) as unknown as Sql,
    reached: reached.promise,
    release: () => {
      released.resolve(undefined);
    },
  };
}

function completion(operation: Promise<unknown>) {
  const state = { settled: false };
  void operation.then(
    () => {
      state.settled = true;
    },
    () => {
      state.settled = true;
    },
  );
  return state;
}

async function beforeCompletion(reached: Promise<void>, operation: Promise<unknown>) {
  const timeout = deferred<never>();
  // This wall-clock deadline only aborts a broken real-DB schedule; SQL gates control all ordering.
  const timer = setTimeout(() => {
    timeout.reject(new Error('SQL gate was not reached before the deadlock deadline'));
  }, 5000);
  try {
    await Promise.race([
      reached,
      timeout.promise,
      operation.then(() => {
        throw new Error('Operation completed without reaching its SQL gate');
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function backend(sql: Sql): Promise<number> {
  const [row] = await sql<[{ pid: number }]>`select pg_backend_pid() as pid`;
  return row.pid;
}

async function observeAdvisoryWait(
  monitor: Sql,
  holder: number,
  contender: number,
  userId: string,
  operation: Promise<unknown>,
) {
  const [advisoryKey] = await monitor<[{ hash: number }]>`
    select hashtext(${'user_providers:' + userId}) as hash
  `;
  // hashtext is signed int4; the bigint advisory lock exposes unsigned oid halves in pg_locks.
  const classid = advisoryKey.hash < 0 ? 0xffff_ffff : 0;
  const objid = advisoryKey.hash >>> 0;
  const status = completion(operation);
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (status.settled) throw new Error('Contender completed instead of waiting for the holder');
    const rows = await monitor<{ query: string }[]>`
      select activity.query from pg_locks waiting
      join pg_stat_activity activity on activity.pid = waiting.pid
      join pg_locks held on held.pid = ${holder} and held.granted
        and held.locktype = waiting.locktype
        and held.classid = waiting.classid and held.objid = waiting.objid
        and held.objsubid = waiting.objsubid
      where waiting.pid = ${contender} and not waiting.granted
        and waiting.locktype = 'advisory' and activity.wait_event_type = 'Lock'
        and waiting.classid = ${classid} and waiting.objid = ${objid}
        and waiting.objsubid = 1
    `;
    if (rows.length > 0) {
      expect(rows[0]?.query).toMatch(/pg_advisory_xact_lock\(hashtext\(/);
      return;
    }
  }
  throw new Error('Contender did not wait on the namespaced advisory lock before the deadline');
}

interface RaceOperation<T> {
  gate: RegExp;
  run: (settings: ProviderSettingsRepository) => Promise<T>;
}

async function runRace<A, B>(
  databaseUrl: string,
  userId: string,
  first: RaceOperation<A>,
  second: RaceOperation<B>,
) {
  const firstSql = postgres(databaseUrl, { max: 1 });
  const secondSql = postgres(databaseUrl, { max: 1 });
  const observer = postgres(databaseUrl, { max: 1 });
  const firstGate = barrier(firstSql, first.gate);
  const secondGate = barrier(secondSql, second.gate);
  const pending: Promise<unknown>[] = [];
  try {
    const [holder, contender] = await Promise.all([backend(firstSql), backend(secondSql)]);
    const firstOperation = first.run(settingsFor(firstGate.client, userId));
    pending.push(firstOperation);
    const firstStatus = completion(firstOperation);
    await beforeCompletion(firstGate.reached, firstOperation);

    const secondOperation = second.run(settingsFor(secondGate.client, userId));
    pending.push(secondOperation);
    const secondStatus = completion(secondOperation);
    await observeAdvisoryWait(observer, holder, contender, userId, secondOperation);
    expect(firstStatus.settled).toBe(false);
    expect(secondStatus.settled).toBe(false);

    firstGate.release();
    const firstResult = await firstOperation;
    await beforeCompletion(secondGate.reached, secondOperation);
    expect(secondStatus.settled).toBe(false);
    const intermediate = await settingsFor(observer, userId).get();

    secondGate.release();
    const secondResult = await secondOperation;
    const final = await settingsFor(observer, userId).get();
    return { firstResult, secondResult, intermediate, final };
  } finally {
    firstGate.release();
    secondGate.release();
    await Promise.allSettled(pending);
    await Promise.all([firstSql.end(), secondSql.end(), observer.end()]);
  }
}

describe('PostgresProviderSettingsStore with real Postgres RLS', () => {
  it('saves, reads and clears twice while leaving no transaction identity on the pool', async () => {
    await withProviderDatabase(async ({ app, owner }) => {
      const userId = await freshUser(owner);
      const repository = settingsFor(app, userId);
      const record: ProviderSettings = {
        ...OPENAI,
        model: 'fixture-model',
        encryptedKey: CIPHER.encrypt(INITIAL_KEY, userId),
      };
      const pid = await expectNoPoolIdentity(app);

      await expect(
        repository.save((current) => {
          expect(current).toBeUndefined();
          return record;
        }),
      ).resolves.toEqual(record);
      expect(await expectNoPoolIdentity(app)).toBe(pid);
      await expect(repository.get()).resolves.toEqual(record);
      expect(await expectNoPoolIdentity(app)).toBe(pid);
      await repository.clear();
      await repository.clear();
      await expect(repository.get()).resolves.toBeUndefined();
      expect(await expectNoPoolIdentity(app)).toBe(pid);
    });
  });

  it('stores a context length through the store and a later application save replaces it with none', async () => {
    await withProviderDatabase(async ({ app, owner }) => {
      const userId = await freshUser(owner);
      const repository = settingsFor(app, userId);
      const record: ProviderSettings = {
        ...OPENAI,
        model: 'fixture-model',
        encryptedKey: null,
        contextTokens: 128000,
      };

      await expect(repository.save(() => record)).resolves.toStrictEqual(record);
      await expect(repository.get()).resolves.toStrictEqual(record);
      await save(userId, app, { model: 'replacement-model' });
      const replaced = await repository.get();
      expect(replaced).toStrictEqual({ ...OPENAI, model: 'replacement-model', encryptedKey: null });
      expect(replaced).not.toHaveProperty('contextTokens');
    });
  });

  it('isolates get, save and clear between users and rejects every no-identity SQL write', async () => {
    await withProviderDatabase(async ({ app, owner }) => {
      const aliceId = await freshUser(owner);
      const bobId = await freshUser(owner);
      const alice = settingsFor(app, aliceId);
      const bob = settingsFor(app, bobId);
      const aliceRecord: ProviderSettings = {
        ...OPENAI,
        model: 'alice-model',
        encryptedKey: 'alice-fixture-ciphertext',
      };
      const bobRecord: ProviderSettings = { ...OPENAI, model: 'bob-model', encryptedKey: null };
      await alice.save(() => aliceRecord);

      await expect(bob.get()).resolves.toBeUndefined();
      await bob.clear();
      await expect(alice.get()).resolves.toEqual(aliceRecord);
      await expect(
        bob.save((current) => {
          expect(current).toBeUndefined();
          return bobRecord;
        }),
      ).resolves.toEqual(bobRecord);
      await expect(alice.get()).resolves.toEqual(aliceRecord);
      await expect(bob.get()).resolves.toEqual(bobRecord);
      await bob.clear();
      await expect(bob.get()).resolves.toBeUndefined();
      await expect(alice.get()).resolves.toEqual(aliceRecord);

      await expectNoPoolIdentity(app);
      expect(await app`select * from user_providers`).toEqual([]);
      expect(await app`update user_providers set model = 'stolen' returning user_id`).toEqual([]);
      expect(await app`delete from user_providers returning user_id`).toEqual([]);
      await expect(app`
        insert into user_providers (user_id, protocol, base_url, model)
        values (${bobId}, 'openai-compatible', 'https://attacker.example.test', 'stolen')
      `).rejects.toMatchObject({ code: '42501' });
      await expect(alice.get()).resolves.toEqual(aliceRecord);
      await expect(bob.get()).resolves.toBeUndefined();
    });
  });

  it('stores only usable owner-bound ciphertext with no four-character plaintext substring', async () => {
    await withProviderDatabase(async ({ app, owner }) => {
      const userId = await freshUser(owner);
      const plaintext = 'sk-test-123-fixture-only';
      await expect(
        saveProviderSettings(
          userId,
          {
            protocol: 'anthropic',
            baseUrl: 'https://claude.example.test',
            model: 'claude-fixture',
            apiKey: plaintext,
          },
          { settings: settingsFor(app, userId), cipher: CIPHER },
        ),
      ).resolves.toEqual({
        protocol: 'anthropic',
        baseUrl: 'https://claude.example.test',
        model: 'claude-fixture',
        hasKey: true,
        contextTokens: null,
      });

      const [row] = await owner<[{ encryptedKey: string }]>`
        select encrypted_key as "encryptedKey" from user_providers where user_id = ${userId}
      `;
      for (let index = 0; index <= plaintext.length - 4; index += 1) {
        expect(row.encryptedKey.includes(plaintext.slice(index, index + 4))).toBe(false);
      }
      expect(CIPHER.decrypt(row.encryptedKey, userId)).toBe(plaintext);
      expect(() => CIPHER.decrypt(row.encryptedKey, randomUUID())).toThrow('secret-cipher-failed');
    });
  });

  it('rolls back a throwing mutation by identity and clears pooled identity', async () => {
    await withProviderDatabase(async ({ app, owner }) => {
      const userId = await freshUser(owner);
      const repository = settingsFor(app, userId);
      const original: ProviderSettings = {
        ...OPENAI,
        model: 'original-model',
        encryptedKey: 'original-fixture-ciphertext',
      };
      await repository.save(() => original);
      const failure = new Error('fixture mutation failure');
      const pid = await expectNoPoolIdentity(app);

      await expect(
        repository.save((current) => {
          expect(current).toEqual(original);
          throw failure;
        }),
      ).rejects.toBe(failure);
      await expect(repository.get()).resolves.toEqual(original);
      expect(await expectNoPoolIdentity(app)).toBe(pid);
    });
  });

  it('serializes model-only save before endpoint-drop without resurrecting stale ciphertext', async () => {
    await withProviderDatabase(async ({ app, owner, databaseUrl }) => {
      const userId = await freshUser(owner);
      await save(userId, app, { model: 'initial-model', apiKey: INITIAL_KEY });
      const initial = await settingsFor(app, userId).get();
      const race = await runRace(
        databaseUrl,
        userId,
        {
          gate: FOR_UPDATE,
          run: (settings) =>
            saveProviderSettings(
              userId,
              { ...OPENAI, model: 'model-a', apiKey: '' },
              { settings, cipher: CIPHER },
            ),
        },
        {
          gate: FOR_UPDATE,
          run: (settings) =>
            saveProviderSettings(
              userId,
              {
                ...OPENAI,
                baseUrl: 'https://endpoint-b.example.test/v1',
                model: 'endpoint-drop-b',
                apiKey: '',
              },
              { settings, cipher: CIPHER },
            ),
        },
      );

      expect(race.firstResult.hasKey).toBe(true);
      expect(race.intermediate).toEqual({ ...initial, model: 'model-a' });
      expect(race.final).toEqual({
        ...OPENAI,
        baseUrl: 'https://endpoint-b.example.test/v1',
        model: 'endpoint-drop-b',
        encryptedKey: null,
      });
    });
  });

  it('serializes a retaining Anthropic save before clear without resurrecting the row', async () => {
    await withProviderDatabase(async ({ app, owner, databaseUrl }) => {
      const userId = await freshUser(owner);
      const input = {
        protocol: 'anthropic' as const,
        baseUrl: 'https://claude.example.test',
        model: 'initial-anthropic',
        apiKey: INITIAL_KEY,
      };
      await saveProviderSettings(userId, input, {
        settings: settingsFor(app, userId),
        cipher: CIPHER,
      });
      const initial = await settingsFor(app, userId).get();
      const race = await runRace(
        databaseUrl,
        userId,
        {
          gate: FOR_UPDATE,
          run: (settings) =>
            saveProviderSettings(
              userId,
              { ...input, model: 'retaining-anthropic', apiKey: '' },
              { settings, cipher: CIPHER },
            ),
        },
        { gate: /delete from user_providers/, run: (settings) => settings.clear() },
      );

      expect(race.firstResult.hasKey).toBe(true);
      expect(race.intermediate).toEqual({ ...initial, model: 'retaining-anthropic' });
      expect(race.final).toBeUndefined();
      expect(race.secondResult).toBeUndefined();
    });
  });

  it('serializes blank retention before non-empty replacement and keeps only the newest key', async () => {
    await withProviderDatabase(async ({ app, owner, databaseUrl }) => {
      const userId = await freshUser(owner);
      await save(userId, app, { model: 'initial-model', apiKey: INITIAL_KEY });
      const initial = await settingsFor(app, userId).get();
      const race = await runRace(
        databaseUrl,
        userId,
        {
          gate: FOR_UPDATE,
          run: (settings) =>
            saveProviderSettings(
              userId,
              { ...OPENAI, model: 'blank-retain', apiKey: '' },
              { settings, cipher: CIPHER },
            ),
        },
        {
          gate: FOR_UPDATE,
          run: (settings) =>
            saveProviderSettings(
              userId,
              { ...OPENAI, model: 'replacement-model', apiKey: REPLACEMENT_KEY },
              { settings, cipher: CIPHER },
            ),
        },
      );

      expect(race.intermediate).toEqual({ ...initial, model: 'blank-retain' });
      expect(race.final?.model).toBe('replacement-model');
      expect(race.final?.encryptedKey).not.toBe(initial?.encryptedKey);
      expect(CIPHER.decrypt(race.final?.encryptedKey ?? '', userId)).toBe(REPLACEMENT_KEY);
    });
  });

  it.each(['keyed-first', 'blank-first'] as const)(
    'serializes empty-start keyed and blank saves (%s) without a keyless last overwrite',
    async (order) => {
      await withProviderDatabase(async ({ owner, databaseUrl }) => {
        const userId = await freshUser(owner);
        const keyed: RaceOperation<ProviderSettingsView> = {
          gate: FOR_UPDATE,
          run: (settings) =>
            saveProviderSettings(
              userId,
              { ...OPENAI, model: 'keyed-model-a', apiKey: INITIAL_KEY },
              { settings, cipher: CIPHER },
            ),
        };
        const blank: RaceOperation<ProviderSettingsView> = {
          gate: FOR_UPDATE,
          run: (settings) =>
            saveProviderSettings(
              userId,
              { ...OPENAI, model: 'blank-model-b', apiKey: '' },
              { settings, cipher: CIPHER },
            ),
        };
        const race = await runRace(
          databaseUrl,
          userId,
          order === 'keyed-first' ? keyed : blank,
          order === 'keyed-first' ? blank : keyed,
        );

        expect(race.intermediate?.model).toBe(
          order === 'keyed-first' ? 'keyed-model-a' : 'blank-model-b',
        );
        expect(race.intermediate?.encryptedKey !== null).toBe(order === 'keyed-first');
        expect(race.final?.model).toBe(order === 'keyed-first' ? 'blank-model-b' : 'keyed-model-a');
        expect(CIPHER.decrypt(race.final?.encryptedKey ?? '', userId)).toBe(INITIAL_KEY);
      });
    },
  );
});
