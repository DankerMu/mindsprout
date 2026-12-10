import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  attempt,
  counterIds,
  summaryRequest,
} from '../../../../../tests/support/provider-transport';
import { GenerationError, generate } from '../../application/generate';
import type { ChatTurnText } from '../../domain/chat-turn';
import { ProviderRefusedError, ProviderTransportError } from '../../domain/errors';
import { createMockProvider, type MockScript } from './mock';

// The mock Summary script (ai-provider "Mock Import, Chat and Summary scripts are deterministic")
// and the Summary consequence of the retry rule ("Failed attempts retry once only before the first
// op"), each with the real summaryTask. SUMMARY is the script's fixed text, pinned here rather
// than imported from mock.ts.
const SUMMARY = { type: 'text', delta: '这是此前对话的摘要。' };
const USAGE = { type: 'usage', inputTokens: 1200 };
const ACTIVITY = { type: 'activity' };

const turn = (userText: string, assistantText = '好的'): ChatTurnText => ({
  userText,
  assistantText,
});

function mockOf(script?: MockScript) {
  const options = { idFactory: counterIds('id-'), delayMs: 0 };
  const provider = createMockProvider(script === undefined ? options : { ...options, script });
  return { provider, calls: vi.spyOn(provider, 'streamEvents') };
}

// One Summary through generate(): what reached the caller besides usage, how it ended and how many
// attempts the provider saw.
async function summarise(
  turns: readonly ChatTurnText[],
  { provider, calls } = mockOf(),
  previous: string | null = null,
) {
  const log = { info: vi.fn<(fields: object) => void>() };
  const events = generate(provider, ...summaryRequest(previous, turns), {
    ...{ providerId: 'mock', model: 'mock', log },
  });
  const { emitted, error } = await attempt(events);
  const said = emitted.filter((event) => event.type !== 'usage');
  return { said, error, attempts: calls.mock.calls.length, logged: log.info.mock.calls[0]?.[0] };
}

const DONE = {
  said: [SUMMARY],
  error: undefined,
  attempts: 1,
  logged: expect.objectContaining({ mode: 'summary', attempts: 1, outcome: 'done' }) as unknown,
};

describe('mock provider: the Summary script', () => {
  it('Mock summary: two runs emit the fixed summary text and no op', async () => {
    const turns = [turn('先前提问', '先前回答'), turn('再次提问')];

    expect(await summarise(turns)).toStrictEqual(DONE);
    expect(await summarise(turns, mockOf(), '旧摘要')).toStrictEqual(DONE);
  });

  it('one attempt: a fixed usage, then an activity before the text, in one turn', async () => {
    const { provider } = mockOf();

    const result = await attempt(provider.streamEvents(...summaryRequest(null, [turn('提问')])));

    expect(result).toStrictEqual({ emitted: [USAGE, ACTIVITY, SUMMARY], error: undefined });
  });

  it.each([
    ['the marker only in a reply', [turn('提问', 'mock:summary-fails')], null],
    ['the marker only in the previous summary', [turn('提问')], 'mock:summary-fails'],
    ['a marker with a prefix', [turn('xmock:summary-fails')], null],
    ['a late marker with a suffix', [turn('mock:summary-fails-late ')], null],
    ['mock:refused', [turn('mock:refused')], null],
    ['mock:invalid-first', [turn('mock:invalid-first')], null],
    ['mock:error-after-1', [turn('mock:error-after-1')], null],
  ] as const)('plays the fixed summary for %s', async (_, turns, previous) => {
    expect(await summarise(turns, mockOf(), previous)).toStrictEqual(DONE);
  });

  it.each([
    ['Mock summary failure: the second of three turns', ['甲', 'mock:summary-fails', '乙']],
    ['Mock summary failure after text', ['mock:summary-fails-late']],
    ['a marker line inside a multi-line user text', ['前文\nmock:summary-fails']],
  ])('%s ends with provider-error after two requests and no text', async (_, users) => {
    const result = await summarise(users.map((user) => turn(user)));

    expect(result.said).toStrictEqual([]);
    expect(result.error).toBeInstanceOf(GenerationError);
    expect(result.error).toMatchObject({ code: 'provider-error' });
    expect(result.attempts).toBe(2);
    expect(result.logged).toMatchObject({
      mode: 'summary',
      attempts: 2,
      outcome: 'provider-error',
    });
  });

  it.each([
    ['mock:summary-fails fails before any text', ['mock:summary-fails'], [USAGE]],
    [
      'mock:summary-fails-late emits one delta',
      ['mock:summary-fails-late'],
      [USAGE, ACTIVITY, SUMMARY],
    ],
    ['both markers: fails wins', ['mock:summary-fails-late', 'mock:summary-fails'], [USAGE]],
  ])('each attempt: %s, then a transport error', async (_, users, emitted) => {
    const { provider } = mockOf();
    const input = summaryRequest(
      null,
      users.map((user) => turn(user)),
    );

    const result = await attempt(provider.streamEvents(...input));

    expect(result.emitted).toStrictEqual(emitted);
    expect(result.error).toBeInstanceOf(ProviderTransportError);
  });
});

type Steps = ReturnType<MockScript>['steps'];

// Attempt n plays steps[n - 1]; maxTurns 1 makes every script call a new attempt.
function attempts(...steps: Steps[]): MockScript {
  let played = 0;
  return () => {
    played += 1;
    return { steps: steps[played - 1] ?? [], end: 'natural' };
  };
}

const text = (delta: string) => ({ type: 'text', delta }) as const;
const transportError = { type: 'error', error: new ProviderTransportError('mock failed') } as const;

describe('mock provider: the Summary retry rule through the script seam', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('Summary retried after partial text: the caller receives 完整摘要 only', async () => {
    const script = attempts([text('半截'), transportError], [text('完整摘要')]);

    const result = await summarise([turn('提问')], mockOf(script));

    expect(result).toMatchObject({ said: [text('完整摘要')], error: undefined, attempts: 2 });
  });

  it('Summary fails after text on both attempts: provider-error, two requests, no text', async () => {
    const failing = [text('半截'), transportError];
    const script = attempts(failing, failing, [text('第三次')]);

    const result = await summarise([turn('提问')], mockOf(script));

    expect(result.said).toStrictEqual([]);
    expect(result.error).toMatchObject({ code: 'provider-error' });
    expect(result.attempts).toBe(2);
  });

  it('Summary refusal is not retried: refused after one request, no text', async () => {
    const refusal = { type: 'error', error: new ProviderRefusedError('mock refused') } as const;
    const script = attempts([text('半截'), refusal], [text('完整摘要')]);

    const result = await summarise([turn('提问')], mockOf(script));

    expect(result).toMatchObject({ said: [], error: { code: 'refused' }, attempts: 1 });
  });

  it('Timeout is not retried: 120 s idle before any text aborts the one request', async () => {
    vi.useFakeTimers();
    const mock = mockOf(attempts([{ type: 'wait', onWait: () => undefined }]));
    const settled = vi.fn();
    const running = summarise([turn('提问')], mock).finally(settled);

    await vi.advanceTimersByTimeAsync(119_999);
    expect(settled).not.toHaveBeenCalled();
    expect(mock.calls.mock.calls[0]?.[1].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const result = await running;

    expect(mock.calls.mock.calls[0]?.[1].aborted).toBe(true);
    expect(result).toMatchObject({ said: [], error: { code: 'timeout' }, attempts: 1 });
  });
});
