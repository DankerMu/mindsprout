import type { Sql, TransactionSql } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import { PostgresChatHistoryStore } from './chat-history-store';

function database() {
  const query = vi.fn();
  const transaction = vi
    .fn<(parts: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>>()
    .mockResolvedValue([]);
  const json = vi.fn((value: unknown) => ({ serialized: JSON.stringify(value) }));
  const begin = vi.fn(async (callback: (tx: TransactionSql) => Promise<unknown>) =>
    callback(Object.assign(transaction, { json }) as unknown as TransactionSql),
  );
  return {
    sql: Object.assign(query, { begin }) as unknown as Sql,
    query,
    transaction,
    json,
    begin,
  };
}

function statement(call: [TemplateStringsArray, ...unknown[]] | undefined): string {
  if (!call) throw new Error('Expected a database statement');
  return call[0].join('?').replace(/\s+/g, ' ').trim();
}

type History = ReturnType<PostgresChatHistoryStore['forUser']>;

const IDENTITY = "select set_config('app.user_id', ?, true)";
const CHANGES = { added: 2, updated: 0, deleted: 1, moved: 0 };
const TURN = {
  kind: 'turn',
  userText: '列出要点',
  assistantText: '好的，已添加。',
  changes: CHANGES,
  status: 'completed',
  inputTokens: 3000,
  estimatedTokens: 1000,
} as const;
const AT = new Date('2026-12-01T08:00:00.000Z');
const LATER = new Date('2026-12-01T08:05:00.000Z');
const HISTORY_QUERY =
  'with history as not materialized (select * from chat_turns where map_id = ? and id <= ?), ' +
  "boundary as (select id from history where ? and kind = 'turn' order by id desc offset ? limit 1) " +
  'select id, kind, user_text, assistant_text, changes, status, created_at, ' +
  'exists (select from boundary) as more from history ' +
  'where id > coalesce((select id from boundary), 0) order by id';

// [name, call, statements per call including the identity statement]
const operations: [string, (history: History) => Promise<unknown>, number][] = [
  ['append turn', (history) => history.append('m1', TURN), 2],
  ['append summary', (history) => history.append('m1', { kind: 'summary', text: 'S' }), 2],
  ['list', (history) => history.list('m1'), 2],
  ['modelView', (history) => history.modelView('m1'), 4],
  ['clear', (history) => history.clear('m1'), 2],
];

describe('PostgresChatHistoryStore', () => {
  it.each(operations)(
    '%s awaits transaction-local identity before chat SQL on every call',
    async (_, run, size) => {
      const db = database();
      const store = new PostgresChatHistoryStore(db.sql);
      const alice = store.forUser('alice');
      let resolve!: (rows: unknown[]) => void;
      db.transaction.mockReturnValueOnce(
        new Promise((release) => {
          resolve = release;
        }),
      );
      const pending = run(alice);
      expect(db.transaction).toHaveBeenCalledTimes(1);
      expect(statement(db.transaction.mock.calls[0])).toBe(IDENTITY);
      expect(db.transaction.mock.calls[0]?.slice(1)).toEqual(['alice']);
      resolve([]);
      await pending;
      await run(alice);
      await run(store.forUser('bob'));
      expect(db.begin).toHaveBeenCalledTimes(3);
      expect(db.transaction).toHaveBeenCalledTimes(3 * size);
      for (const [call, user] of [
        [size, 'alice'],
        [2 * size, 'bob'],
      ] as const) {
        expect(statement(db.transaction.mock.calls[call])).toBe(IDENTITY);
        expect(db.transaction.mock.calls[call]?.slice(1)).toEqual([user]);
      }
      const identities = db.transaction.mock.calls.filter((call) => statement(call) === IDENTITY);
      expect(identities).toHaveLength(3);
      expect(db.query).not.toHaveBeenCalled();
    },
  );

  it('appends a turn under the facade owner with JSON changes and both calibration numbers', async () => {
    const db = database();
    await expect(
      new PostgresChatHistoryStore(db.sql).forUser('alice').append('m1', TURN),
    ).resolves.toBeUndefined();
    expect(db.json).toHaveBeenCalledExactlyOnceWith(CHANGES);
    expect(db.transaction).toHaveBeenCalledTimes(2);
    expect(statement(db.transaction.mock.calls[1])).toBe(
      "insert into chat_turns (owner_id, map_id, kind, user_text, assistant_text, changes, status, input_tokens, estimated_tokens) values (?, ?, 'turn', ?, ?, ?, ?, ?, ?)",
    );
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual([
      'alice',
      'm1',
      '列出要点',
      '好的，已添加。',
      { serialized: '{"added":2,"updated":0,"deleted":1,"moved":0}' },
      'completed',
      3000,
      1000,
    ]);
  });

  it('appends a stopped turn without usage as null calibration numbers', async () => {
    const db = database();
    await new PostgresChatHistoryStore(db.sql)
      .forUser('alice')
      .append('m2', { ...TURN, status: 'stopped', inputTokens: null, estimatedTokens: null });
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual([
      'alice',
      'm2',
      '列出要点',
      '好的，已添加。',
      { serialized: '{"added":2,"updated":0,"deleted":1,"moved":0}' },
      'stopped',
      null,
      null,
    ]);
  });

  it('appends a summary as its text only, without turn fields or JSON', async () => {
    const db = database();
    await expect(
      new PostgresChatHistoryStore(db.sql)
        .forUser('alice')
        .append('m1', { kind: 'summary', text: '摘要正文' }),
    ).resolves.toBeUndefined();
    expect(db.json).not.toHaveBeenCalled();
    expect(db.transaction).toHaveBeenCalledTimes(2);
    expect(statement(db.transaction.mock.calls[1])).toBe(
      "insert into chat_turns (owner_id, map_id, kind, assistant_text) values (?, ?, 'summary', ?)",
    );
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['alice', 'm1', '摘要正文']);
  });

  it('lists turns and summary markers in id order with string ids and ISO times', async () => {
    const db = database();
    db.transaction.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        id: '41',
        kind: 'turn',
        user_text: '列出要点',
        assistant_text: '好的，已添加。',
        changes: CHANGES,
        status: 'failed',
        created_at: AT,
      },
      {
        id: '42',
        kind: 'summary',
        user_text: null,
        assistant_text: '摘要正文',
        changes: null,
        status: null,
        created_at: LATER,
      },
    ]);
    const history = new PostgresChatHistoryStore(db.sql).forUser('alice');
    const entries = await history.list('m1');
    expect(entries).toStrictEqual([
      {
        id: '41',
        kind: 'turn',
        userText: '列出要点',
        assistantText: '好的，已添加。',
        changes: { added: 2, updated: 0, deleted: 1, moved: 0 },
        status: 'failed',
        createdAt: '2026-12-01T08:00:00.000Z',
      },
      { id: '42', kind: 'summary', createdAt: '2026-12-01T08:05:00.000Z' },
    ]);
    expect(JSON.stringify(entries)).not.toContain('摘要正文');
    expect(statement(db.transaction.mock.calls[1])).toBe(HISTORY_QUERY);
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual([
      'm1',
      '9223372036854775807',
      false,
      50,
    ]);
    expect(await history.list('m1')).toStrictEqual([]);
  });

  it('reads a page and its older-turn flag in one statement after binding the user', async () => {
    const db = database();
    const history = new PostgresChatHistoryStore(db.sql).forUser('alice');
    let release!: (rows: unknown[]) => void;
    db.transaction
      .mockReturnValueOnce(
        new Promise((resolve) => {
          release = resolve;
        }),
      )
      .mockResolvedValueOnce([
        { id: '9007199254740992', kind: 'summary', created_at: AT, more: true },
      ]);
    const page = history.list('m1', { before: '0009007199254740993' });
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(statement(db.transaction.mock.calls[0])).toBe(IDENTITY);
    expect(db.transaction.mock.calls[0]?.slice(1)).toEqual(['alice']);
    release([]);
    expect(await page).toStrictEqual({
      entries: [{ id: '9007199254740992', kind: 'summary', createdAt: AT.toISOString() }],
      hasMore: true,
    });
    expect(db.transaction).toHaveBeenCalledTimes(2);
    expect(statement(db.transaction.mock.calls[1])).toBe(HISTORY_QUERY);
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['m1', '9007199254740992', true, 50]);
    expect(db.query).not.toHaveBeenCalled();
    const failure = new Error('page read failed');
    db.transaction.mockResolvedValueOnce([]).mockRejectedValueOnce(failure);
    await expect(history.list('m1', {})).rejects.toBe(failure);
  });

  it.each([
    ['0', '-1'],
    ['000000', '-1'],
    ['9223372036854775807', '9223372036854775806'],
    ['9223372036854775808', '9223372036854775807'],
    ['99999999999999999999999999999999', '9223372036854775807'],
  ])(
    'binds the exclusive decimal cursor %s without rounding or overflowing bigint',
    async (before, through) => {
      const db = database();
      const history = new PostgresChatHistoryStore(db.sql).forUser('alice');
      expect(await history.list('m1', { before })).toStrictEqual({ entries: [], hasMore: false });
      expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['m1', through, true, 50]);
    },
  );

  it.each(['', 'abc', '-1', '1.5', '1\n'])(
    'rejects a non-decimal bound %j before issuing SQL',
    async (before) => {
      const db = database();
      const history = new PostgresChatHistoryStore(db.sql).forUser('alice');
      await expect(history.list('m1', { before })).rejects.toThrow(RangeError);
      expect(db.begin).not.toHaveBeenCalled();
    },
  );

  it('builds the model view from the latest summary, the turns after it and the latest calibrated pair', async () => {
    const db = database();
    db.transaction
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: '7', assistant_text: 'S' }])
      .mockResolvedValueOnce([
        { user_text: 'u8', assistant_text: 'a8', changes: CHANGES },
        { user_text: 'u9', assistant_text: 'a9', changes: { ...CHANGES, moved: 3 } },
      ])
      .mockResolvedValueOnce([{ input_tokens: 2000, estimated_tokens: 1000 }]);
    expect(
      await new PostgresChatHistoryStore(db.sql).forUser('alice').modelView('m1'),
    ).toStrictEqual({
      summary: 'S',
      turns: [
        {
          userText: 'u8',
          assistantText: 'a8',
          changes: { added: 2, updated: 0, deleted: 1, moved: 0 },
        },
        {
          userText: 'u9',
          assistantText: 'a9',
          changes: { added: 2, updated: 0, deleted: 1, moved: 3 },
        },
      ],
      calibration: { inputTokens: 2000, estimatedTokens: 1000 },
    });
    expect(db.begin).toHaveBeenCalledTimes(1);
    expect(db.transaction).toHaveBeenCalledTimes(4);
    expect(statement(db.transaction.mock.calls[1])).toBe(
      "select id, assistant_text from chat_turns where map_id = ? and kind = 'summary' order by id desc limit 1",
    );
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['m1']);
    expect(statement(db.transaction.mock.calls[2])).toBe(
      "select user_text, assistant_text, changes from chat_turns where map_id = ? and kind = 'turn' and id > ? order by id",
    );
    expect(db.transaction.mock.calls[2]?.slice(1)).toEqual(['m1', '7']);
    expect(statement(db.transaction.mock.calls[3])).toBe(
      "select input_tokens, estimated_tokens from chat_turns where map_id = ? and kind = 'turn' and input_tokens is not null and estimated_tokens is not null order by id desc limit 1",
    );
    expect(db.transaction.mock.calls[3]?.slice(1)).toEqual(['m1']);
  });

  it('builds an empty model view from id zero without a summary or calibration', async () => {
    const db = database();
    expect(
      await new PostgresChatHistoryStore(db.sql).forUser('alice').modelView('m1'),
    ).toStrictEqual({ summary: null, turns: [], calibration: null });
    expect(db.transaction).toHaveBeenCalledTimes(4);
    expect(db.transaction.mock.calls[2]?.slice(1)).toEqual(['m1', 0]);
  });

  it('keeps an empty summary text as the latest summary and bounds turns by its id', async () => {
    const db = database();
    db.transaction
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: '3', assistant_text: '' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    expect(
      await new PostgresChatHistoryStore(db.sql).forUser('alice').modelView('m1'),
    ).toStrictEqual({ summary: '', turns: [], calibration: null });
    expect(db.transaction.mock.calls[2]?.slice(1)).toEqual(['m1', '3']);
  });

  it('clears every entry of the requested map only', async () => {
    const db = database();
    await expect(
      new PostgresChatHistoryStore(db.sql).forUser('alice').clear('missing'),
    ).resolves.toBeUndefined();
    expect(statement(db.transaction.mock.calls[1])).toBe('delete from chat_turns where map_id = ?');
    expect(db.transaction.mock.calls[1]?.slice(1)).toEqual(['missing']);
    expect(db.transaction).toHaveBeenCalledTimes(2);
  });

  it.each(operations)(
    '%s propagates identity, query and transaction failures unchanged',
    async (_, run) => {
      const db = database();
      const history = new PostgresChatHistoryStore(db.sql).forUser('alice');
      const failure = Object.assign(new Error('insert violates foreign key'), { code: '23503' });
      db.transaction.mockRejectedValueOnce(failure);
      await expect(run(history)).rejects.toBe(failure);
      expect(db.transaction).toHaveBeenCalledTimes(1);
      db.transaction.mockResolvedValueOnce([]).mockRejectedValueOnce(failure);
      await expect(run(history)).rejects.toBe(failure);
      db.begin.mockRejectedValueOnce(failure);
      await expect(run(history)).rejects.toBe(failure);
    },
  );
});
