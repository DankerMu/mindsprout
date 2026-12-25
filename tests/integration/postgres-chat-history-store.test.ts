import { randomUUID } from 'node:crypto';
import postgres, { type Sql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupDatabase } from '../../scripts/db-setup.mjs';
import { withScratchDatabase } from '../../scripts/test-database.mjs';
import type { ChatEntry } from '../../src/contexts/account/acl/map';
import { PostgresChatHistoryStore } from '../../src/contexts/account/infrastructure/chat-history-store';
import { PostgresMapStore } from '../../src/contexts/account/infrastructure/map-store';
import { mapOf, node } from '../support/map-domain';

let app: Sql;
let owner: Sql;
let store: PostgresChatHistoryStore;
let maps: PostgresMapStore;
let lifetime: Promise<unknown>;
let markReady!: () => void;
let finish!: () => void;
const ready = new Promise<void>((resolve) => {
  markReady = resolve;
});
const finished = new Promise<void>((resolve) => {
  finish = resolve;
});

// One pooled app connection, so identity leaks between calls would be visible on the same backend.
beforeAll(async () => {
  lifetime = withScratchDatabase(
    async ({
      databaseUrl,
      migrationDatabaseUrl,
    }: {
      databaseUrl: string;
      migrationDatabaseUrl: string;
    }) => {
      await setupDatabase({ databaseUrl: migrationDatabaseUrl });
      app = postgres(databaseUrl, { max: 1 });
      owner = postgres(migrationDatabaseUrl, { max: 1 });
      store = new PostgresChatHistoryStore(app);
      maps = new PostgresMapStore(app);
      try {
        expect(await app`select current_user as name`).toEqual([{ name: 'mindsprout_app' }]);
        markReady();
        await finished;
      } finally {
        await app.end();
        await owner.end();
      }
    },
  );
  await Promise.race([ready, lifetime]);
});

afterAll(async () => {
  finish();
  await lifetime;
});

type History = ReturnType<PostgresChatHistoryStore['forUser']>;

const ZERO = { added: 0, updated: 0, deleted: 0, moved: 0 };
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

async function userWithMaps(...mapIds: string[]) {
  const id = randomUUID();
  await owner`insert into users (id, username, password_hash) values (${id}, ${id}, 'fixture-hash')`;
  for (const mapId of mapIds) await maps.forUser(id).put({ ...mapOf(node('root')), id: mapId });
  return { id, history: store.forUser(id) };
}

function turn(
  text: string,
  fields: Partial<{
    status: 'completed' | 'stopped' | 'failed';
    inputTokens: number | null;
    estimatedTokens: number | null;
  }> = {},
) {
  return {
    kind: 'turn' as const,
    userText: `u-${text}`,
    assistantText: `a-${text}`,
    changes: ZERO,
    status: 'completed' as const,
    inputTokens: null,
    estimatedTokens: null,
    ...fields,
  };
}

function summary(text: string) {
  return { kind: 'summary' as const, text };
}

function turns(first: number, last: number) {
  return Array.from({ length: last - first + 1 }, (_, i) => turn(String(first + i)));
}

function labels(entries: ChatEntry[]) {
  return entries.map((row) => (row.kind === 'turn' ? row.userText : row.kind));
}

async function appendAll(
  history: History,
  mapId: string,
  ...inputs: Parameters<History['append']>[1][]
) {
  for (const input of inputs) await history.append(mapId, input);
}

async function shapes(history: History, mapId: string) {
  return (await history.list(mapId, {})).entries.map((entry) =>
    entry.kind === 'turn' ? `${entry.kind}:${entry.userText}:${entry.status}` : entry.kind,
  );
}

function texts(view: Awaited<ReturnType<History['modelView']>>) {
  return view.turns.map(({ userText }) => userText);
}

// Asserts the wire shape of the store-generated fields and returns them for a strict comparison.
function stamped(entry: ChatEntry | undefined) {
  if (!entry) throw new Error('Expected a history entry');
  expect(entry.id).toMatch(/^\d+$/);
  expect(entry.createdAt).toMatch(ISO);
  return { id: entry.id, createdAt: entry.createdAt };
}

// Only ids and timestamps come from the database. Compare every other field with the seed.
function expectedEntries(inputs: Parameters<History['append']>[1][], actual: ChatEntry[]) {
  const ids = actual.map((entry) => BigInt(stamped(entry).id));
  expect(ids.every((id, i) => id > (ids[i - 1] ?? 0n))).toBe(true);
  return inputs.map((input, i) => {
    const header = { ...stamped(actual[i]), kind: input.kind };
    if (input.kind === 'summary') return header;
    const { userText, assistantText, changes, status } = input;
    return { ...header, userText, assistantText, changes, status };
  });
}

async function expectNoPoolIdentity() {
  const [row] = await app<[{ identity: string | null; pid: number }]>`
    select current_setting('app.user_id', true) as identity, pg_backend_pid() as pid
  `;
  expect([null, '']).toContain(row.identity);
  expect(await app`select id from chat_turns`).toEqual([]);
  return row.pid;
}

describe('PostgresChatHistoryStore under real RLS', () => {
  it.each([
    [0, [0]],
    [50, [50]],
    [51, [50, 1]],
    [120, [50, 50, 20]],
  ] as const)(
    'pages %i turns newest page first without changing the model view',
    async (n, counts) => {
      const { history } = await userWithMaps('m');
      const inputs = turns(1, n);
      await appendAll(history, 'm', ...inputs);
      const expected = inputs.map((input) => input.userText);
      const seen: ChatEntry[] = [];
      for (const [i, count] of counts.entries()) {
        const page = await history.list('m', seen[0] ? { before: seen[0].id } : {});
        expect(page.entries).toHaveLength(count);
        expect(page.hasMore).toBe(i < counts.length - 1);
        seen.unshift(...page.entries);
      }
      expect(labels(seen)).toEqual(expected);
      expect(seen).toStrictEqual(expectedEntries(inputs, seen));
      expect(texts(await history.modelView('m'))).toEqual(expected);
      await history.clear('m');
      expect(await history.list('m', {})).toStrictEqual({ entries: [], hasMore: false });
    },
  );

  it('keeps a divider among the newest 50 turns without counting or disclosing it', async () => {
    const { history } = await userWithMaps('m');
    await appendAll(history, 'm', ...turns(1, 30), summary('摘要正文'), ...turns(31, 60));
    const newest = await history.list('m', {});
    expect(newest.hasMore).toBe(true);
    expect(labels(newest.entries)).toEqual([
      ...turns(11, 30).map((t) => t.userText),
      'summary',
      ...turns(31, 60).map((t) => t.userText),
    ]);
    expect(newest.entries[20]).toStrictEqual({ ...stamped(newest.entries[20]), kind: 'summary' });
    const oldest = await history.list('m', { before: stamped(newest.entries[0]).id });
    expect(labels(oldest.entries)).toEqual(turns(1, 10).map((t) => t.userText));
    expect(oldest.hasMore).toBe(false);
  });

  it('puts every intervening divider on the newer page, preserving leading and trailing markers', async () => {
    const { history } = await userWithMaps('m');
    const inputs = [
      summary('start'),
      ...turns(1, 50),
      summary('boundary'),
      summary('second'),
      ...turns(51, 100),
      summary('end'),
    ];
    await appendAll(history, 'm', ...inputs);
    const newest = await history.list('m', {});
    const older = await history.list('m', { before: stamped(newest.entries[0]).id });
    const all = expectedEntries(inputs, [...older.entries, ...newest.entries]);
    expect(newest).toStrictEqual({ entries: all.slice(51), hasMore: true });
    expect(older).toStrictEqual({ entries: all.slice(0, 51), hasMore: false });
    expect([...older.entries, ...newest.entries]).toStrictEqual(all);
  });

  it('lists only markers when there is no older turn and handles bounds of any length', async () => {
    const { history } = await userWithMaps('m');
    await history.append('m', summary('first'));
    const markers = await history.list('m', {});
    expect(markers).toStrictEqual({
      entries: [{ ...stamped(markers.entries[0]), kind: 'summary' }],
      hasMore: false,
    });
    await appendAll(history, 'm', ...turns(1, 3), summary('last'));
    const { entries: all } = await history.list('m', {});
    expect(labels(all)).toEqual(['summary', 'u-1', 'u-2', 'u-3', 'summary']);
    for (const before of ['9223372036854775808', '9'.repeat(140000)]) {
      expect(await history.list('m', { before })).toStrictEqual({ entries: all, hasMore: false });
    }
    expect(await history.list('m', { before: '0' })).toStrictEqual({ entries: [], hasMore: false });
    expect(
      await history.list('m', { before: '0'.repeat(140000) + stamped(all[1]).id }),
    ).toStrictEqual(markers);
  });

  it('ignores other maps and users when choosing a boundary on one pooled connection', async () => {
    const alice = await userWithMaps('m', 'other');
    const bob = await userWithMaps('m');
    const pid = await expectNoPoolIdentity();
    await alice.history.append('m', turn('a'));
    await appendAll(bob.history, 'm', ...turns(1, 51));
    await appendAll(alice.history, 'other', ...turns(1, 51));
    await alice.history.append('m', turn('b'));
    const own = await alice.history.list('m', {});
    expect(labels(own.entries)).toEqual(['u-a', 'u-b']);
    expect(own.hasMore).toBe(false);
    const foreign = await bob.history.list('m', {});
    expect(labels(foreign.entries)).toEqual(turns(2, 51).map((t) => t.userText));
    expect(foreign.hasMore).toBe(true);
    const bounded = await alice.history.list('m', { before: stamped(foreign.entries[0]).id });
    expect(bounded).toStrictEqual({ entries: own.entries.slice(0, 1), hasMore: false });
    expect(await expectNoPoolIdentity()).toBe(pid);
  });

  it('stores a turn holding what was streamed and lists it with a string id and ISO time', async () => {
    const { history } = await userWithMaps('m1');
    await history.append('m1', {
      kind: 'turn',
      userText: '列出要点',
      assistantText: '好的，已添加。',
      changes: { added: 2, updated: 0, deleted: 0, moved: 0 },
      status: 'completed',
      inputTokens: 3000,
      estimatedTokens: 1000,
    });
    const [entry, ...rest] = (await history.list('m1', {})).entries;
    expect(rest).toEqual([]);
    expect(entry).toStrictEqual({
      ...stamped(entry),
      kind: 'turn',
      userText: '列出要点',
      assistantText: '好的，已添加。',
      changes: { added: 2, updated: 0, deleted: 0, moved: 0 },
      status: 'completed',
    });
  });

  it('keeps entries in insertion order with covered turns still listed before the summary marker', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(history, 'm1', turn('1'), turn('2', { status: 'stopped' }), summary('S'));
    await history.append('m1', turn('3', { status: 'failed' }));
    expect(await shapes(history, 'm1')).toEqual([
      'turn:u-1:completed',
      'turn:u-2:stopped',
      'summary',
      'turn:u-3:failed',
    ]);
    const ids = (await history.list('m1', {})).entries.map(({ id }) => BigInt(id));
    expect(ids).toEqual([...ids].sort((left, right) => (left < right ? -1 : 1)));
    expect(new Set(ids).size).toBe(4);
  });

  it('never lists the summary text or the calibration numbers', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(
      history,
      'm1',
      turn('1', { inputTokens: 98765, estimatedTokens: 43210 }),
      summary('摘要正文'),
    );
    const entries = (await history.list('m1', {})).entries;
    expect(entries[1]).toStrictEqual({ ...stamped(entries[1]), kind: 'summary' });
    const body = JSON.stringify(entries);
    for (const hidden of ['摘要正文', '98765', '43210', 'inputTokens', 'estimatedTokens']) {
      expect(body).not.toContain(hidden);
    }
  });

  it('lists an empty history and an empty model view for a new map', async () => {
    const { history } = await userWithMaps('m1');
    expect(await history.list('m1', {})).toEqual({ entries: [], hasMore: false });
    expect(await history.modelView('m1')).toStrictEqual({
      summary: null,
      turns: [],
      calibration: null,
    });
  });

  it('builds the model view from every turn in order, whatever its status, without a summary', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(history, 'm1', turn('1', { status: 'stopped' }), turn('2'));
    expect(await history.modelView('m1')).toStrictEqual({
      summary: null,
      turns: [
        { userText: 'u-1', assistantText: 'a-1', changes: ZERO },
        { userText: 'u-2', assistantText: 'a-2', changes: ZERO },
      ],
      calibration: null,
    });
  });

  it('builds the model view from the latest summary and only the turns after it', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(history, 'm1', turn('1'), turn('2'), summary('S'), turn('3'));
    expect(await history.modelView('m1')).toStrictEqual({
      summary: 'S',
      turns: [{ userText: 'u-3', assistantText: 'a-3', changes: ZERO }],
      calibration: null,
    });
  });

  it('gives a summary request exactly the previous summary and the turns after it', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(history, 'm1', turn('1'), turn('2'), turn('3'), summary('S'));
    await appendAll(history, 'm1', turn('4'), turn('5'));
    const view = await history.modelView('m1');
    expect(view.summary).toBe('S');
    expect(texts(view)).toEqual(['u-4', 'u-5']);
  });

  it('lets the latest of two summaries win, also when no turn follows it', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(history, 'm1', turn('1'), summary('S1'), turn('2'), summary('S2'));
    expect(await history.modelView('m1')).toStrictEqual({
      summary: 'S2',
      turns: [],
      calibration: null,
    });
    await history.append('m1', turn('3'));
    const view = await history.modelView('m1');
    expect([view.summary, texts(view)]).toEqual(['S2', ['u-3']]);
  });

  it('selects the calibration pair of the latest turn that has both numbers', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(
      history,
      'm1',
      turn('1', { inputTokens: 500, estimatedTokens: 400 }),
      turn('2', { inputTokens: 3000, estimatedTokens: 1000 }),
    );
    expect((await history.modelView('m1')).calibration).toStrictEqual({
      inputTokens: 3000,
      estimatedTokens: 1000,
    });
  });

  it('skips a later turn without reported input tokens', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(
      history,
      'm1',
      turn('1', { inputTokens: 2000, estimatedTokens: 1000 }),
      turn('2', { inputTokens: null, estimatedTokens: 1200 }),
    );
    expect((await history.modelView('m1')).calibration).toStrictEqual({
      inputTokens: 2000,
      estimatedTokens: 1000,
    });
  });

  it('skips a later turn without a recorded estimate', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(
      history,
      'm1',
      turn('1', { inputTokens: 2000, estimatedTokens: 1000 }),
      turn('2', { inputTokens: 2500, estimatedTokens: null }),
    );
    expect((await history.modelView('m1')).calibration).toStrictEqual({
      inputTokens: 2000,
      estimatedTokens: 1000,
    });
  });

  it('has no calibration pair when no turn reported usage', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(history, 'm1', turn('1', { estimatedTokens: 1000 }), turn('2'));
    expect((await history.modelView('m1')).calibration).toBeNull();
  });

  it('still selects a calibration pair stored before the latest summary', async () => {
    const { history } = await userWithMaps('m1');
    await appendAll(
      history,
      'm1',
      turn('1', { inputTokens: 1500, estimatedTokens: 1000 }),
      summary('S'),
      turn('2'),
    );
    const view = await history.modelView('m1');
    expect(texts(view)).toEqual(['u-2']);
    expect(view.calibration).toStrictEqual({ inputTokens: 1500, estimatedTokens: 1000 });
  });

  it('clears every entry of one map only, leaves the map unchanged and clears empty histories', async () => {
    const { id, history } = await userWithMaps('m1', 'm2');
    const map = await maps.forUser(id).get('m1');
    await appendAll(
      history,
      'm1',
      turn('1', { inputTokens: 1500, estimatedTokens: 1000 }),
      turn('2'),
      summary('S'),
      turn('3'),
    );
    await history.append('m2', turn('other'));
    await history.clear('m1');
    expect(await history.list('m1', {})).toEqual({ entries: [], hasMore: false });
    expect(await history.modelView('m1')).toStrictEqual({
      summary: null,
      turns: [],
      calibration: null,
    });
    expect(await shapes(history, 'm2')).toEqual(['turn:u-other:completed']);
    expect(await maps.forUser(id).get('m1')).toStrictEqual(map);
    await history.clear('m1');
    await history.clear('m1');
    expect(await history.list('m1', {})).toEqual({ entries: [], hasMore: false });
  });

  it('isolates two users who both have a map with the same id', async () => {
    const alice = await userWithMaps('M');
    const bob = await userWithMaps('M');
    await appendAll(alice.history, 'M', turn('alice-1'), summary('alice-summary'));
    await bob.history.append('M', turn('bob-1', { inputTokens: 10, estimatedTokens: 5 }));
    expect(await shapes(bob.history, 'M')).toEqual(['turn:u-bob-1:completed']);
    expect(await bob.history.modelView('M')).toStrictEqual({
      summary: null,
      turns: [{ userText: 'u-bob-1', assistantText: 'a-bob-1', changes: ZERO }],
      calibration: { inputTokens: 10, estimatedTokens: 5 },
    });
    await bob.history.clear('M');
    expect(await bob.history.list('M', {})).toEqual({ entries: [], hasMore: false });
    expect(await shapes(alice.history, 'M')).toEqual(['turn:u-alice-1:completed', 'summary']);
    expect((await alice.history.modelView('M')).summary).toBe('alice-summary');
    expect(
      await owner`select count(*)::int as n from chat_turns where owner_id = ${alice.id}`,
    ).toEqual([{ n: 2 }]);
  });

  it('rejects appends to an unknown or foreign map with the raw foreign-key error', async () => {
    const alice = await userWithMaps('mine');
    const bob = await userWithMaps();
    await alice.history.append('mine', turn('1'));
    for (const [history, mapId] of [
      [alice.history, 'missing'],
      [bob.history, 'mine'],
    ] as const) {
      for (const input of [turn('x'), summary('S')]) {
        await expect(history.append(mapId, input)).rejects.toMatchObject({
          code: '23503',
          constraint_name: 'chat_turns_owner_id_map_id_fkey',
        });
      }
    }
    expect(await bob.history.list('mine', {})).toEqual({ entries: [], hasMore: false });
    expect(await bob.history.modelView('mine')).toStrictEqual({
      summary: null,
      turns: [],
      calibration: null,
    });
    await bob.history.clear('mine');
    expect(await shapes(alice.history, 'mine')).toEqual(['turn:u-1:completed']);
    expect(
      await owner`select count(*)::int as n from chat_turns where owner_id = ${bob.id}`,
    ).toEqual([{ n: 0 }]);
  });

  it('sets the identity per transaction and leaves the pooled connection without one', async () => {
    const { history } = await userWithMaps('m1');
    const pid = await expectNoPoolIdentity();
    const calls: (() => Promise<unknown>)[] = [
      () => history.append('m1', turn('1', { inputTokens: 2, estimatedTokens: 1 })),
      () => history.append('m1', summary('S')),
      () => history.list('m1', {}),
      () => history.modelView('m1'),
      () => history.clear('m1'),
      () => expect(history.append('missing', turn('x'))).rejects.toMatchObject({ code: '23503' }),
    ];
    for (const call of calls) {
      await call();
      expect(await expectNoPoolIdentity()).toBe(pid);
    }
  });
});
