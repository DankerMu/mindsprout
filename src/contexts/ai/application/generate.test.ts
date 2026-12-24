import { getEventListeners } from 'node:events';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { createLogger } from '@/shared/logger';
import {
  attempt as settle,
  call,
  counterIds,
  importRequest,
  opsOf,
} from '../../../../tests/support/provider-transport';
import type { TreeOp } from '../acl/map';
import {
  type ProviderErrorCode,
  ProviderOutputError,
  ProviderRefusedError,
  ProviderTransportError,
} from '../domain/errors';
import { type GenerationLog, GenerationError, generate } from './generate';
import { generateTask } from './generate-prompt';
import { growTask } from './grow-prompt';
import type { AiEvent, AiTask, Provider } from './provider';
import { runTurnLoop } from './turn-loop';

// Fakes are async-generator providers that honour their signal; timers are Vitest fakes.

const TOPIC = 'My private topic about Project Nightingale';
const ROOT_ID = 'primary-root';
const TASK = generateTask(TOPIC, ROOT_ID);
const PRIVATE_TITLE = 'Private title 466';
const PRIVATE_NODE = 'Private target text 466';
const GROW_TASK = growTask('expand', {
  action: 'expand',
  title: PRIVATE_TITLE,
  targetId: ROOT_ID,
  roots: [{ id: ROOT_ID, text: PRIVATE_NODE, children: [] }],
});
const PROVIDER_ID = 'anthropic';
const MODEL = 'claude-test-model';

// The fixed messages, copied from the fixture (not from generate.ts).
const MESSAGES: Record<ProviderErrorCode, string> = {
  timeout: 'The generation exceeded its time limit',
  'provider-error': 'The AI provider request failed',
  'invalid-output': 'The AI provider returned unusable output',
  refused: 'The AI provider refused the topic',
};

function op(id: string): TreeOp {
  return { op: 'add_children', parentId: ROOT_ID, children: [{ id, text: `text ${id}` }] };
}

type Attempt = Provider['streamEvents'];

// Rejects with the signal's reason once it aborts.
function untilAborted(signal: AbortSignal): Promise<void> {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(signal.reason as Error);
      return;
    }
    signal.addEventListener(
      'abort',
      () => {
        reject(signal.reason as Error);
      },
      { once: true },
    );
  });
}

// One fake attempt: yields its items (a bare op as an op event), then awaits `end`; a rejection
// of `end` fails the attempt.
function attempt(
  items: (TreeOp | AiEvent)[],
  end: (signal: AbortSignal) => Promise<void> = () => Promise.resolve(),
): Attempt {
  return async function* (_task, signal) {
    for (const item of items) yield 'type' in item ? item : { type: 'op', op: item };
    await end(signal);
  };
}

const emits = (...items: (TreeOp | AiEvent)[]): Attempt => attempt(items);

const failsAfter = (error: Error, ...ops: (TreeOp | AiEvent)[]): Attempt =>
  attempt(ops, () => Promise.reject(error));

// Waits on its signal and rejects with signal.reason (the port precondition).
const waitsForAbort = (...ops: TreeOp[]): Attempt => attempt(ops, untilAborted);

// Waits on its signal, then throws a retryable-looking transport error instead of the reason.
const failsWhenAborted = (...ops: TreeOp[]): Attempt =>
  attempt(ops, async (signal) => {
    await untilAborted(signal).catch(() => undefined);
    throw new ProviderTransportError('socket closed after abort');
  });

// Fails with `error` after `ms` on the (fake) clock, without looking at its signal.
const delayedFailure = (ms: number, error: Error): Attempt =>
  attempt([], async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    throw error;
  });

// Resolves after `ms` on the (fake) clock; rejects with the signal's reason once it aborts and
// leaves no timer or listener behind either way.
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

// Yields `event` every `ms`, `count` times, then waits on its signal (never ending by itself).
const pulses = (ms: number, count: number, event: AiEvent = { type: 'activity' }): Attempt =>
  async function* (_task, signal) {
    for (let i = 0; i < count; i += 1) {
      await sleep(ms, signal);
      yield event;
    }
    await untilAborted(signal);
  };

// The real turn loop over a model turn that ends naturally without calling the tool.
const noToolCall: Attempt = async function* (task, signal) {
  const ops = runTurnLoop({
    signal,
    idFactory: () => 'unused-id',
    createAssembler: task.createAssembler,
    maxTurns: task.maxTurns,
    tools: task.tools,
    text: task.text,
    runTurn: () => ({ next: () => Promise.resolve({ done: true, value: 'natural' }) }),
  });
  yield* ops;
};

// Records the request of every streamEvents call; an unscripted attempt is a test failure.
function fakeProvider(...attempts: Attempt[]) {
  const requests: { task: AiTask; signal: AbortSignal }[] = [];
  const provider: Provider = {
    streamEvents(task, signal) {
      requests.push({ task, signal });
      const attempt = attempts[requests.length - 1];
      if (attempt === undefined) throw new Error('unscripted attempt');
      return attempt(task, signal);
    },
  };
  return { provider, requests, signals: () => requests.map((request) => request.signal) };
}

async function drain(events: AsyncIterable<AiEvent>): Promise<{ ops: TreeOp[]; error: unknown }> {
  const out: TreeOp[] = [];
  try {
    for await (const op of opsOf(events)) out.push(op);
    return { ops: out, error: undefined };
  } catch (error) {
    return { ops: out, error };
  }
}

const USAGE: AiEvent = { type: 'usage', inputTokens: 1050 };
const ACTIVITY: AiEvent = { type: 'activity' };
const CHAT_TASK: AiTask = { ...TASK, text: 'stream' };
const SUMMARY_TASK: AiTask = { ...TASK, text: 'collect' };
const text = (delta: string): AiEvent => ({ type: 'text', delta });
const OP_EVENT: AiEvent = { type: 'op', op: op('a') };
// No production builder sets `idle` yet (tasks 3.2, 6.6, 6.7 do).
const IDLE_TASK: AiTask = { ...TASK, limit: 'idle' };
const IDLE_CHAT_TASK: AiTask = { ...IDLE_TASK, text: 'stream' };
const IDLE_SUMMARY_TASK: AiTask = { ...IDLE_TASK, text: 'collect' };

async function collectEvents(events: AsyncIterable<AiEvent>): Promise<AiEvent[]> {
  const out: AiEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

let log: { info: ReturnType<typeof vi.fn<(fields: object) => void>> };
let callerSignals: AbortSignal[];

function callerSignal(signal: AbortSignal = new AbortController().signal): AbortSignal {
  callerSignals.push(signal);
  return signal;
}

function options(timeoutMs?: number) {
  return {
    providerId: PROVIDER_ID,
    model: MODEL,
    log,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
}

type Outcome = 'done' | 'aborted' | ProviderErrorCode;

function expectLogged(
  attempts: number,
  ops: number,
  outcome: Outcome,
  durationMs = 0,
  source: 'platform' | 'user' = 'platform',
  mode: AiTask['mode'] = 'generate',
): void {
  expect(log.info).toHaveBeenCalledTimes(1);
  expect(log.info.mock.calls[0]?.[0]).toStrictEqual({
    event: 'ai.generate',
    mode,
    source,
    provider: PROVIDER_ID,
    model: MODEL,
    attempts,
    ops,
    durationMs,
    outcome,
  });
}

function expectGenerationError(error: unknown, code: ProviderErrorCode): void {
  expect(error).toBeInstanceOf(GenerationError);
  expect(error).toMatchObject({ name: 'GenerationError', code, message: MESSAGES[code] });
  expect((error as Error).cause).toBeUndefined();
}

describe('generate', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    log = { info: vi.fn<(fields: object) => void>() };
    callerSignals = [];
  });

  afterEach(() => {
    // Every exit releases the timer and the caller listener and logs exactly once.
    expect(vi.getTimerCount()).toBe(0);
    for (const signal of callerSignals) expect(getEventListeners(signal, 'abort')).toHaveLength(0);
    expect(log.info).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('emits every op of a successful first attempt and logs done', async () => {
    const fake = fakeProvider(emits(op('a'), op('b')));
    const result = await drain(generate(fake.provider, TASK, callerSignal(), options()));
    expect(result).toEqual({ ops: [op('a'), op('b')], error: undefined });
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.task).toBe(TASK);
    expectLogged(1, 2, 'done');
  });

  it('reports only the completing attempt, even if the retry used no assembler', async () => {
    const onTruncation = vi.fn();
    const fake = fakeProvider(
      (task, signal) => {
        const assembler = task.createAssembler(counterIds('id-'));
        assembler.assemble({
          name: 'add_children',
          input: call('root', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'),
        });
        return failsAfter(new ProviderTransportError('reset'), ACTIVITY)(task, signal);
      },
      emits(op('a')),
    );
    const result = await drain(
      generate(fake.provider, TASK, callerSignal(), { ...options(), onTruncation }),
    );
    expect(result).toStrictEqual({ ops: [op('a')], error: undefined });
    expect(onTruncation).toHaveBeenCalledExactlyOnceWith(false);
    expectLogged(2, 1, 'done');
  });

  it('passes usage on, consumes activity and counts only ops as emitted', async () => {
    const fake = fakeProvider(emits(ACTIVITY, USAGE, ACTIVITY, op('a'), ACTIVITY, op('b')));
    const events = await collectEvents(generate(fake.provider, TASK, callerSignal(), options()));
    expect(events).toStrictEqual([USAGE, { type: 'op', op: op('a') }, { type: 'op', op: op('b') }]);
    expectLogged(1, 2, 'done');
  });

  it('a first attempt that emitted only usage and activity is still retried', async () => {
    const fake = fakeProvider(
      failsAfter(new ProviderTransportError('reset'), ACTIVITY, USAGE, ACTIVITY),
      emits(USAGE, op('a')),
    );
    const events = await collectEvents(generate(fake.provider, TASK, callerSignal(), options()));
    expect(events).toStrictEqual([USAGE, USAGE, { type: 'op', op: op('a') }]);
    expect(fake.requests).toHaveLength(2);
    expectLogged(2, 1, 'done');
  });

  it('logs an explicit user source', async () => {
    const fake = fakeProvider(emits(op('a')));
    const result = await drain(
      generate(fake.provider, TASK, callerSignal(), { ...options(), source: 'user' }),
    );
    expect(result).toEqual({ ops: [op('a')], error: undefined });
    expectLogged(1, 1, 'done', 0, 'user');
  });

  it('retry succeeds: emits the second attempt ops through the same linked signal', async () => {
    const fake = fakeProvider(
      failsAfter(new ProviderTransportError('503')),
      emits(op('a'), op('b')),
    );
    const caller = callerSignal();
    const result = await drain(generate(fake.provider, TASK, caller, options()));
    expect(result).toEqual({ ops: [op('a'), op('b')], error: undefined });
    const [first, second] = fake.signals();
    expect(first).toBe(second);
    expect(first).not.toBe(caller);
    expectLogged(2, 2, 'done');
  });

  it.each([
    ['ProviderOutputError', ProviderOutputError, 'invalid-output'],
    ['ProviderTransportError', ProviderTransportError, 'provider-error'],
  ] as const)(
    'retry exhausted: two %ss before any op end after exactly two calls',
    async (_, ErrorClass, code) => {
      const fake = fakeProvider(
        failsAfter(new ErrorClass('one')),
        failsAfter(new ErrorClass('two')),
      );
      const result = await drain(generate(fake.provider, TASK, callerSignal(), options()));
      expect(result.ops).toEqual([]);
      expectGenerationError(result.error, code);
      expect(fake.requests).toHaveLength(2);
      expectLogged(2, 0, code);
    },
  );

  it.each([
    ['transport failure after two ops', new ProviderTransportError('reset'), 2, 'provider-error'],
    ['invalid output after one op', new ProviderOutputError('bad parent'), 1, 'invalid-output'],
  ] as const)(
    'failure after first op: %s keeps the ops, no retry',
    async (_, error, count, code) => {
      const ops = [op('a'), op('b')].slice(0, count);
      const fake = fakeProvider(failsAfter(error, ...ops), emits(op('retried')));
      const result = await drain(generate(fake.provider, TASK, callerSignal(), options()));
      expect(result.ops).toEqual(ops);
      expectGenerationError(result.error, code);
      expect(fake.requests).toHaveLength(1);
      expectLogged(1, count, code);
    },
  );

  it('refusal before any op ends refused after one call', async () => {
    const fake = fakeProvider(failsAfter(new ProviderRefusedError('declined')), emits(op('a')));
    const result = await drain(generate(fake.provider, TASK, callerSignal(), options()));
    expect(result.ops).toEqual([]);
    expectGenerationError(result.error, 'refused');
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'refused');
  });

  it('no tool call is invalid output: the turn loop zero-op error is retried once', async () => {
    const fake = fakeProvider(noToolCall, emits(op('a')));
    const result = await drain(generate(fake.provider, TASK, callerSignal(), options()));
    expect(result).toEqual({ ops: [op('a')], error: undefined });
    expect(fake.requests).toHaveLength(2);
    expectLogged(2, 1, 'done');
  });

  it('stream task: a transport error after one text delta is not retried and the text stands', async () => {
    const fake = fakeProvider(failsAfter(new ProviderTransportError('reset'), text('好的')));
    const result = await settle(generate(fake.provider, CHAT_TASK, callerSignal(), options()));
    expect(result.emitted).toStrictEqual([text('好的')]);
    expectGenerationError(result.error, 'provider-error');
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'provider-error');
  });

  it('stream task: a transport error before any event is retried once', async () => {
    const fake = fakeProvider(failsAfter(new ProviderTransportError('reset')), emits(text('好的')));
    const result = await settle(generate(fake.provider, CHAT_TASK, callerSignal(), options()));
    expect(result).toStrictEqual({ emitted: [text('好的')], error: undefined });
    expect(fake.requests).toHaveLength(2);
    expectLogged(2, 0, 'done');
  });

  it('collect task: a failed attempt drops its text, and the caller gets only the retry text', async () => {
    const fake = fakeProvider(
      failsAfter(new ProviderTransportError('reset'), USAGE, text('半截')),
      emits(text('完整'), USAGE, text('摘要')),
    );
    const result = await settle(generate(fake.provider, SUMMARY_TASK, callerSignal(), options()));
    expect(result.emitted).toStrictEqual([USAGE, USAGE, text('完整'), text('摘要')]);
    expect(fake.requests).toHaveLength(2);
    expectLogged(2, 0, 'done');
    expect(inspect(log.info.mock.calls, { depth: null })).not.toMatch(/半截|完整|摘要/);
  });

  it.each([
    ['two failures after text end provider-error', new ProviderTransportError('reset'), 2],
    ['a refusal after text ends refused', new ProviderRefusedError('declined'), 1],
  ] as const)('collect task: %s with no text', async (_, error, requests) => {
    const fake = fakeProvider(failsAfter(error, text('半截')), failsAfter(error, text('又半截')));
    const result = await settle(generate(fake.provider, SUMMARY_TASK, callerSignal(), options()));
    expect(result.emitted).toStrictEqual([]);
    expectGenerationError(result.error, error.code);
    expect(fake.requests).toHaveLength(requests);
    expectLogged(requests, 0, error.code);
  });

  it('collect task: a live op then a transport error keeps the op, drops the text, no retry', async () => {
    const fake = fakeProvider(
      failsAfter(new ProviderTransportError('reset'), text('半截'), op('a')),
      emits(text('重试')),
    );
    const result = await settle(generate(fake.provider, SUMMARY_TASK, callerSignal(), options()));
    expect(result.emitted).toStrictEqual([{ type: 'op', op: op('a') }]);
    expectGenerationError(result.error, 'provider-error');
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 1, 'provider-error');
  });

  it('collect task: a caller abort while text is held ends silently with no text', async () => {
    const controller = new AbortController();
    const fake = fakeProvider(attempt([text('半截')], untilAborted), emits(text('重试')));
    const caller = callerSignal(controller.signal);
    const next = generate(fake.provider, SUMMARY_TASK, caller, options()).next();
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await expect(next).resolves.toEqual({ done: true, value: undefined });
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'aborted');
  });

  it('collect task: a timeout while text is held is timeout with no text and no retry', async () => {
    const fake = fakeProvider(attempt([text('半截')], untilAborted), emits(text('重试')));
    const settled = settle(generate(fake.provider, SUMMARY_TASK, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(120_000);
    const result = await settled;
    expect(result.emitted).toStrictEqual([]);
    expectGenerationError(result.error, 'timeout');
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'timeout', 120_000);
  });

  it('collect task: a caller abort while held text is released stops the text', async () => {
    const controller = new AbortController();
    const fake = fakeProvider(emits(text('一'), text('二')));
    const caller = callerSignal(controller.signal);
    const generation = generate(fake.provider, SUMMARY_TASK, caller, options());
    await expect(generation.next()).resolves.toEqual({ done: false, value: text('一') });
    controller.abort();
    await expect(generation.next()).resolves.toEqual({ done: true, value: undefined });
    expectLogged(1, 0, 'aborted');
  });

  it('an unknown error is provider-error with no retry', async () => {
    const fake = fakeProvider(failsAfter(new TypeError('boom')), emits(op('a')));
    const result = await drain(generate(fake.provider, TASK, callerSignal(), options()));
    expectGenerationError(result.error, 'provider-error');
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'provider-error');
  });

  it.each([TASK, GROW_TASK])(
    '$mode time limit aborts one pending attempt at exactly 120 s',
    async (task) => {
      const fake = fakeProvider(waitsForAbort(), emits(op('retried')));
      const completed = vi.fn();
      const settled = drain(generate(fake.provider, task, callerSignal(), options())).then(
        (result) => {
          completed();
          return result;
        },
      );
      await vi.advanceTimersByTimeAsync(119_999);
      expect(completed).not.toHaveBeenCalled();
      expect(fake.signals()[0]?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(fake.signals()[0]?.aborted).toBe(true);
      const result = await settled;
      expect(result.ops).toStrictEqual([]);
      expectGenerationError(result.error, 'timeout');
      expect(fake.requests).toHaveLength(1);
      expectLogged(1, 0, 'timeout', 120_000, 'platform', task.mode);
    },
  );

  it('slow but within the limit: a provider finishing at 60 s ends normally', async () => {
    const fake = fakeProvider(
      attempt([op('a'), op('b')], async (signal) => {
        const delayed = new Promise<void>((resolve) => {
          setTimeout(resolve, 60_000);
        });
        await Promise.race([delayed, untilAborted(signal)]);
      }),
    );
    const settled = drain(generate(fake.provider, TASK, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fake.signals()[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const result = await settled;
    expect(result).toEqual({ ops: [op('a'), op('b')], error: undefined });
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 2, 'done', 60_000);
  });

  it('the time limit spans both attempts', async () => {
    const fake = fakeProvider(
      delayedFailure(20_000, new ProviderTransportError('502')),
      waitsForAbort(),
    );
    const settled = drain(generate(fake.provider, TASK, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fake.requests).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(99_999);
    expect(fake.signals()[1]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.signals()[1]?.aborted).toBe(true);
    const result = await settled;
    expectGenerationError(result.error, 'timeout');
    expectLogged(2, 0, 'timeout', 120_000);
  });

  it('a timeout is never retried, even when the provider throws a retryable error', async () => {
    const fake = fakeProvider(failsWhenAborted(), emits(op('retried')));
    const settled = drain(generate(fake.provider, TASK, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(120_000);
    const result = await settled;
    expectGenerationError(result.error, 'timeout');
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'timeout', 120_000);
  });

  it('honours a custom timeoutMs', async () => {
    const fake = fakeProvider(waitsForAbort(op('a')));
    const settled = drain(generate(fake.provider, TASK, callerSignal(), options(5_000)));
    await vi.advanceTimersByTimeAsync(5_000);
    const result = await settled;
    expect(result.ops).toEqual([op('a')]);
    expectGenerationError(result.error, 'timeout');
    expectLogged(1, 1, 'timeout', 5_000);
  });

  it.each([TASK, GROW_TASK])(
    '$mode total limit times out at 120 s despite steady activity',
    async (task) => {
      const fake = fakeProvider(pulses(25_000, 100), emits(op('retried')));
      const settled = drain(generate(fake.provider, task, callerSignal(), options()));
      await vi.advanceTimersByTimeAsync(119_999);
      expect(fake.signals()[0]?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(fake.signals()[0]?.aborted).toBe(true);
      const result = await settled;
      expectGenerationError(result.error, 'timeout');
      expect(fake.requests).toHaveLength(1);
      expectLogged(1, 0, 'timeout', 120_000, 'platform', task.mode);
    },
  );

  it('an idle task survives 10 minutes of steady activity and times out 120 s after the last event', async () => {
    const fake = fakeProvider(pulses(30_000, 20), emits(op('retried')));
    const settled = settle(generate(fake.provider, IDLE_TASK, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(600_000 + 119_999);
    expect(fake.signals()[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.signals()[0]?.aborted).toBe(true);
    const result = await settled;
    expect(result.emitted).toStrictEqual([]);
    expectGenerationError(result.error, 'timeout');
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'timeout', 720_000);
  });

  it.each<{ kind: string; task: AiTask; event: AiEvent; reached: AiEvent[]; ops: number }>([
    { kind: 'op', task: IDLE_TASK, event: OP_EVENT, reached: [OP_EVENT], ops: 1 },
    { kind: 'usage', task: IDLE_TASK, event: USAGE, reached: [USAGE], ops: 0 },
    { kind: 'activity', task: IDLE_TASK, event: ACTIVITY, reached: [], ops: 0 },
    { kind: 'stream text', task: IDLE_CHAT_TASK, event: text('a'), reached: [text('a')], ops: 0 },
    { kind: 'collect text', task: IDLE_SUMMARY_TASK, event: text('a'), reached: [], ops: 0 },
  ])('an idle task restarts its timer on $kind', async ({ task, event, reached, ops }) => {
    const fake = fakeProvider(pulses(100_000, 1, event));
    const settled = settle(generate(fake.provider, task, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(219_999);
    expect(fake.signals()[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.signals()[0]?.aborted).toBe(true);
    const result = await settled;
    expect(result.emitted).toStrictEqual(reached);
    expectGenerationError(result.error, 'timeout');
    expectLogged(1, ops, 'timeout', 220_000);
  });

  it('an idle task that keeps sending ends normally and leaves no timer', async () => {
    const fake = fakeProvider(async function* (_task, signal) {
      for (const delta of ['t0', 't1', 't2']) {
        await sleep(100_000, signal);
        yield text(delta);
      }
    });
    const settled = settle(generate(fake.provider, IDLE_SUMMARY_TASK, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(300_000);
    const result = await settled;
    expect(result).toStrictEqual({
      emitted: [text('t0'), text('t1'), text('t2')],
      error: undefined,
    });
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'done', 300_000);
  });

  it('starting the retry does not restart the idle timer', async () => {
    const fake = fakeProvider(
      delayedFailure(100_000, new ProviderTransportError('502')),
      waitsForAbort(),
    );
    const settled = drain(generate(fake.provider, IDLE_TASK, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(100_000);
    expect(fake.requests).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(fake.signals()[1]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.signals()[1]?.aborted).toBe(true);
    const result = await settled;
    expectGenerationError(result.error, 'timeout');
    expectLogged(2, 0, 'timeout', 120_000);
  });

  it('an idle first attempt that sends nothing times out at 120 s and is not retried', async () => {
    const fake = fakeProvider(failsWhenAborted(), emits(op('retried')));
    const settled = drain(generate(fake.provider, IDLE_TASK, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(120_000);
    const result = await settled;
    expectGenerationError(result.error, 'timeout');
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'timeout', 120_000);
  });

  it('an event that arrives after the idle timeout does not re-arm the timer', async () => {
    const timersAfterLateEvent: number[] = [];
    const lateEvent: Attempt = async function* (_task, signal) {
      await untilAborted(signal).catch(() => undefined);
      yield ACTIVITY;
      timersAfterLateEvent.push(vi.getTimerCount());
      throw signal.reason as Error;
    };
    const fake = fakeProvider(lateEvent);
    const settled = drain(generate(fake.provider, IDLE_TASK, callerSignal(), options()));
    await vi.advanceTimersByTimeAsync(120_000);
    const result = await settled;
    expect(timersAfterLateEvent).toStrictEqual([0]);
    expectGenerationError(result.error, 'timeout');
    expectLogged(1, 0, 'timeout', 120_000);
  });

  it('an already aborted request returns silently without calling the provider', async () => {
    const fake = fakeProvider(emits(op('a')));
    const result = await drain(
      generate(fake.provider, TASK, callerSignal(AbortSignal.abort()), options()),
    );
    expect(result).toEqual({ ops: [], error: undefined });
    expect(fake.requests).toHaveLength(0);
    expectLogged(0, 0, 'aborted');
  });

  it('a client abort before any op ends silently without retry', async () => {
    const controller = new AbortController();
    const fake = fakeProvider(failsWhenAborted(), emits(op('retried')));
    const generation = generate(fake.provider, TASK, callerSignal(controller.signal), options());
    const next = generation.next();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.requests).toHaveLength(1);
    controller.abort();
    await expect(next).resolves.toEqual({ done: true, value: undefined });
    expect(fake.signals()[0]?.aborted).toBe(true);
    expect(fake.requests).toHaveLength(1);
    expectLogged(1, 0, 'aborted');
  });

  it('a client abort after one op ends silently and keeps the op', async () => {
    const controller = new AbortController();
    const fake = fakeProvider(failsWhenAborted(op('a')), emits(op('retried')));
    const onTruncation = vi.fn();
    const generation = generate(fake.provider, TASK, callerSignal(controller.signal), {
      ...options(),
      onTruncation,
    });
    await expect(generation.next()).resolves.toEqual({
      done: false,
      value: { type: 'op', op: op('a') },
    });
    const next = generation.next();
    controller.abort();
    await expect(next).resolves.toEqual({ done: true, value: undefined });
    expect(fake.requests).toHaveLength(1);
    expect(onTruncation).not.toHaveBeenCalled();
    expectLogged(1, 1, 'aborted');
  });

  it('an early return() by the consumer aborts the provider signal', async () => {
    const fake = fakeProvider(waitsForAbort(op('a'), op('b')));
    const generation = generate(fake.provider, TASK, callerSignal(), options());
    await expect(generation.next()).resolves.toEqual({
      done: false,
      value: { type: 'op', op: op('a') },
    });
    expect(fake.signals()[0]?.aborted).toBe(false);
    await expect(generation.return()).resolves.toEqual({ done: true, value: undefined });
    expect(fake.signals()[0]?.aborted).toBe(true);
    expectLogged(1, 1, 'aborted');
  });

  it('provider HTTP error body withheld: no key, body or topic in the error or the log', async () => {
    const key = 'fixture-credential-299';
    const body = '{"error":{"message":"overloaded","request_id":"req_0123456789"}}';
    const leaky = () => new ProviderTransportError(`HTTP 529 key=${key} body=${body} ${TOPIC}`);
    const fake = fakeProvider(failsAfter(leaky()), failsAfter(leaky()));
    const result = await drain(generate(fake.provider, TASK, callerSignal(), options()));
    expectGenerationError(result.error, 'provider-error');
    const surfaced = inspect(result.error, { depth: null }) + JSON.stringify(log.info.mock.calls);
    for (const secret of [key, body, 'req_0123456789', TOPIC]) {
      expect(surfaced).not.toContain(secret);
    }
    expectLogged(2, 0, 'provider-error');
  });

  it('logs Grow mode without private map text or provider credentials', async () => {
    expect(GROW_TASK.user).toContain(PRIVATE_TITLE);
    expect(GROW_TASK.user).toContain(PRIVATE_NODE);
    const key = 'fixture-credential-grow';
    const fake = fakeProvider(failsAfter(new ProviderRefusedError(`${key} ${GROW_TASK.user}`)));
    const result = await drain(generate(fake.provider, GROW_TASK, callerSignal(), options()));
    expectGenerationError(result.error, 'refused');
    expectLogged(1, 0, 'refused', 0, 'platform', 'grow');
    expect(log.info.mock.calls[0]).toHaveLength(1);
    const logged = inspect(log.info.mock.calls, { depth: null });
    for (const secret of [PRIVATE_TITLE, PRIVATE_NODE, key]) expect(logged).not.toContain(secret);
  });

  it('Import logged without pasted text: a refusal carrying the user turn stays out of the log', async () => {
    const [task] = importRequest('map', '机密材料');
    const key = 'fixture-credential-import';
    const fake = fakeProvider(failsAfter(new ProviderRefusedError(`${key} ${task.user}`)));
    const result = await drain(generate(fake.provider, task, callerSignal(), options()));
    expectGenerationError(result.error, 'refused');
    expectLogged(1, 0, 'refused', 0, 'platform', 'import');
    const logged = inspect(log.info.mock.calls, { depth: null });
    for (const secret of ['机密材料', key]) expect(logged).not.toContain(secret);
  });

  it('logs successful Grow completion without private emitted text or credentials', async () => {
    const key = 'fixture-credential-grow-success';
    const emitted: TreeOp = {
      op: 'add_children',
      parentId: ROOT_ID,
      children: [{ id: 'private-op', text: `${PRIVATE_TITLE} ${PRIVATE_NODE} ${key}` }],
    };
    const fake = fakeProvider(emits(emitted));

    const result = await drain(generate(fake.provider, GROW_TASK, callerSignal(), options()));

    expect(result).toStrictEqual({ ops: [emitted], error: undefined });
    expectLogged(1, 1, 'done', 0, 'platform', 'grow');
    expect(log.info.mock.calls[0]).toHaveLength(1);
    const logged = inspect(log.info.mock.calls, { depth: null });
    for (const secret of [PRIVATE_TITLE, PRIVATE_NODE, key]) expect(logged).not.toContain(secret);
  });
});

describe('GenerationLog', () => {
  it('accepts the shared pino logger', async () => {
    const shared = createLogger('silent');
    expectTypeOf(shared).toExtend<GenerationLog>();
    const fake = fakeProvider(emits(op('a')));
    const signal = new AbortController().signal;
    const result = await drain(
      generate(fake.provider, TASK, signal, { providerId: PROVIDER_ID, model: MODEL, log: shared }),
    );
    expect(result).toEqual({ ops: [op('a')], error: undefined });
  });
});
