import { expect, it, vi } from 'vitest';
import { attempt, call, counterIds } from '../../../../tests/support/provider-transport';
import { ProviderTransportError } from '../domain/errors';
import type { MaterialTask } from './import-prompt';
import { executeMaterial } from './material-execution';
import { parseMaterialInput } from './material-input';
import { planMaterial } from './material-planner';
import type { Provider } from './provider';
import { runTurnLoop, type TurnEnd, type TurnItem } from './turn-loop';

const target = {
  scope: 'map' as const,
  targetId: 'r',
  title: 'private title',
  roots: [{ id: 'r', text: 'private root', children: [] }],
};
const paste = { kind: 'paste' as const, text: 'private report' };
const add: TurnItem = { type: 'tool-input', name: 'add_children', input: call('root', 'a') };
const added = {
  type: 'op',
  op: { op: 'add_children', parentId: 'r', children: [{ id: 'm1', text: '节点 a' }] },
};

type Step = TurnItem | Error | ((signal: AbortSignal) => Promise<void>);
function trial(steps: Step[][]) {
  const caller = new AbortController();
  const info = vi.fn();
  const onTruncation = vi.fn();
  const tasks: MaterialTask[] = [];
  const idFactory = counterIds('m');
  const provider: Provider<MaterialTask> = {
    async *streamEvents(task, signal) {
      tasks.push(task);
      yield* runTurnLoop({
        ...task,
        signal,
        idFactory,
        async *runTurn(): AsyncGenerator<TurnItem, TurnEnd> {
          const items = await Promise.resolve(steps.shift());
          if (!items) throw Error('unexpected turn');
          for (const item of items) {
            if (item instanceof Error) throw item;
            if (typeof item === 'function') await item(signal);
            else yield item;
          }
          return 'natural';
        },
      });
    },
  };
  function run(
    source: Parameters<typeof planMaterial>[1],
    budget: number,
    scope: Parameters<typeof planMaterial>[0] = target,
  ) {
    const plan = planMaterial(scope, source, budget);
    const options = { log: { info }, onTruncation, model: 'test', providerId: 'test' };
    return executeMaterial(provider, { target: scope, source, plan }, caller.signal, options);
  }
  return { run, tasks, info, onTruncation, caller, provider };
}

it('uses the whole paste directly and forwards the final tree result', async () => {
  const { run, tasks, onTruncation } = trial([[add]]);
  expect(await attempt(run(paste, 2000))).toStrictEqual({ emitted: [added], error: undefined });
  expect(tasks.map((task) => task.user)).toStrictEqual([
    [{ kind: 'text', text: 'private report' }],
  ]);
  expect(onTruncation.mock.calls).toStrictEqual([[false]]);
});

function scans(pages: number) {
  const parts = Array.from({ length: pages }, (_, i) => ({
    kind: 'image',
    width: 512,
    height: 512,
    page: i + 1,
    id: i + 1,
    mediaType: 'image/png',
    bytes: Uint8Array.of(i + 1),
  }));
  const input = parseMaterialInput({ kind: 'whole', pages, parts });
  if (input?.kind !== 'whole') throw Error('bad test source');
  return { kind: 'file' as const, input };
}

function note(segment: number, summary: string, observation = 'private label'): TurnItem {
  return {
    type: 'tool-input',
    name: 'record_segment',
    input: { segment, summary, visuals: [{ id: segment, observation }] },
  };
}

it('extracts even a single segment when the whole task would exceed the budget', async () => {
  const { run, tasks, onTruncation, info } = trial([
    [{ type: 'usage', inputTokens: 570 }, note(1, 'private detail')],
    [add],
  ]);
  expect(await attempt(run(scans(1), 1650))).toStrictEqual({ emitted: [added], error: undefined });
  expect(tasks.map((task) => task.segment)).toEqual([1, undefined]);
  expect(tasks[1]?.user).toStrictEqual([
    { kind: 'text', text: '[segment 1]\nprivate detail\n[image 1]\nprivate label\n' },
  ]);
  expect(onTruncation.mock.calls).toStrictEqual([[false]]);
  expect(info).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(info.mock.calls)).not.toContain('private');
});

it('synthesises the ordered notes once without replaying an earlier segment or exposing a discarded note', async () => {
  const { run, tasks, info } = trial([
    [note(1, 'draft', 'week 3')],
    [note(2, 'discarded'), new ProviderTransportError('private response')],
    [note(2, 'withdrawn', 'week 6')],
    [add],
  ]);
  expect(await attempt(run(scans(2), 2000))).toStrictEqual({ emitted: [added], error: undefined });
  expect(tasks.map((task) => task.segment)).toEqual([1, 2, 2, undefined]);
  expect(tasks.at(-1)?.user).toStrictEqual([
    { kind: 'text', text: '[segment 1]\ndraft\n[image 1]\nweek 3\n' },
    { kind: 'text', text: '[segment 2]\nwithdrawn\n[image 2]\nweek 6\n' },
  ]);
  expect(JSON.stringify(info.mock.calls)).not.toMatch(/private|week|discarded/);
});

it('keeps the paste subject for mock routing but sends only the notes in synthesis', async () => {
  const source = { kind: 'paste' as const, text: 'first line\n' + 'x'.repeat(2400) };
  const notes = [1, 2].map((segment) => [
    {
      type: 'tool-input' as const,
      name: 'record_segment',
      input: { segment, summary: 'fact', visuals: [] },
    },
  ]);
  const { run, tasks } = trial([...notes, [add]]);
  expect(await attempt(run(source, 1000))).toStrictEqual({ emitted: [added], error: undefined });
  expect(tasks.map((task) => task.subject)).toEqual(['segment', 'segment', 'first line']);
  expect(tasks.at(-1)?.user).toStrictEqual([
    { kind: 'text', text: '[segment 1]\nfact\n' },
    { kind: 'text', text: '[segment 2]\nfact\n' },
  ]);
});

it('refuses oversized complete notes before synthesis rather than dropping a correction', async () => {
  const { run, tasks, onTruncation } = trial([
    [note(1, '稿'.repeat(1500))],
    [note(2, 'correction')],
  ]);
  expect(await attempt(run(scans(2), 2000))).toMatchObject({
    emitted: [],
    error: { code: 'material-too-large' },
  });
  expect(tasks.map((t) => t.segment)).toEqual([1, 2]);
  expect(onTruncation).not.toHaveBeenCalled();
});

it('retries synthesis itself without another extraction or note publication', async () => {
  const { run, tasks, onTruncation } = trial([
    [note(1, 'initial')],
    [new ProviderTransportError('offline')],
    [new ProviderTransportError('offline')],
  ]);
  expect(await attempt(run(scans(1), 1650))).toMatchObject({
    emitted: [],
    error: { code: 'provider-error' },
  });
  expect(tasks.map((t) => t.segment)).toEqual([1, undefined, undefined]);
  expect(tasks[1]?.user).toStrictEqual(tasks[2]?.user);
  expect(onTruncation).not.toHaveBeenCalled();
});

function stall(signal: AbortSignal): Promise<void> {
  return new Promise<void>((done) => {
    signal.addEventListener(
      'abort',
      () => {
        done();
      },
      { once: true },
    );
  });
}

it('limits the idle wait per extraction across retries and never starts segment four', async () => {
  vi.useFakeTimers();
  try {
    const delay = () => new Promise<void>((done) => setTimeout(done, 90_000));
    const { run, tasks, info, onTruncation } = trial([
      [delay, note(1, 'one')],
      [new ProviderTransportError('offline')],
      [delay, note(2, 'two')],
      [delay, { type: 'activity' }, stall],
    ]);
    const result = attempt(run(scans(4), 2000));
    await vi.advanceTimersByTimeAsync(389_999);
    expect(tasks.map((t) => t.segment)).toEqual([1, 2, 2, 3]);
    expect(info).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ emitted: [], error: { code: 'timeout' } });
    expect(tasks).toHaveLength(4);
    expect(info).toHaveBeenLastCalledWith(
      expect.objectContaining({ durationMs: 210_000, attempts: 1, outcome: 'timeout' }),
    );
    expect(onTruncation).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it('stops the current extraction on caller abort without treating cancellation as missing evidence', async () => {
  let started: () => void;
  const ready = new Promise<void>((done) => {
    started = done;
  });
  const { run, caller, tasks } = trial([
    [note(1, 'draft')],
    [
      async (signal) => {
        started();
        await stall(signal);
      },
    ],
  ]);
  const result = attempt(run(scans(3), 2000));
  await ready;
  caller.abort();
  expect(await result).toStrictEqual({ emitted: [], error: undefined });
  expect(tasks.map((t) => t.segment)).toEqual([1, 2]);
});

it.each([1, 2])(
  'observes cancellation after extraction %i before any later work',
  async (count) => {
    const { run, caller, tasks, info } = trial([
      [note(1, 'draft')],
      [note(2, 'correction')],
      [add],
    ]);
    info.mockImplementation(() => {
      if (tasks.length === count) caller.abort();
    });
    expect(await attempt(run(scans(2), 2000))).toStrictEqual({ emitted: [], error: undefined });
    expect(tasks).toHaveLength(count);
  },
);

it('never starts on a cancelled request', async () => {
  const { run, caller, tasks } = trial([]);
  caller.abort();
  expect(await attempt(run(scans(2), 2000))).toStrictEqual({ emitted: [], error: undefined });
  expect(tasks).toEqual([]);
});

it('fails closed on a missing segment note', async () => {
  const { run, tasks } = trial([[note(1, 'draft')], []]);
  expect(await attempt(run(scans(3), 2000))).toMatchObject({
    emitted: [],
    error: { code: 'material-incomplete' },
  });
  expect(tasks.map((t) => t.segment)).toEqual([1, 2]);
});

it.each([true, false])(
  'rejects a provider bypassing the note assembler (raw output: %s)',
  async (raw) => {
    const { run, provider, onTruncation } = trial([]);
    const stream = vi.fn(async function* () {
      if (await Promise.resolve(raw)) yield { type: 'text' as const, delta: 'private' };
      else yield { type: 'usage' as const, inputTokens: 17 };
    });
    provider.streamEvents = stream;
    expect(await attempt(run(scans(2), 2000))).toMatchObject({
      emitted: [],
      error: { code: 'material-incomplete' },
    });
    expect(stream).toHaveBeenCalledTimes(1);
    expect(onTruncation).not.toHaveBeenCalled();
  },
);

it('never starts synthesis when the original node target disappears during extraction', async () => {
  const node = { ...target, scope: 'node' as const, roots: [...target.roots] };
  const { run, tasks, info } = trial([[note(1, 'original')], [note(2, 'correction')]]);
  info.mockImplementation(() => {
    if (tasks.length === 2) node.roots.pop();
  });
  const { error, emitted } = await attempt(run(scans(2), 2000, node));
  expect(tasks.map((t) => t.segment)).toEqual([1, 2]);
  expect(error).toMatchObject({ code: 'material-incomplete' });
  expect(emitted).toEqual([]);
});

it('cannot synthesise an emptied plan even if its original segment count is retained', async () => {
  const { provider, tasks, caller, info } = trial([]);
  const source = scans(2);
  const plan = planMaterial(target, source, 2000);
  if (plan.strategy !== 'segmented') throw Error('expected segments');
  plan.chunks.length = 0;
  const options = { providerId: 'test', model: 'test', log: { info } };
  const events = executeMaterial(provider, { target, source, plan }, caller.signal, options);
  expect(await attempt(events)).toMatchObject({
    emitted: [],
    error: { code: 'material-incomplete' },
  });
  expect(tasks).toEqual([]);
});

const visual: TurnItem = {
  type: 'tool-input',
  name: 'record_visuals',
  input: { visuals: [{ id: 1, observation: 'private observation' }] },
};

it('discards a complete-looking visual prefix when the final transport fails', async () => {
  const { run, tasks, info, onTruncation } = trial([
    [visual, add, new ProviderTransportError('private transport')],
  ]);
  const result = await attempt(run(scans(1), 4000));
  expect(result).toMatchObject({ emitted: [], error: { code: 'provider-error' } });
  expect(tasks).toHaveLength(1);
  expect(info).toHaveBeenCalledWith(expect.objectContaining({ attempts: 1, ops: 1 }));
  expect(JSON.stringify([result, info.mock.calls])).not.toContain('private');
  expect(onTruncation).not.toHaveBeenCalled();
});

const title: TurnItem = { type: 'tool-input', name: 'set_title', input: { text: 'private name' } };
function textFile() {
  const parts = [{ kind: 'text', id: 1, text: 'private text' }];
  const input = parseMaterialInput({ kind: 'whole', pages: 0, parts });
  if (input?.kind !== 'whole') throw Error('bad text file');
  return { kind: 'file' as const, input };
}

it.each([
  { name: 'title-only file', source: textFile(), budget: 4000, turns: [[title]] },
  { name: 'evidence-only scan', source: scans(1), budget: 4000, turns: [[visual]] },
  {
    name: 'title-only synthesis',
    source: scans(1),
    budget: 1650,
    turns: [[note(1, 'private')], [title]],
  },
])('requires at least one new child for a $name', async ({ source, budget, turns }) => {
  const count = turns.length;
  const { run, tasks, onTruncation } = trial(turns);
  const result = await attempt(run(source, budget));
  expect(result).toMatchObject({ emitted: [], error: { code: 'material-incomplete' } });
  expect(onTruncation).not.toHaveBeenCalled();
  expect(tasks).toHaveLength(count);
});

it.each([false, true])('drops staged results on cancellation (synthesis: %s)', async (split) => {
  const aborted = vi.fn();
  const cancelled = trial([
    ...(split ? [[note(1, 'private')]] : []),
    [
      add,
      async (signal) => {
        signal.addEventListener('abort', aborted);
        await Promise.resolve();
        cancelled.caller.abort();
      },
    ],
  ]);
  const result = await attempt(cancelled.run(split ? scans(1) : textFile(), split ? 1650 : 4000));
  expect(result).toStrictEqual({ emitted: [], error: undefined });
  expect(aborted).toHaveBeenCalledOnce();
  expect(cancelled.tasks).toHaveLength(split ? 2 : 1);
  expect(cancelled.onTruncation).not.toHaveBeenCalled();
});

it('prefers cancellation over a missing-child error even before the first op', async () => {
  const { run, caller, onTruncation, tasks } = trial([]);
  caller.abort();
  expect(await attempt(run(textFile(), 4000))).toStrictEqual({ emitted: [], error: undefined });
  expect(tasks).toHaveLength(0);
  expect(onTruncation).not.toHaveBeenCalled();
});

it('observes cancellation between provider completion and batch release', async () => {
  const { run, caller, info, onTruncation } = trial([[add]]);
  info.mockImplementation(() => {
    caller.abort();
  });
  expect(await attempt(run(textFile(), 4000))).toStrictEqual({ emitted: [], error: undefined });
  expect(onTruncation).not.toHaveBeenCalled();
});

it.each(['abort', 'return', 'abort after last'] as const)(
  'ends interrupted delivery without reporting success: %s',
  async (stop) => {
    const child: TurnItem = { type: 'tool-input', name: 'add_children', input: call('a', 'b') };
    const { run, caller, info, onTruncation, tasks } = trial([[add, child]]);
    const stream = run(textFile(), 4000);
    expect(await stream.next()).toStrictEqual({ done: false, value: added });
    expect(info).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'done', ops: 2 }));
    if (stop === 'abort after last') expect((await stream.next()).done).toBe(false);
    if (stop === 'return') await stream.return(undefined);
    else caller.abort();
    expect(await stream.next()).toStrictEqual({ done: true, value: undefined });
    expect(onTruncation).not.toHaveBeenCalled();
    expect(tasks).toHaveLength(1);
  },
);

it('rejects an unexpected provider reply without revealing its contents', async () => {
  const { run, provider, info, onTruncation } = trial([]);
  const raw = vi.fn(async function* () {
    await Promise.resolve();
    yield { type: 'text' as const, delta: 'private reply' };
  });
  provider.streamEvents = raw;
  const result = await attempt(run(textFile(), 4000));
  expect(result).toMatchObject({ emitted: [], error: { code: 'material-incomplete' } });
  expect(raw).toHaveBeenCalledTimes(1);
  expect(JSON.stringify([result, info.mock.calls])).not.toContain('private');
  expect(onTruncation).not.toHaveBeenCalled();
});

it.each(['file', 'synthesis', 'paste'] as const)(
  'a 120 s idle timeout after one op preserves only the whole paste (%s)',
  async (mode) => {
    vi.useFakeTimers();
    try {
      const { run, tasks, info, onTruncation } = trial(
        mode === 'synthesis' ? [[note(1, 'private')], [add, stall]] : [[add, stall]],
      );
      const stream =
        mode === 'synthesis'
          ? run(scans(1), 1650)
          : run(mode === 'file' ? textFile() : paste, 4000);
      const seen: unknown[] = [];
      const result = attempt(
        (async function* () {
          for await (const event of stream) {
            seen.push(event);
            yield event;
          }
        })(),
      );
      await vi.advanceTimersByTimeAsync(119_999);
      expect(seen).toStrictEqual(mode === 'paste' ? [added] : []);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toMatchObject({ emitted: seen, error: { code: 'timeout' } });
      expect(info).toHaveBeenLastCalledWith(
        expect.objectContaining({
          outcome: 'timeout',
          attempts: 1,
          ops: 1,
        }),
      );
      expect(tasks).toHaveLength(mode === 'synthesis' ? 2 : 1);
      expect(onTruncation).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  },
);

it('publishes a capped file once, in order with fresh ids and only then reports truncation', async () => {
  const ids = Array.from({ length: 11 }, (_, index) => String(index));
  const many: TurnItem = { type: 'tool-input', name: 'add_children', input: call('root', ...ids) };
  const usage: TurnItem = { type: 'usage', inputTokens: 314 };
  const { run, tasks, onTruncation, info } = trial([[visual, usage, title, many]]);
  const stream = run(scans(1), 4000);
  expect((await stream.next()).value).toEqual(usage);
  expect((await stream.next()).value).toEqual({
    type: 'op',
    op: { op: 'update_node', id: 'r', text: 'private name' },
  });
  expect(info).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'done', ops: 2 }));
  const children = ids
    .slice(0, 10)
    .map((id, i) => ({ id: 'm' + String(i + 1), text: '节点 ' + id }));
  expect((await stream.next()).value).toStrictEqual({
    type: 'op',
    op: { op: 'add_children', parentId: 'r', children },
  });
  expect(onTruncation).not.toHaveBeenCalled();
  expect((await stream.next()).done).toBe(true);
  expect(onTruncation.mock.calls).toEqual([[true]]);
  expect(tasks).toHaveLength(1);
});

it('keeps a segmented paste atomic under the selected node', async () => {
  const node = {
    scope: 'node' as const,
    targetId: 't',
    title: 'title',
    roots: [{ id: 'r', text: 'map', children: [{ id: 't', text: 'target', children: [] }] }],
  };
  const source = { kind: 'paste' as const, text: 'private\n' + 'x'.repeat(5000) };
  const plan = planMaterial(node, source, 2000);
  expect(plan.strategy).toBe('segmented');
  const turns = Array.from({ length: plan.segments }, (_, index) => [
    {
      type: 'tool-input' as const,
      name: 'record_segment',
      input: { segment: index + 1, summary: 'summary', visuals: [] },
    },
  ]);
  const { run, info, tasks, onTruncation } = trial([...turns, [add]]);
  const stream = run(source, 2000, node);
  expect((await stream.next()).value).toEqual({ ...added, op: { ...added.op, parentId: 't' } });
  expect(info).toHaveBeenCalledTimes(plan.segments + 1);
  expect(tasks).toHaveLength(plan.segments + 1);
  expect((await stream.next()).done).toBe(true);
  expect(onTruncation.mock.calls).toEqual([[false]]);
});
