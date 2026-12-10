import type { Sql, TransactionSql } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import type { ProviderSettings, ProviderSettingsRepository } from '../domain/provider-settings';
import { PostgresProviderSettingsStore } from './provider-settings-store';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => {
    resolve = onResolve;
  });
  return { promise, resolve };
}

function database() {
  const query = vi.fn();
  const transaction = vi
    .fn<(parts: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>>()
    .mockResolvedValue([]);
  const begin = vi.fn(async (callback: (tx: TransactionSql) => Promise<unknown>) =>
    callback(transaction as unknown as TransactionSql),
  );
  return {
    sql: Object.assign(query, { begin }) as unknown as Sql,
    query,
    transaction,
    begin,
  };
}

function statement(call: [TemplateStringsArray, ...unknown[]] | undefined): string {
  if (!call) throw new Error('Expected a database statement');
  return call[0].join('?').replace(/\s+/g, ' ').trim();
}

const operations: [
  string,
  (repository: ProviderSettingsRepository) => Promise<unknown>,
  number[],
][] = [
  ['get', (repository) => repository.get(), [1]],
  [
    'save',
    (repository) =>
      repository.save(() => ({
        protocol: 'openai-compatible',
        baseUrl: 'https://provider.example.test/v1',
        encryptedKey: 'new-ciphertext',
        model: 'new-model',
      })),
    [1, 2, 3],
  ],
  ['clear', (repository) => repository.clear(), [1, 2]],
];

describe('PostgresProviderSettingsStore', () => {
  it.each([
    ['without a stored context length', null, {}],
    ['with a stored context length', 128000, { contextTokens: 128000 }],
  ] as const)(
    'gets only the bound user settings %s after awaiting transaction-local identity',
    async (_, contextTokens, expected) => {
      const db = database();
      const identity = deferred<unknown[]>();
      db.transaction.mockReturnValueOnce(identity.promise).mockResolvedValueOnce([
        {
          protocol: 'anthropic',
          base_url: 'https://claude.example.test',
          encrypted_key: 'owner-bound-ciphertext',
          model: 'claude-sonnet-fixture',
          context_tokens: contextTokens,
        },
      ]);
      const repository = new PostgresProviderSettingsStore(db.sql).forUser('alice');

      const pending = repository.get();
      expect(db.begin).toHaveBeenCalledTimes(1);
      expect(db.transaction).toHaveBeenCalledTimes(1);
      expect(statement(db.transaction.mock.calls[0])).toBe(
        "select set_config('app.user_id', ?, true)",
      );
      expect(db.transaction.mock.calls[0]?.slice(1)).toEqual(['alice']);

      identity.resolve([]);
      await expect(pending).resolves.toStrictEqual({
        protocol: 'anthropic',
        baseUrl: 'https://claude.example.test',
        encryptedKey: 'owner-bound-ciphertext',
        model: 'claude-sonnet-fixture',
        ...expected,
      });
      expect(statement(db.transaction.mock.calls[1])).toBe(
        'select protocol, base_url, encrypted_key, model, context_tokens from user_providers where user_id = ?',
      );
      expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['alice']);
      expect(db.transaction).toHaveBeenCalledTimes(2);
      expect(db.query).not.toHaveBeenCalled();

      await expect(repository.get()).resolves.toBeUndefined();
      expect(db.begin).toHaveBeenCalledTimes(2);
      expect(db.transaction).toHaveBeenCalledTimes(4);
    },
  );

  it.each(['save', 'clear'] as const)(
    '%s awaits transaction-local identity before locking or writing',
    async (operation) => {
      const db = database();
      const identity = deferred<unknown[]>();
      db.transaction.mockReturnValueOnce(identity.promise);
      if (operation === 'save') {
        db.transaction
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            {
              protocol: 'openai-compatible',
              base_url: 'https://provider.example.test/v1',
              encrypted_key: 'new-ciphertext',
              model: 'new-model',
              context_tokens: null,
            },
          ]);
      }
      const repository = new PostgresProviderSettingsStore(db.sql).forUser('alice');
      const pending =
        operation === 'save'
          ? repository.save(() => ({
              protocol: 'openai-compatible',
              baseUrl: 'https://provider.example.test/v1',
              encryptedKey: 'new-ciphertext',
              model: 'new-model',
            }))
          : repository.clear();

      expect(db.transaction).toHaveBeenCalledTimes(1);
      expect(statement(db.transaction.mock.calls[0])).toBe(
        "select set_config('app.user_id', ?, true)",
      );
      identity.resolve([]);
      await pending;
      expect(db.transaction).toHaveBeenCalledTimes(operation === 'save' ? 4 : 3);
      expect(db.query).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      name: 'replaces a stored context length with none',
      stored: 64000,
      current: { contextTokens: 64000 },
      requested: {},
      written: null,
      saved: {},
    },
    {
      name: 'writes a requested context length',
      stored: null,
      current: {},
      requested: { contextTokens: 128000 },
      written: 128000,
      saved: { contextTokens: 128000 },
    },
  ])(
    'locks, mutates and upserts one current record in order and returns the saved row ($name)',
    async ({ stored, current: currentExtra, requested, written, saved }) => {
      const db = database();
      db.transaction
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            protocol: 'openai-compatible',
            base_url: 'https://old.example.test/v1',
            encrypted_key: 'old-ciphertext',
            model: 'old-model',
            context_tokens: stored,
          },
        ])
        .mockResolvedValueOnce([
          {
            protocol: 'openai-compatible',
            base_url: 'https://new.example.test/v1',
            encrypted_key: null,
            model: 'actual-saved-model',
            context_tokens: written,
          },
        ]);
      const mutation = vi.fn((current: ProviderSettings | undefined): ProviderSettings => {
        expect(current).toStrictEqual({
          protocol: 'openai-compatible',
          baseUrl: 'https://old.example.test/v1',
          encryptedKey: 'old-ciphertext',
          model: 'old-model',
          ...currentExtra,
        });
        expect(db.transaction).toHaveBeenCalledTimes(3);
        return {
          protocol: 'openai-compatible',
          baseUrl: 'https://new.example.test/v1',
          encryptedKey: null,
          model: 'requested-model',
          ...requested,
        };
      });
      const repository = new PostgresProviderSettingsStore(db.sql).forUser('alice');

      await expect(repository.save(mutation)).resolves.toStrictEqual({
        protocol: 'openai-compatible',
        baseUrl: 'https://new.example.test/v1',
        encryptedKey: null,
        model: 'actual-saved-model',
        ...saved,
      });
      expect(mutation).toHaveBeenCalledTimes(1);
      expect(db.begin).toHaveBeenCalledTimes(1);
      expect(db.transaction).toHaveBeenCalledTimes(4);
      expect(statement(db.transaction.mock.calls[0])).toBe(
        "select set_config('app.user_id', ?, true)",
      );
      expect(statement(db.transaction.mock.calls[1])).toBe(
        'select pg_advisory_xact_lock(hashtext(?))',
      );
      expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['user_providers:alice']);
      expect(statement(db.transaction.mock.calls[2])).toBe(
        'select protocol, base_url, encrypted_key, model, context_tokens from user_providers where user_id = ? for update',
      );
      expect(db.transaction.mock.calls[2]?.slice(1)).toEqual(['alice']);
      expect(statement(db.transaction.mock.calls[3])).toBe(
        'insert into user_providers (user_id, protocol, base_url, encrypted_key, model, context_tokens) values (?, ?, ?, ?, ?, ?) on conflict (user_id) do update set protocol = excluded.protocol, base_url = excluded.base_url, encrypted_key = excluded.encrypted_key, model = excluded.model, context_tokens = excluded.context_tokens, updated_at = now() returning protocol, base_url, encrypted_key, model, context_tokens',
      );
      expect(db.transaction.mock.calls[3]?.slice(1)).toEqual([
        'alice',
        'openai-compatible',
        'https://new.example.test/v1',
        null,
        'requested-model',
        written,
      ]);
      expect(db.query).not.toHaveBeenCalled();
    },
  );

  it('clears idempotently under the same user lock without a read', async () => {
    const db = database();
    const repository = new PostgresProviderSettingsStore(db.sql).forUser('alice');

    await expect(repository.clear()).resolves.toBeUndefined();
    await expect(repository.clear()).resolves.toBeUndefined();

    expect(db.begin).toHaveBeenCalledTimes(2);
    expect(db.transaction).toHaveBeenCalledTimes(6);
    for (const offset of [0, 3]) {
      expect(statement(db.transaction.mock.calls[offset])).toBe(
        "select set_config('app.user_id', ?, true)",
      );
      expect(db.transaction.mock.calls[offset]?.slice(1)).toEqual(['alice']);
      expect(statement(db.transaction.mock.calls[offset + 1])).toBe(
        'select pg_advisory_xact_lock(hashtext(?))',
      );
      expect(db.transaction.mock.calls[offset + 1]?.slice(1)).toEqual(['user_providers:alice']);
      expect(statement(db.transaction.mock.calls[offset + 2])).toBe(
        'delete from user_providers where user_id = ?',
      );
      expect(db.transaction.mock.calls[offset + 2]?.slice(1)).toEqual(['alice']);
    }
    expect(db.query).not.toHaveBeenCalled();
  });

  it('passes an absent current record to one mutation and writes nothing when it throws', async () => {
    const db = database();
    const failure = new Error('application mutation rejected');
    const mutation = vi.fn((current: ProviderSettings | undefined): ProviderSettings => {
      expect(current).toBeUndefined();
      expect(db.transaction).toHaveBeenCalledTimes(3);
      throw failure;
    });

    await expect(
      new PostgresProviderSettingsStore(db.sql).forUser('alice').save(mutation),
    ).rejects.toBe(failure);
    expect(mutation).toHaveBeenCalledTimes(1);
    expect(db.transaction).toHaveBeenCalledTimes(3);
    expect(
      db.transaction.mock.calls.some((call) => statement(call).startsWith('insert into')),
    ).toBe(false);
  });

  it.each(operations)(
    '%s propagates identity and transaction failures by identity',
    async (_, run) => {
      const db = database();
      const repository = new PostgresProviderSettingsStore(db.sql).forUser('alice');
      const failure = new Error('database unavailable');

      db.transaction.mockRejectedValueOnce(failure);
      await expect(run(repository)).rejects.toBe(failure);
      expect(db.transaction).toHaveBeenCalledTimes(1);

      db.begin.mockRejectedValueOnce(failure);
      await expect(run(repository)).rejects.toBe(failure);
      expect(db.transaction).toHaveBeenCalledTimes(1);
      expect(db.query).not.toHaveBeenCalled();
    },
  );

  it.each(operations)(
    '%s propagates every later query failure by identity',
    async (_, run, indexes) => {
      for (const failAt of indexes) {
        const db = database();
        const repository = new PostgresProviderSettingsStore(db.sql).forUser('alice');
        const failure = new Error(`query ${String(failAt)} failed`);
        for (let index = 0; index < failAt; index += 1) db.transaction.mockResolvedValueOnce([]);
        db.transaction.mockRejectedValueOnce(failure);

        await expect(run(repository)).rejects.toBe(failure);
        expect(db.transaction).toHaveBeenCalledTimes(failAt + 1);
        expect(db.query).not.toHaveBeenCalled();
      }
    },
  );
});
