import { getEventListeners } from 'node:events';
import { inspect } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  attempt,
  growRequest,
  importRequest,
  request,
} from '../../../../tests/support/provider-transport';
import {
  MaterialError,
  ProviderOutputError,
  ProviderRefusedError,
  ProviderTransportError,
} from '../domain/errors';
import { generate, GenerationError } from './generate';
import type { AiEvent, Provider } from './provider';

const [task] = importRequest('map', 'private report');
const staged: AiEvent = { type: 'op', op: { op: 'update_node', id: 'r', text: 'staged' } };

const streamEvents = vi.fn<Provider['streamEvents']>();
const log = { info: vi.fn() };
const defaults = { providerId: 'test', model: 'test-model', log };
const material = { ...defaults, material: true } as const;
let caller: AbortController;

function fail(error: Error, ...events: AiEvent[]) {
  streamEvents.mockImplementationOnce(async function* () {
    yield* events;
    await Promise.reject(error);
  });
}

function run() {
  return attempt(generate({ streamEvents }, task, caller.signal, material));
}

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  streamEvents.mockReset();
  log.info.mockClear();
  caller = new AbortController();
});

afterEach(() => {
  expect(vi.getTimerCount()).toBe(0);
  expect(getEventListeners(caller.signal, 'abort')).toHaveLength(0);
  expect(log.info).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});

it.each([
  ['vision-unavailable', 'The selected model cannot process images'],
  ['material-incomplete', 'The model did not cover the complete material'],
  ['material-too-large', 'The material exceeds the model context limit'],
] as const)('surfaces %s once without disclosure or retry', async (code, message) => {
  const failure = Object.assign(new MaterialError(code), {
    code: 'private field',
    message: task.user,
    cause: new Error('private cause'),
  });
  fail(failure, { type: 'activity' });
  const onTruncation = vi.fn();
  const { emitted, error } = await attempt(
    generate({ streamEvents }, task, caller.signal, { ...material, onTruncation }),
  );
  expect(error).toBeInstanceOf(GenerationError);
  expect(error).toMatchObject({ name: 'GenerationError', code, message });
  expect(error).not.toHaveProperty('cause');
  expect(emitted).toEqual([]);
  expect(streamEvents).toHaveBeenCalledTimes(1);
  expect(onTruncation).not.toHaveBeenCalled();
  expect(log.info).toHaveBeenCalledWith({
    event: 'ai.generate',
    mode: 'import',
    provider: 'test',
    model: 'test-model',
    source: 'platform',
    attempts: 1,
    ops: 0,
    durationMs: 0,
    outcome: code,
  });
  expect(inspect([error, log.info.mock.calls], { depth: null })).not.toContain('private');
});

it.each([task, request('topic')[0], growRequest('expand')[0]])(
  'keeps $mode on its legacy wire contract',
  async (legacy) => {
    fail(new MaterialError('vision-unavailable'));
    const config = legacy.mode === 'import' ? defaults : material;
    const { error } = await attempt(generate({ streamEvents }, legacy, caller.signal, config));
    expect(error).toMatchObject({ code: 'provider-error' });
    expect(log.info).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'provider-error' }));
    expect(streamEvents).toHaveBeenCalledTimes(1);
  },
);

it.each([
  ['malformed wire JSON', new ProviderOutputError('invalid JSON')],
  ['transport error', new ProviderTransportError('interrupted')],
] as const)('retries %s before output but stops at missing evidence', async (_, first) => {
  fail(first, { type: 'activity' });
  fail(new MaterialError('material-incomplete'));
  const { emitted, error } = await run();
  expect(emitted).toEqual([]);
  expect(error).toMatchObject({ code: 'material-incomplete' });
  expect(streamEvents).toHaveBeenCalledTimes(2);
  expect(log.info).toHaveBeenCalledWith(
    expect.objectContaining({ attempts: 2, outcome: 'material-incomplete' }),
  );
});

it.each([
  [new MaterialError('material-incomplete'), 'material-incomplete'],
  [new ProviderTransportError('reset'), 'provider-error'],
  [new ProviderOutputError('bad JSON'), 'invalid-output'],
  [new ProviderRefusedError('declined'), 'refused'],
  [new Error('untrusted'), 'provider-error'],
] as const)('ignores a forged code on %o after staging an op', async (error, code) => {
  fail(Object.assign(error, { code: 'vision-unavailable' }), staged);
  const result = await run();
  expect(result.emitted).toEqual([staged]);
  expect(result.error).toMatchObject({ code });
  expect(streamEvents).toHaveBeenCalledTimes(1);
  expect(log.info).toHaveBeenCalledWith(expect.objectContaining({ ops: 1, outcome: code }));
});

it.each(['timeout', 'aborted'] as const)(
  '%s wins a race with a terminal material signal',
  async (outcome) => {
    streamEvents.mockImplementationOnce(async function* (_, signal) {
      yield { type: 'activity' };
      await new Promise<void>((done) => {
        signal.addEventListener(
          'abort',
          () => {
            done();
          },
          { once: true },
        );
      });
      if (outcome === 'aborted') caller.abort();
      throw new MaterialError('material-incomplete');
    });
    const result = run();
    await vi.advanceTimersByTimeAsync(120_000);
    const { error } = await result;
    if (outcome === 'aborted') expect(error).toBeUndefined();
    else expect(error).toMatchObject({ code: 'timeout' });
    expect(streamEvents).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledWith(
      expect.objectContaining({ outcome, durationMs: 120_000 }),
    );
  },
);
