import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  describeProviderContract,
  PROVIDER_SCENARIOS,
  type ProviderScenarioName,
} from '../../../../../tests/support/provider-contract';
import {
  attempt,
  collectOps,
  counterIds,
  growRequest,
  importRequest,
  opsOf,
  type ProviderHarness,
  request,
  ROOT_ID,
} from '../../../../../tests/support/provider-transport';
import type { TreeOp } from '../../acl/map';
import { GenerationError, generate } from '../../application/generate';
import { generateToolInputSchema } from '../../domain/generate-tool';
import type { GrowAction, ImportScope } from '../../domain/ai-mode';
import {
  ProviderOutputError,
  ProviderRefusedError,
  ProviderTransportError,
} from '../../domain/errors';
import { createMockProvider, type MockScript, mockScriptFor } from './mock';

// Mock harness: the injected script replays the canonical turns by request count across attempts,
// as the real harnesses do, and turns a stalled turn into a wait step whose onWait resolves `waiting`.
function mockHarness(scenario: ProviderScenarioName): ProviderHarness {
  let turns = 0;
  const box: { release?: () => void } = {};
  const waiting = new Promise<void>((resolve) => {
    box.release = resolve;
  });
  const script: MockScript = () => {
    turns += 1;
    const canonical = PROVIDER_SCENARIOS[scenario][turns - 1];
    if (canonical === undefined) throw new Error(`turn ${String(turns)} is not in ${scenario}`);
    if (canonical === 'stall') {
      return { steps: [{ type: 'wait', onWait: () => box.release?.() }], end: 'tool-use' };
    }
    const texts = (canonical.texts ?? []).map((delta) => ({ type: 'text' as const, delta }));
    const calls = canonical.calls.map((input, index) => {
      const name = canonical.names?.[index] ?? 'add_children';
      return { type: 'tool-input' as const, name, input };
    });
    return { steps: [...texts, ...calls], end: canonical.end };
  };
  return {
    provider: createMockProvider({ idFactory: counterIds('srv-'), delayMs: 0, script }),
    turnsRequested: () => turns,
    waiting,
    wire: 'script',
  };
}

describeProviderContract('mock', mockHarness);

function children(op: TreeOp | undefined) {
  if (op?.op !== 'add_children') throw new Error('expected an add_children op');
  return op.children;
}

// Rewrites every id to its first-seen index so two runs compare by texts and tree shape only.
function shapeOf(ops: readonly TreeOp[]) {
  const index = new Map<string, number>([[ROOT_ID, 0]]);
  const local = (id: string) => {
    if (!index.has(id)) index.set(id, index.size);
    return index.get(id);
  };
  return ops.map((op) => ({
    parent: op.op === 'add_children' ? local(op.parentId) : undefined,
    children: children(op).map((child) => ({ id: local(child.id), text: child.text })),
  }));
}

describe('mock provider: default script', () => {
  it('Deterministic skeleton: two runs give 5 ops, 16 nodes, same texts and shape, new ids', async () => {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });

    const one = await attempt(collectOps(provider, request('学习 TypeScript')));
    const two = await attempt(collectOps(provider, request('学习 TypeScript')));

    expect(one.error).toBeUndefined();
    expect(two.error).toBeUndefined();
    expect(one.emitted).toHaveLength(5);
    const ids = (ops: TreeOp[]) => ops.flatMap((op) => children(op).map((child) => child.id));
    expect(ids(one.emitted)).toHaveLength(16);
    expect(ids(two.emitted).filter((id) => ids(one.emitted).includes(id))).toStrictEqual([]);
    expect(shapeOf(two.emitted)).toStrictEqual(shapeOf(one.emitted));
    const [rootOp, ...firstLevelOps] = one.emitted;
    expect(rootOp).toMatchObject({ parentId: ROOT_ID });
    expect(children(rootOp)).toHaveLength(4);
    expect(firstLevelOps.map((op) => (op.op === 'add_children' ? op.parentId : ''))).toStrictEqual(
      children(rootOp).map((child) => child.id),
    );
    for (const op of firstLevelOps) expect(children(op)).toHaveLength(3);
    const texts = one.emitted.flatMap((op) => children(op).map((child) => child.text));
    expect(new Set(texts).size).toBe(16);
  });

  it('gives an unreserved topic the same skeleton whatever the topic says', async () => {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });

    const typescript = await attempt(collectOps(provider, request('学习 TypeScript')));
    const other = await attempt(collectOps(provider, request('mock:unknown')));

    expect(shapeOf(other.emitted)).toStrictEqual(shapeOf(typescript.emitted));
  });

  it('ends turns 1 and 2 on tool use with a natural turn 3 available, so `complete` stops it', () => {
    const script = mockScriptFor(request('学习 TypeScript')[0]);

    expect([script(1).end, script(2).end]).toStrictEqual(['tool-use', 'tool-use']);
    expect(script(3)).toStrictEqual({ steps: [], end: 'natural' });
  });
});

describe('mock provider: reserved topics', () => {
  it('offers more than seven root children to the real Generate assembler and keeps the first seven', () => {
    const [task] = request('mock:over-cap');
    const step = mockScriptFor(task)(1).steps[0];
    if (step?.type !== 'tool-input') throw new Error('expected a root call');
    const offered = generateToolInputSchema.parse(step.input);
    expect(offered.parentId).toBe('root');
    expect(offered.children.length).toBeGreaterThan(7);
    const assembler = task.createAssembler(counterIds('server-'));
    const ops = assembler.assemble(step);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ op: 'add_children', parentId: ROOT_ID });
    expect(children(ops[0]).map((child) => child.text)).toEqual(
      offered.children.slice(0, 7).map((child) => child.text),
    );
    expect(assembler.truncated).toBe(true);
  });

  it('finishes two over-cap attempts with the same tree and fresh ids', async () => {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });
    const run = () => attempt(collectOps(provider, request('mock:over-cap')));
    const one = await run();
    const two = await run();
    const ids = new Set<string>();
    for (const { error, emitted } of [one, two]) {
      expect(error).toBeUndefined();
      expect(emitted.length).toBeGreaterThan(1);
      expect(emitted[0]).toMatchObject({ parentId: ROOT_ID });
      expect(children(emitted[0])).toHaveLength(7);
      for (const op of emitted) {
        for (const child of children(op)) {
          expect(child.id).toMatch(/^id-\d+$/);
          expect(ids.has(child.id)).toBe(false);
          ids.add(child.id);
        }
      }
    }
    expect(shapeOf(two.emitted)).toStrictEqual(shapeOf(one.emitted));
  });

  it('reports truncation only for an exact Generate subject, leaving other modes on their defaults', async () => {
    async function run([task, signal]: ReturnType<typeof request>) {
      const idFactory = counterIds('id-');
      const provider = createMockProvider({ idFactory, delayMs: 0 });
      const assembler = task.createAssembler(idFactory);
      const result = await attempt(
        collectOps(provider, [{ ...task, createAssembler: () => assembler }, signal]),
      );
      expect(result.error).toBeUndefined();
      return { ops: result.emitted, truncated: assembler.truncated };
    }
    const topic = 'mock:over-cap';
    expect((await run(request(topic))).truncated).toBe(true);
    const ordinary = await run(request('学习 TypeScript'));
    expect(ordinary.truncated).toBe(false);
    for (const other of [
      'mock:over-cap ',
      ' mock:over-cap',
      'mock:over-cap-extra',
      'MOCK:OVER-CAP',
    ]) {
      expect(await run(request(other))).toStrictEqual(ordinary);
    }
    expect(await run(growRequest('expand', undefined, topic))).toStrictEqual({
      ops: [growChildOp('add_children', ['展开 1', '展开 2', '展开 3'])],
      truncated: false,
    });
    expect(await run(importRequest('map', topic + '\n正文'))).toStrictEqual({
      ops: [MAP_TITLE, ...importTree(ROOT_ID, 1)],
      truncated: false,
    });
    expect(await run(importRequest('node', topic))).toStrictEqual({
      ops: importTree('grow-target', 1),
      truncated: false,
    });
  });

  it('Scripted mid-stream error: mock:error-after-2 emits 2 ops (7 nodes), then a transport error', async () => {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });

    const result = await attempt(collectOps(provider, request('mock:error-after-2')));

    expect(result.emitted).toHaveLength(2);
    expect(result.emitted.flatMap((op) => children(op))).toHaveLength(7);
    expect(result.error).toBeInstanceOf(ProviderTransportError);
    expect(result.error).toMatchObject({ code: 'provider-error' });
    expect((result.error as Error).message).not.toContain('mock:');
  });

  it('mock:invalid-first gives invalid output on each of two fresh attempts', async () => {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });

    const one = await attempt(collectOps(provider, request('mock:invalid-first')));
    const two = await attempt(collectOps(provider, request('mock:invalid-first')));

    for (const result of [one, two]) {
      expect(result.emitted).toStrictEqual([]);
      expect(result.error).toBeInstanceOf(ProviderOutputError);
      expect(result.error).toMatchObject({ code: 'invalid-output' });
    }
  });

  it('mock:refused refuses with zero ops', async () => {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });

    const result = await attempt(collectOps(provider, request('mock:refused')));

    expect(result.emitted).toStrictEqual([]);
    expect(result.error).toBeInstanceOf(ProviderRefusedError);
    expect(result.error).toMatchObject({ code: 'refused' });
    expect((result.error as Error).message).not.toContain('mock:');
  });

  it('builds a fresh error object for every attempt', async () => {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });

    const one = await attempt(collectOps(provider, request('mock:refused')));
    const two = await attempt(collectOps(provider, request('mock:refused')));

    expect(two.error).not.toBe(one.error);
  });
});

const OLD_CHILDREN = ['旧 1', '旧 2', '旧 3'];
const DEFAULT_CONDENSE: TreeOp[] = [
  { op: 'update_node', id: 'n1', text: '精简 1' },
  { op: 'delete_node', id: 'n2' },
  { op: 'delete_node', id: 'n3' },
];
const CHILD_ACTIONS = [
  ['expand', 'add_children', ['展开 1', '展开 2', '展开 3']],
  ['examples', 'add_children', ['例子 1', '例子 2']],
  ['reframe', 'replace_children', ['角度 1', '角度 2', '角度 3']],
] as const;

function growChildOp(
  op: 'add_children' | 'replace_children',
  texts: readonly string[],
  start = 1,
): TreeOp {
  return {
    op,
    parentId: 'grow-target',
    children: texts.map((text, i) => ({ id: `id-${String(start + i)}`, text })),
  };
}

async function scriptedGrow(action: GrowAction, subject: string, childTexts = OLD_CHILDREN) {
  const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });
  const attempts = vi.spyOn(provider, 'streamEvents');
  const input = growRequest(action, undefined, subject, childTexts);
  const result = await attempt(
    opsOf(
      generate(provider, ...input, { providerId: 'mock', model: 'mock', log: { info: vi.fn() } }),
    ),
  );
  return { ...result, attempts: attempts.mock.calls.length };
}

describe('mock provider: Grow scripts selected by action and subject', () => {
  it.each(CHILD_ACTIONS)('plays the default %s script', async (action, op, texts) => {
    const result = await scriptedGrow(action, '普通目标');
    expect(result.error).toBeUndefined();
    expect(result.emitted).toStrictEqual([growChildOp(op, texts)]);
    expect(result.attempts).toBe(1);
  });

  it('Deterministic expand: two runs have identical texts and disjoint server ids', async () => {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });
    const input = growRequest('expand');
    for (const start of [1, 4]) {
      const result = await attempt(collectOps(provider, input));
      expect(result).toStrictEqual({
        emitted: [growChildOp('add_children', ['展开 1', '展开 2', '展开 3'], start)],
        error: undefined,
      });
    }
  });

  it('default condense updates c1 and deletes c2 and c3 in order', async () => {
    const result = await scriptedGrow('condense', '普通目标');
    expect(result.error).toBeUndefined();
    expect(result.emitted).toStrictEqual(DEFAULT_CONDENSE);
  });

  it.each(CHILD_ACTIONS)('Scripted error after one op: %s', async (action, op, texts) => {
    const result = await scriptedGrow(action, 'mock:error-after-1');
    expect(result.emitted).toStrictEqual([growChildOp(op, texts)]);
    expect(result.error).toBeInstanceOf(GenerationError);
    expect(result.error).toMatchObject({ code: 'provider-error' });
    expect(result.attempts).toBe(1);
  });

  it.each([
    ['旧 1', [{ op: 'update_node', id: 'n1', text: '精简 1' }], 1],
    ['精简 1', [], 2],
  ] as const)(
    'condense error-after-1 with c1=%s keeps all other aliases',
    async (first, ops, attempts) => {
      const result = await scriptedGrow('condense', 'mock:error-after-1', [first, '旧 2', '旧 3']);
      expect(result.emitted).toStrictEqual(ops);
      expect(result.error).toBeInstanceOf(GenerationError);
      expect(result.error).toMatchObject({ code: 'provider-error' });
      expect(result.attempts).toBe(attempts);
    },
  );

  it('keep-all completes successfully without emitting or retrying', async () => {
    const result = await scriptedGrow('condense', 'mock:keep-all', [
      '[c99]',
      '乙',
      '丙',
      '丁',
      '戊',
    ]);
    expect(result.error).toBeUndefined();
    expect(result.emitted).toStrictEqual([]);
    expect(result.attempts).toBe(1);
  });

  it.each([
    ['mock:invalid-first', 'invalid-output', 2],
    ['mock:refused', 'refused', 1],
  ] as const)('%s overrides the Grow action', async (subject, code, attempts) => {
    const result = await scriptedGrow('expand', subject);
    expect(result.emitted).toStrictEqual([]);
    expect(result.error).toMatchObject({ code });
    expect(result.attempts).toBe(attempts);
  });

  it('separates Grow and Generate reserved-text defaults', async () => {
    const grow = await scriptedGrow('expand', 'mock:error-after-2');
    expect(grow.error).toBeUndefined();
    expect(grow.emitted).toStrictEqual([
      growChildOp('add_children', ['展开 1', '展开 2', '展开 3']),
    ]);
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });
    const ordinary = await attempt(collectOps(provider, request('普通主题')));
    expect(ordinary.error).toBeUndefined();
    for (const subject of ['mock:error-after-1', 'mock:keep-all']) {
      const otherMode = await attempt(collectOps(provider, request(subject)));
      expect(otherMode.error).toBeUndefined();
      expect(shapeOf(otherMode.emitted)).toStrictEqual(shapeOf(ordinary.emitted));
    }
  });
});

describe('mock provider: usage and activity', () => {
  // The design fixes no value; the mock's count is pinned here, not imported from mock.ts.
  const USAGE = { type: 'usage', inputTokens: 1200 };

  async function tagsOf(subject: string) {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });
    const tags: unknown[] = [];
    try {
      for await (const event of provider.streamEvents(...request(subject))) {
        tags.push(event.type === 'op' ? 'op' : event);
      }
    } catch (error) {
      tags.push(error);
    }
    return tags;
  }

  it('emits one fixed usage at the start of each turn and an activity before each op', async () => {
    const tags = await tagsOf('学习 TypeScript');

    const step = [{ type: 'activity' }, 'op'];
    expect(tags).toStrictEqual([USAGE, ...step, USAGE, ...step, ...step, ...step, ...step]);
  });

  it('reports the usage of a turn that fails on its first step', async () => {
    const tags = await tagsOf('mock:invalid-first');

    expect(tags).toStrictEqual([USAGE, expect.any(ProviderOutputError)]);
  });

  it('paces a text delta like an op, its activity first', async () => {
    const script: MockScript = () => ({ steps: [{ type: 'text', delta: '好的' }], end: 'natural' });
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0, script });
    const [task, signal] = request('回答');

    const result = await attempt(provider.streamEvents({ ...task, text: 'stream' }, signal));

    const text = { type: 'text', delta: '好的' };
    expect(result.emitted).toStrictEqual([USAGE, { type: 'activity' }, text]);
  });
});

describe('mock provider: per-op delay', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('can stop mock:over-cap after its first paced op', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 150 });
    const input = request('mock:over-cap', controller.signal);
    const ops = collectOps(provider, input)[Symbol.asyncIterator]();
    const first = ops.next();
    await vi.advanceTimersByTimeAsync(150);
    const step = await first;
    if (step.done) throw new Error('expected a first op');
    expect(children(step.value)).toHaveLength(7);
    const reason = new Error('stop');
    const stopped = expect(ops.next()).rejects.toBe(reason);
    await vi.advanceTimersByTimeAsync(149);
    controller.abort(reason);
    await stopped;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('awaits the injected delay before each op', async () => {
    vi.useFakeTimers();
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 150 });
    const ops = collectOps(provider, request('学习 TypeScript'))[Symbol.asyncIterator]();
    let settled = 0;

    const first = ops.next().then((step) => {
      settled += 1;
      return step;
    });
    await vi.advanceTimersByTimeAsync(149);
    expect(settled).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect((await first).done).toBe(false);
    const second = ops.next().then(() => (settled += 1));
    await vi.advanceTimersByTimeAsync(149);
    expect(settled).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await second;
    expect(settled).toBe(2);
  });

  it('paces each condense update and delete at its own 150 ms boundary', async () => {
    vi.useFakeTimers();
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 150 });
    const input = growRequest('condense', undefined, '普通目标', OLD_CHILDREN);
    const seen: TreeOp[] = [];
    const draining = (async () => {
      for await (const op of collectOps(provider, input)) seen.push(op);
    })();
    for (let emitted = 0; emitted < DEFAULT_CONDENSE.length; emitted += 1) {
      await vi.advanceTimersByTimeAsync(149);
      expect(seen).toStrictEqual(DEFAULT_CONDENSE.slice(0, emitted));
      await vi.advanceTimersByTimeAsync(1);
      expect(seen).toStrictEqual(DEFAULT_CONDENSE.slice(0, emitted + 1));
    }
    await draining;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('finishes keep-all at time zero without an op delay', async () => {
    vi.useFakeTimers();
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 150 });
    const input = growRequest('condense', undefined, 'mock:keep-all', OLD_CHILDREN);
    const settled = vi.fn();
    const draining = attempt(collectOps(provider, input)).then(settled);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledWith({ emitted: [], error: undefined });
    await draining;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with signal.reason on an abort during the delay, without waiting it out', async () => {
    vi.useFakeTimers();
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 150 });
    const controller = new AbortController();
    const ops = collectOps(provider, request('学习 TypeScript', controller.signal));
    const pending = ops[Symbol.asyncIterator]().next();
    await vi.advanceTimersByTimeAsync(50);
    const reason = new Error('stop');

    const outcome = expect(pending).rejects.toBe(reason);
    controller.abort(reason);
    await outcome;

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('mock provider: tool names', () => {
  it('names only the task tool in every scripted call, invalid-first included', () => {
    const actions = ['expand', 'examples', 'reframe', 'condense'] as const;
    const tasks = [request('主题')[0], ...actions.map((action) => growRequest(action)[0])];
    for (const task of tasks) {
      for (const subject of [task.subject, 'mock:invalid-first']) {
        const script = mockScriptFor({ ...task, subject });
        const steps = [1, 2].flatMap((turn) => script(turn).steps);
        const names = steps.flatMap((step) => (step.type === 'tool-input' ? [step.name] : []));
        expect(new Set(names)).toStrictEqual(new Set(task.tools.map((tool) => tool.name)));
      }
    }
  });

  it('rejects an unoffered Grow call after a valid first call, without a retry', async () => {
    const script = vi.fn<MockScript>(() => ({
      steps: [
        { type: 'tool-input', name: 'add_children', input: { children: [{ text: '一' }] } },
        { type: 'tool-input', name: 'keep_children', input: { keep: [{ id: 'c1' }] } },
      ],
      end: 'tool-use',
    }));
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0, script });
    const log = { info: vi.fn() };

    const events = generate(provider, ...growRequest('expand'), {
      providerId: 'm',
      model: 'm',
      log,
    });
    const result = await attempt(opsOf(events));

    expect(result.emitted).toHaveLength(1);
    expect(result.error).toMatchObject({ code: 'invalid-output' });
    expect(script).toHaveBeenCalledOnce();
  });
});

// The default Import tree below `target`, ids counted from `start` (ai-provider "Mock Import,
// Chat and Summary scripts are deterministic"): four first-level nodes, three children each, and
// two third-level children under the first second-level node.
function importTree(target: string, start: number): TreeOp[] {
  const id = (offset: number) => `id-${String(start + offset)}`;
  const add = (parentId: string, from: number, texts: readonly string[]): TreeOp => ({
    op: 'add_children',
    parentId,
    children: texts.map((text, i) => ({ id: id(from + i), text })),
  });
  return [
    add(target, 0, ['要点 1', '要点 2', '要点 3', '要点 4']),
    add(id(0), 4, ['要点 1.1', '要点 1.2', '要点 1.3']),
    add(id(1), 7, ['要点 2.1', '要点 2.2', '要点 2.3']),
    add(id(2), 10, ['要点 3.1', '要点 3.2', '要点 3.3']),
    add(id(3), 13, ['要点 4.1', '要点 4.2', '要点 4.3']),
    add(id(4), 16, ['要点 1.1.1', '要点 1.1.2']),
  ];
}
const MAP_TITLE: TreeOp = { op: 'update_node', id: ROOT_ID, text: '导入示例' };
const IMPORT_TARGET = { map: ROOT_ID, node: 'grow-target' } as const;
const SCOPES = ['map', 'node'] as const;

async function scriptedImport(
  scope: ImportScope,
  text: string,
  provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 }),
) {
  // One spy per provider: a second spyOn returns it, so count this run's calls only.
  const attempts = vi.spyOn(provider, 'streamEvents');
  const before = attempts.mock.calls.length;
  const events = generate(provider, ...importRequest(scope, text), {
    providerId: 'mock',
    model: 'mock',
    log: { info: vi.fn() },
  });
  const { emitted, error } = await attempt(events);
  const ops = emitted.flatMap((event) => (event.type === 'op' ? [event.op] : []));
  const usage = emitted.filter((event) => event.type === 'usage').length;
  return { ops, usage, error, attempts: attempts.mock.calls.length - before };
}

describe('mock provider: Import scripts selected by scope and first line', () => {
  it('Deterministic import: map scope sets the title and a three-level tree over two turns, twice', async () => {
    const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });

    const one = await scriptedImport('map', '读书笔记\n第一章', provider);
    const two = await scriptedImport('map', '读书笔记\n第一章', provider);

    expect(one).toStrictEqual({
      ops: [MAP_TITLE, ...importTree(ROOT_ID, 1)],
      usage: 2,
      error: undefined,
      attempts: 1,
    });
    expect(two).toStrictEqual({
      ops: [MAP_TITLE, ...importTree(ROOT_ID, 19)],
      usage: 2,
      error: undefined,
      attempts: 1,
    });
  });

  it('Mock node import sets no title: the tree under the target, ending normally', async () => {
    const result = await scriptedImport('node', '读书笔记');

    expect(result).toStrictEqual({
      ops: importTree('grow-target', 1),
      usage: 2,
      error: undefined,
      attempts: 1,
    });
  });

  it.each(
    SCOPES.flatMap(
      (scope) =>
        [
          [scope, 'mock:invalid-first', 'invalid-output', 2],
          [scope, 'mock:refused', 'refused', 1],
          [scope, 'mock:refused\n其他', 'refused', 1],
        ] as const,
    ),
  )(
    '%s scope: %j ends with %s after %i requests and no op',
    async (scope, text, code, attempts) => {
      const result = await scriptedImport(scope, text);

      expect(result.ops).toStrictEqual([]);
      expect(result.error).toBeInstanceOf(GenerationError);
      expect(result.error).toMatchObject({ code });
      expect(result.attempts).toBe(attempts);
    },
  );

  it.each(SCOPES)(
    'Mock import error after one op (%s scope): one op, then provider-error',
    async (scope) => {
      const result = await scriptedImport(scope, 'mock:error-after-1\n正文');

      expect(result.ops).toStrictEqual(importTree(IMPORT_TARGET[scope], 1).slice(0, 1));
      expect(result.error).toBeInstanceOf(GenerationError);
      expect(result.error).toMatchObject({ code: 'provider-error' });
      expect(result.attempts).toBe(1);
    },
  );

  it.each(['mock:error-after-2', 'mock:keep-all', '其他\nmock:refused'])(
    'plays the default Import script for %j',
    async (text) => {
      const result = await scriptedImport('map', text);

      expect(result.error).toBeUndefined();
      expect(result.ops).toStrictEqual([MAP_TITLE, ...importTree(ROOT_ID, 1)]);
    },
  );

  const SUBJECTS = [
    '读书笔记',
    ...['invalid-first', 'refused', 'error-after-1', 'error-after-2', 'keep-all'].map(
      (s) => `mock:${s}`,
    ),
  ];

  it('no node-scope script names set_title, and every script names only offered tools', () => {
    for (const scope of SCOPES) {
      const [task] = importRequest(scope, '读书笔记');
      const offered = new Set(task.tools.map((tool) => tool.name));
      for (const subject of SUBJECTS) {
        const script = mockScriptFor({ ...task, subject });
        const steps = [1, 2, 3].flatMap((turn) => script(turn).steps);
        const names = steps.flatMap((step) => (step.type === 'tool-input' ? [step.name] : []));
        for (const name of names) expect(offered).toContain(name);
        if (scope === 'node') expect(names).not.toContain('set_title');
      }
    }
  });
});

describe('mock provider: Import idle limit', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // Ten single-child calls under the target in one natural turn, each op paced 30 s apart.
  const steady: MockScript = (turn) => ({
    steps:
      turn === 1
        ? Array.from({ length: 10 }, (_, i) => ({
            type: 'tool-input' as const,
            name: 'add_children',
            input: {
              parentId: 'root',
              children: [{ id: `s${String(i)}`, text: `步骤 ${String(i)}` }],
            },
          }))
        : [],
    end: 'natural',
  });

  // `total` overrides the real task's limit for the negative control; otherwise it runs as built.
  async function timed(settleAt: number, limit?: 'total') {
    vi.useFakeTimers();
    const provider = createMockProvider({
      idFactory: counterIds('id-'),
      delayMs: 30_000,
      script: steady,
    });
    const [task, signal] = importRequest('map', '稳定导入');
    const settled = vi.fn();
    const running = attempt(
      opsOf(
        generate(provider, limit === undefined ? task : { ...task, limit }, signal, {
          providerId: 'mock',
          model: 'mock',
          log: { info: vi.fn() },
        }),
      ),
    ).then((result) => {
      settled();
      return result;
    });
    await vi.advanceTimersByTimeAsync(settleAt - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledOnce();
    return running;
  }

  it('Steady import outlives 120 seconds: an op every 30 s, done at 300 s', async () => {
    const result = await timed(300_000);

    expect(result.error).toBeUndefined();
    expect(result.emitted).toHaveLength(10);
  });

  it('the same import under a total limit times out at 120 s, keeping its ops', async () => {
    const result = await timed(120_000, 'total');

    expect(result.error).toBeInstanceOf(GenerationError);
    expect(result.error).toMatchObject({ code: 'timeout' });
    expect(result.emitted).toHaveLength(3);
  });
});
