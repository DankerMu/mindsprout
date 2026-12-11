import { getEventListeners } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attempt,
  call,
  counterIds,
  framedSse,
  liveSse,
  request,
  type SentRequest,
  sentAt,
  sequence,
} from '../../../../../tests/support/provider-transport';
import { ProviderTransportError } from '../../domain/errors';
import { createOpenAICompatibleProvider } from './openai-compatible';

// ai-provider "User endpoint responses are byte-bounded" (#598): an OpenAI-compatible turn emits one
// `activity` per response-body chunk as it arrives, before the parts parsed from it, whether or not
// the chunk yields a part. Each body here is pushed chunk by chunk by the test, so the order of
// arrivals and events is fixed.
const MODEL = 'fixture-model-598';
const TOPIC = '逐块活动';

function data(delta: object, finishReason: string | null = null): string {
  const choices = [{ index: 0, delta, finish_reason: finishReason }];
  const chunk = { id: 'chatcmpl-598', object: 'chat.completion.chunk', model: MODEL, choices };
  return `data: ${JSON.stringify(chunk)}\n\n`;
}

const ROLE = data({ role: 'assistant', content: '' });
const EMPTY = `data: ${JSON.stringify({ choices: [] })}\n\n`;
const END = [data({}, 'stop'), 'data: [DONE]\n\n'].join('');
const ACTIVITY = { done: false, value: { type: 'activity' } };
const text = (delta: string) => ({ done: false, value: { type: 'text', delta } });

function providerOver(fetch: typeof globalThis.fetch, userEndpoint: boolean) {
  return createOpenAICompatibleProvider({
    model: MODEL,
    baseURL: 'https://activity.example.test/v1',
    apiKey: 'fixture-credential-598',
    idFactory: counterIds('srv-'),
    fetch,
    userEndpoint,
  });
}

// A text-streaming Generate attempt over one pushed body, with its event iterator.
function streaming(userEndpoint: boolean, signal = new AbortController().signal) {
  const body = liveSse();
  const wire = sequence([body.response], (answer) => answer);
  const [task] = request(TOPIC);
  const attempt = providerOver(wire.fetch, userEndpoint).streamEvents(
    { ...task, text: 'stream' },
    signal,
  );
  return { body, sent: wire.sent, events: attempt[Symbol.asyncIterator]() };
}

// A few macrotasks, enough for the SDK's pipeline to read what the body already holds.
async function macrotasks(): Promise<void> {
  for (let tick = 0; tick < 5; tick += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

// Whether `next` is still pending after a few macrotasks, so no event is due yet.
async function pendingAfterMacrotasks(next: Promise<unknown>): Promise<boolean> {
  let settled = false;
  void next.then(
    () => (settled = true),
    () => (settled = true),
  );
  await macrotasks();
  return !settled;
}

// The request's own signal is aborted and keeps no abort listener once the turn has left.
function expectReleased(sent: readonly SentRequest[]) {
  const { signal } = sentAt(sent, 1);
  expect(signal?.aborted).toBe(true);
  if (signal !== undefined) expect(getEventListeners(signal, 'abort')).toHaveLength(0);
}

let unhandled: unknown[];
const onUnhandled = (reason: unknown) => {
  unhandled.push(reason);
};

beforeEach(() => {
  unhandled = [];
  process.on('unhandledRejection', onUnhandled);
});

afterEach(async () => {
  // One macrotask lets a rejection left unobserved (such as an orphaned next()) reach the process.
  await new Promise((resolve) => setTimeout(resolve, 0));
  process.off('unhandledRejection', onUnhandled);
  expect(unhandled).toStrictEqual([]);
});

describe.each([
  ['a user endpoint', true],
  ['the platform', false],
])('OpenAI-compatible adapter: activity per body chunk from %s', (_, userEndpoint) => {
  it('Activity arrives for chunks that carry no part, while the body is held open', async () => {
    const { body, events } = streaming(userEndpoint);

    body.push(ROLE, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY);
    for (let chunk = 0; chunk < 6; chunk += 1)
      await expect(events.next()).resolves.toStrictEqual(ACTIVITY);
    const next = events.next();
    expect(await pendingAfterMacrotasks(next)).toBe(true);

    body.push(data({ content: '继续' }));
    await expect(next).resolves.toStrictEqual(ACTIVITY);
    await expect(events.next()).resolves.toStrictEqual(text('继续'));
    body.push(END);
    body.end();
    await expect(events.next()).resolves.toStrictEqual(ACTIVITY);
    await expect(events.next()).resolves.toStrictEqual({ done: true, value: undefined });
  });

  it('Activity counts body chunks, not frames', async () => {
    const { body, events } = streaming(userEndpoint);
    const third = data({ content: '三' });
    const cut = Math.floor(third.length / 2);

    body.push(ROLE + data({ content: '一' }) + data({ content: '二' }));
    const first: unknown[] = [];
    for (let event = 0; event < 3; event += 1) first.push(await events.next());
    body.push(third.slice(0, cut));
    const second = await events.next();
    body.push(third.slice(cut));
    const last = [await events.next(), await events.next()];

    expect({ first, second, last }).toStrictEqual({
      first: [ACTIVITY, text('一'), text('二')],
      second: ACTIVITY,
      last: [ACTIVITY, text('三')],
    });
    body.push(END);
    body.end();
    await expect(events.next()).resolves.toStrictEqual(ACTIVITY);
    await expect(events.next()).resolves.toStrictEqual({ done: true, value: undefined });
  });

  it('a response with no body has no chunk to count and fails with the fixed error', async () => {
    const wire = sequence([new Response(null, { status: 503 })], (answer) => answer);
    const [task, signal] = request(TOPIC);

    const result = await attempt(
      providerOver(wire.fetch, userEndpoint).streamEvents({ ...task, text: 'stream' }, signal),
    );

    expect(result.emitted).toStrictEqual([]);
    expect(result.error).toBeInstanceOf(ProviderTransportError);
    expect(wire.sent).toHaveLength(1);
  });

  it('a stop through the turn loop during part-less chunks aborts the request and cancels the body', async () => {
    const { body, sent, events } = streaming(userEndpoint);

    body.push(ROLE, EMPTY, EMPTY);
    for (let chunk = 0; chunk < 3; chunk += 1)
      await expect(events.next()).resolves.toStrictEqual(ACTIVITY);
    await expect(events.return?.()).resolves.toStrictEqual({ done: true, value: undefined });

    await vi.waitFor(() => {
      expect(body.cancel).toHaveBeenCalledOnce();
    });
    expectReleased(sent);
  });

  it('a caller abort during part-less chunks ends with its reason and cancels the body', async () => {
    const controller = new AbortController();
    const { body, sent, events } = streaming(userEndpoint, controller.signal);
    const reason = new Error('caller abort');

    body.push(ROLE, EMPTY, EMPTY);
    for (let chunk = 0; chunk < 3; chunk += 1)
      await expect(events.next()).resolves.toStrictEqual(ACTIVITY);
    const next = events.next();
    controller.abort(reason);

    await expect(next).rejects.toBe(reason);
    await vi.waitFor(() => {
      expect(body.cancel).toHaveBeenCalledOnce();
    });
    expectReleased(sent);
    await expect(events.next()).resolves.toStrictEqual({ done: true, value: undefined });
  });
});

// The user transport pipes the body with the request signal; a stop once the SDK has stopped
// reading, its pipeline full of text it has not handed on, must still cancel the original body.
describe('OpenAI-compatible adapter: a stop during text from a user endpoint', () => {
  it('cancels the original body once', async () => {
    const { body, sent, events } = streaming(true);

    body.push(ROLE, ...Array.from({ length: 50 }, (_, index) => data({ content: String(index) })));
    await expect(events.next()).resolves.toStrictEqual(ACTIVITY);
    await macrotasks();
    await expect(events.return?.()).resolves.toStrictEqual({ done: true, value: undefined });

    await vi.waitFor(() => {
      expect(body.cancel).toHaveBeenCalledOnce();
    });
    expectReleased(sent);
  });
});

// ai-provider "Activity precedes buffered ops": a turn's tool call is buffered until its end, so on
// a turn that is still arriving only its chunks' activity reaches the caller.
describe('OpenAI-compatible adapter: activity while a turn buffers', () => {
  // generate() aborts the attempt's signal whenever its consumer stops, as the controller does here.
  it('reports activity while the turn is still buffering; a stop then leaves nothing pending', async () => {
    const args = JSON.stringify(call('root', 'a', 'b'));
    const cut = Math.floor(args.length / 2);
    const head = { index: 0, id: 'call_root', type: 'function' };
    const controller = new AbortController();
    const { body, sent, events } = streaming(false, controller.signal);

    body.push(
      ROLE,
      data({ tool_calls: [{ ...head, function: { name: 'add_children', arguments: '' } }] }),
      data({ tool_calls: [{ index: 0, function: { arguments: args.slice(0, cut) } }] }),
      data({ tool_calls: [{ index: 0, function: { arguments: args.slice(cut) } }] }),
      data({}, 'tool_calls'),
    );
    for (let chunk = 0; chunk < 5; chunk += 1) {
      await expect(events.next()).resolves.toStrictEqual(ACTIVITY);
    }
    await events.return?.();
    controller.abort();

    await expect(events.next()).resolves.toStrictEqual({ done: true, value: undefined });
    expect(sentAt(sent, 1).signal?.aborted).toBe(true);
    await vi.waitFor(() => {
      expect(body.cancel).toHaveBeenCalledOnce();
    });
  });
});

// Composition sets no fetch on the platform provider, which is built once and shared: each turn
// resolves the global fetch when it sends, as the SDK does, and still counts its chunks.
describe('OpenAI-compatible adapter: the platform over the global fetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends through the global fetch current at request time and counts its chunks', async () => {
    const provider = createOpenAICompatibleProvider({
      model: MODEL,
      baseURL: 'https://activity.example.test/v1',
      apiKey: 'fixture-credential-598',
      idFactory: counterIds('srv-'),
    });
    const wire = sequence([framedSse(ROLE + data({ content: '好' }) + END)], (answer) => answer);
    vi.stubGlobal('fetch', vi.fn(wire.fetch));
    const [task, signal] = request(TOPIC);

    const result = await attempt(provider.streamEvents({ ...task, text: 'stream' }, signal));

    expect(result.error).toBeUndefined();
    // Four chunks of one frame each: the role, the text, the finish and [DONE].
    const kinds = result.emitted.map((event) => event.type).sort();
    expect(kinds).toStrictEqual(['activity', 'activity', 'activity', 'activity', 'text']);
    expect(wire.sent).toHaveLength(1);
  });
});
