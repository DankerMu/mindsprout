import type { Sql, TransactionSql } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import { PostgresAiQuotaStore } from './ai-quota-store';

const at = new Date('2026-12-06T15:59:59Z');
const day = "(?::timestamptz at time zone 'Asia/Shanghai')::date";

function database() {
  const query = vi.fn();
  const tx = vi.fn<(parts: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>>();
  const begin = vi.fn((run: (sql: TransactionSql) => Promise<unknown>) =>
    run(tx as unknown as TransactionSql),
  );
  const sql = Object.assign(query, { begin }) as unknown as Sql;
  return { query, tx, begin, store: new PostgresAiQuotaStore(sql) };
}

function statements(calls: [TemplateStringsArray, ...unknown[]][]) {
  return calls.map(([parts, ...args]) => [parts.join('?').replace(/\s+/g, ' ').trim(), ...args]);
}

describe('PostgresAiQuotaStore', () => {
  it('awaits local identity and locks before summing both modes and counting the requested mode', async () => {
    const db = database();
    let release!: (rows: unknown[]) => void;
    const identity = new Promise<unknown[]>((resolve) => {
      release = resolve;
    });
    db.tx
      .mockReturnValueOnce(identity)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ admitted: true }])
      .mockResolvedValueOnce([]);
    const result = db.store.consumeAiQuota('alice', 'grow', 3, at);
    expect(statements(db.tx.mock.calls)).toEqual([
      ["select set_config('app.user_id', ?, true)", 'alice'],
    ]);
    release([]);
    await expect(result).resolves.toBe('counted');
    expect(statements(db.tx.mock.calls)).toEqual([
      ["select set_config('app.user_id', ?, true)", 'alice'],
      ['select pg_advisory_xact_lock(hashtext(?))', 'ai_usage:alice'],
      [
        `select coalesce(sum(calls), 0) < ? as admitted from ai_usage where user_id = ? and day = ${day}`,
        3,
        'alice',
        at,
      ],
      [
        `insert into ai_usage (user_id, day, mode, calls) values (?, ${day}, ?, 1) on conflict (user_id, day, mode) do update set calls = ai_usage.calls + 1`,
        'alice',
        at,
        'grow',
      ],
    ]);
    expect(db.tx.mock.calls[2]?.[3]).toBe(at);
    expect(db.tx.mock.calls[3]?.[2]).toBe(at);
    expect(db.begin).toHaveBeenCalledOnce();
    expect(db.query).not.toHaveBeenCalled();
  });

  it('returns exceeded without issuing a write', async () => {
    const db = database();
    db.tx
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ admitted: false }]);
    await expect(db.store.consumeAiQuota('bob', 'generate', 5, at)).resolves.toBe('exceeded');
    expect(db.tx).toHaveBeenCalledTimes(3);
    expect(db.tx.mock.calls[1]?.slice(1)).toEqual(['ai_usage:bob']);
    expect(db.query).not.toHaveBeenCalled();
  });

  it.each(['begin', 'identity', 'lock', 'sum', 'increment'] as const)(
    'propagates %s failure without executing later statements',
    async (step) => {
      const db = database();
      const failure = new Error(step);
      const before = ['identity', 'lock', 'sum', 'increment'].indexOf(step);
      if (step === 'begin') db.begin.mockRejectedValueOnce(failure);
      else {
        for (let i = 0; i < before; i++)
          db.tx.mockResolvedValueOnce(i === 2 ? [{ admitted: true }] : []);
        db.tx.mockRejectedValueOnce(failure);
      }
      await expect(db.store.consumeAiQuota('alice', 'grow', 1, at)).rejects.toBe(failure);
      expect(db.tx).toHaveBeenCalledTimes(before + 1);
      expect(db.query).not.toHaveBeenCalled();
    },
  );
});
