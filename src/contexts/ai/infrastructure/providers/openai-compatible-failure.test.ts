import { getEventListeners } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attempt,
  call,
  collectOps,
  counterIds,
  framedSse,
  invalidSuccesses,
  opsOf,
  request,
  type SentRequest,
  sentAt,
  sequence,
} from '../../../../../tests/support/provider-transport';
import { GenerationError, generate } from '../../application/generate';
import type { AiEvent } from '../../application/provider';
import { ProviderTransportError } from '../../domain/errors';
import { createOpenAICompatibleProvider } from './openai-compatible';

// ai-provider "A failed stream is not read to its end": the turn stops reading at its first
// `error` part and aborts its request, so the SDK never turns the rest of an untrusted body into
// error parts it keeps until the turn ends (#599).
const MODEL = 'fixture-model-599';
const TOPIC = '失败的流';
const FAILED = 'OpenAI-compatible request failed';
// The most body pulls a failed turn may take: 5x the 10 (user endpoint) and 9 (platform) measured
// with ai 7.0.181 on Node 24.13.1 and 22.23.2, after invalid frames and after part-less chunks
// alike, far below the over 2,000 pulls a body read to its end takes. The count follows the SDK's
// pipeline depth, so an `ai` upgrade may need it measured again.
const MAX_PULLS = 50;

function data(delta: object, finishReason: string | null = null): string {
  const choices = [{ index: 0, delta, finish_reason: finishReason }];
  const chunk = { id: 'chatcmpl-599', object: 'chat.completion.chunk', model: MODEL, choices };
  return `data: ${JSON.stringify(chunk)}\n\n`;
}

const HEAD = data({ role: 'assistant', content: '' });
const SSE_INIT = { status: 200, headers: { 'content-type': 'text/event-stream' } };
// A valid tool-calls turn served only if the failed turn wrongly leads to a second request.
const SENTINEL = [
  HEAD,
  data({
    tool_calls: [
      {
        index: 0,
        id: 'call_sentinel',
        type: 'function',
        function: { name: 'add_children', arguments: JSON.stringify(call('root', 'a')) },
      },
    ],
  }),
  data({}, 'tool_calls'),
  'data: [DONE]\n\n',
].join('');

// A held body ends only when its request signal aborts; `started` reports that it waits.
function respond(
  answer: Response | 'stall',
  signal: AbortSignal | undefined,
  started: () => void,
): Response {
  if (answer instanceof Response) return answer;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      signal?.addEventListener(
        'abort',
        () => {
          controller.error(signal.reason);
        },
        { once: true },
      );
      started();
    },
  });
  return new Response(body, SSE_INIT);
}

function providerOver(fetch: typeof globalThis.fetch, userEndpoint: boolean) {
  return createOpenAICompatibleProvider({
    model: MODEL,
    baseURL: 'https://failure.example.test/v1',
    apiKey: 'fixture-credential-599',
    idFactory: counterIds('srv-'),
    fetch,
    userEndpoint,
  });
}

// The request's own signal is aborted and keeps no abort listener once the turn has ended.
function expectReleased(sent: readonly SentRequest[], turn: number) {
  const { signal } = sentAt(sent, turn);
  expect(signal?.aborted).toBe(true);
  if (signal !== undefined) expect(getEventListeners(signal, 'abort')).toHaveLength(0);
}

let unhandled: unknown[];
const onUnhandled = (reason: unknown) => {
  unhandled.push(reason);
};
let logged: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  unhandled = [];
  process.on('unhandledRejection', onUnhandled);
  logged = (['error', 'warn', 'log'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );
});

afterEach(async () => {
  // One macrotask lets a rejection the SDK left unobserved reach the process.
  await new Promise((resolve) => setTimeout(resolve, 0));
  process.off('unhandledRejection', onUnhandled);
  expect(unhandled).toStrictEqual([]);
  for (const spy of logged) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

describe.each([
  ['a user endpoint', true],
  ['the platform', false],
])('OpenAI-compatible adapter: a failed stream from %s', (_, userEndpoint) => {
  // After the invalid frame: more invalid frames, or chunks the SDK parses into no part, which keep
  // counting activity after the error part has settled.
  it.each([
    ['invalid frames', 'data:{}\n\n'],
    ['part-less chunks', 'data: {"choices":[]}\n\n'],
  ])(
    'stops reading at the first invalid frame before %s, cancels the body and sends one request',
    async (_tail, rest) => {
      const [reply] = invalidSuccesses(HEAD, 1, 2001, rest);
      if (reply === undefined) throw new Error('no reply');
      const wire = sequence([reply.response, new Response(SENTINEL, SSE_INIT)], respond);

      const result = await attempt(
        collectOps(providerOver(wire.fetch, userEndpoint), request(TOPIC)),
      );

      expect(result.emitted).toStrictEqual([]);
      expect(result.error).toBeInstanceOf(ProviderTransportError);
      expect(result.error).toMatchObject({ message: FAILED });
      expect((result.error as Error).cause).toBeUndefined();
      expect(wire.sent).toHaveLength(1);
      await vi.waitFor(() => {
        expect(reply.cancel).toHaveBeenCalledOnce();
      });
      expect(reply.pull.mock.calls.length).toBeLessThanOrEqual(MAX_PULLS);
      expectReleased(wire.sent, 1);
    },
  );

  it('yields no text and no usage that arrive after the invalid frame', async () => {
    const usage = {
      id: 'chatcmpl-599',
      object: 'chat.completion.chunk',
      model: MODEL,
      choices: [],
    };
    const late = [
      HEAD,
      'data:{}\n\n',
      data({ content: '迟到的文字' }),
      data({}, 'stop'),
      `data: ${JSON.stringify({ ...usage, usage: { prompt_tokens: 1000 } })}\n\n`,
      'data: [DONE]\n\n',
    ].join('');
    const wire = sequence([framedSse(late)], respond);
    const [task, signal] = request(TOPIC);
    const provider = providerOver(wire.fetch, userEndpoint);

    const result = await attempt<AiEvent>(
      provider.streamEvents({ ...task, text: 'stream' }, signal),
    );

    // One activity per body chunk read: at least the head frame and the invalid frame before its
    // error; the SDK's pipeline may have read a few chunks ahead, but nothing they carry is yielded.
    const kinds = result.emitted.map((event) => event.type);
    expect(kinds.length).toBeGreaterThanOrEqual(2);
    expect(kinds).toStrictEqual(Array<string>(kinds.length).fill('activity'));
    expect(result.error).toBeInstanceOf(ProviderTransportError);
    expect(result.error).toMatchObject({ message: FAILED });
    expectReleased(wire.sent, 1);
  });
});

describe('OpenAI-compatible adapter: a failed stream through generate()', () => {
  it('requests an all-invalid response twice, cancels both bodies and ends with provider-error', async () => {
    const replies = invalidSuccesses(HEAD);
    const wire = sequence(
      replies.map(({ response }) => response),
      respond,
    );
    const log = { info: vi.fn() };

    const result = await attempt(
      opsOf(
        generate(providerOver(wire.fetch, true), ...request(TOPIC), {
          ...{ providerId: 'openai-compatible', model: MODEL, log, source: 'user' },
        }),
      ),
    );

    expect(result.emitted).toStrictEqual([]);
    expect(result.error).toBeInstanceOf(GenerationError);
    expect(result.error).toMatchObject({ code: 'provider-error' });
    expect(wire.sent).toHaveLength(2);
    for (const { pull, cancel } of replies) {
      await vi.waitFor(() => {
        expect(cancel).toHaveBeenCalledOnce();
      });
      expect(pull.mock.calls.length).toBeLessThanOrEqual(MAX_PULLS);
    }
    expectReleased(wire.sent, 1);
    expectReleased(wire.sent, 2);
    expect(log.info.mock.calls[0]?.[0]).toMatchObject({ attempts: 2, outcome: 'provider-error' });
  });
});

describe('OpenAI-compatible adapter: a caller abort during the turn', () => {
  it('still ends the turn with the caller reason and aborts its one request', async () => {
    const wire = sequence(['stall' as const], respond);
    const controller = new AbortController();
    const pending = attempt(
      collectOps(providerOver(wire.fetch, false), request(TOPIC, controller.signal)),
    );
    await wire.waiting;
    const reason = new Error('caller abort');

    controller.abort(reason);
    const result = await pending;

    expect(result.emitted).toStrictEqual([]);
    expect(result.error).toBe(reason);
    expect(wire.sent).toHaveLength(1);
    expectReleased(wire.sent, 1);
  });
});
