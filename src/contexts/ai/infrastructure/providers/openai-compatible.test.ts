import { tracingChannel } from 'node:diagnostics_channel';
import { getEventListeners } from 'node:events';
import { registerTelemetry, type streamText, type Telemetry } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeRealProviderContract } from '../../../../../tests/support/provider-contract';
import {
  attempt,
  call,
  collectOps,
  counterIds,
  opsOf,
  request,
  type SentRequest,
  sentAt,
  sequence,
  type ToolCall,
} from '../../../../../tests/support/provider-transport';
import type { TreeOp } from '../../acl/map';
import type { AiEvent } from '../../application/provider';
import { GenerationError, generate } from '../../application/generate';
import {
  GENERATE_SYSTEM_PROMPT,
  GENERATE_TOOL_DEFINITION,
} from '../../application/generate-prompt';
import {
  ProviderOutputError,
  ProviderRefusedError,
  ProviderTransportError,
} from '../../domain/errors';
import { createOpenAICompatibleProvider } from './openai-compatible';

// A pass-through at the SDK seam: the real `streamText` runs unchanged; only its results are kept,
// so a test can replay the parts the SDK buffered for a turn.
const sdk = vi.hoisted(() => ({ results: [] as { stream: AsyncIterable<{ type: string }> }[] }));
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<{ streamText: typeof streamText }>();
  return {
    ...actual,
    streamText: (...args: Parameters<typeof actual.streamText>) => {
      const result = actual.streamText(...args);
      sdk.results.push(result);
      return result;
    },
  };
});

// Hand-authored chat-completions SSE fixtures (OpenAI streaming wire format: `data:` chunks whose
// `choices[0].delta.tool_calls` carry `index`, `id`, `function.name` and `arguments` fragments, a
// chunk with `finish_reason`, then `data: [DONE]`). They are served through the injected `fetch`
// under the real AI SDK; each fetch call is one model turn.

// One wire tool call: its id and its raw `arguments` text (valid, truncated or malformed JSON).
interface WireCall {
  id: string;
  args: string;
  name?: string;
}

const API_KEY = 'fixture-credential-301';
const MODEL = 'deepseek-v4.1-flash-1017';
const BASE_URL = 'https://gateway.example.test/v1';
const TOPIC = '学习 TypeScript';
const TOOL_NAME = GENERATE_TOOL_DEFINITION.name;
const SSE_INIT = { status: 200, headers: { 'content-type': 'text/event-stream' } };
const DONE = 'data: [DONE]\n\n';

function wire(id: string, input: ToolCall): WireCall {
  return { id, args: JSON.stringify(input) };
}

function data(delta: object, finishReason: string | null = null): string {
  const chunk = {
    id: 'chatcmpl-fixture',
    object: 'chat.completion.chunk',
    created: 1764201600,
    model: MODEL,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
  return `data: ${JSON.stringify(chunk)}\n\n`;
}

// The first delta names the call with empty arguments; the arguments follow in two fragments, so
// the SDK must accumulate them by `index`.
function toolCallChunks(index: number, { id, args, name = TOOL_NAME }: WireCall): string[] {
  const cut = Math.floor(args.length / 2);
  return [
    data({ tool_calls: [{ index, id, type: 'function', function: { name, arguments: '' } }] }),
    ...[args.slice(0, cut), args.slice(cut)].map((fragment) =>
      data({ tool_calls: [{ index, function: { arguments: fragment } }] }),
    ),
  ];
}

// A whole turn body. `finish` null sends no `finish_reason` chunk; `done` false omits `[DONE]`.
function turnSse(
  calls: readonly WireCall[],
  finish: string | null,
  { lead = [], done = true }: { lead?: object[]; done?: boolean } = {},
): string {
  return [
    data({ role: 'assistant', content: '' }),
    ...lead.map((delta) => data(delta)),
    ...calls.flatMap((wireCall, index) => toolCallChunks(index, wireCall)),
    ...(finish === null ? [] : [data({}, finish)]),
    ...(done ? [DONE] : []),
  ].join('');
}

// A string is a whole SSE body; `stall` holds its body open, sending nothing, and errors it when
// the request's init.signal aborts; `broken` sends its prefix and then fails the body read.
type Reply = string | Response | { stall: true } | { broken: string };

const BODY_FAILURE = 'socket-reset-marker';

function heldBody(signal: AbortSignal | undefined, started: () => void) {
  return new ReadableStream<Uint8Array>({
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
}

function brokenBody(prefix: string) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(prefix));
      controller.error(new Error(BODY_FAILURE));
    },
  });
}

// A stalled turn ends on abort both through its body (init.signal errors it) and through the
// SDK's own abort handling, which cancels its read; only the recorded init.signal shows the wire
// abort.
function respond(answer: Reply, signal: AbortSignal | undefined, started: () => void): Response {
  if (answer instanceof Response) return answer;
  if (typeof answer === 'string') return new Response(answer, SSE_INIT);
  if ('broken' in answer) return new Response(brokenBody(answer.broken), SSE_INIT);
  return new Response(heldBody(signal, started), SSE_INIT);
}

function providerOver(fetch: typeof globalThis.fetch, withKey = true, userEndpoint = false) {
  return createOpenAICompatibleProvider({
    ...(withKey ? { apiKey: API_KEY } : {}),
    model: MODEL,
    baseURL: BASE_URL,
    idFactory: counterIds('srv-'),
    fetch,
    ...(userEndpoint ? { userEndpoint: true } : {}),
  });
}

const ROOT_CALL = call('root', 'a', 'b');
const ROOT_WIRE = wire('call_root', ROOT_CALL);
const ROOT_TURN = turnSse([ROOT_WIRE], 'tool_calls');

// One fixture turn with a sentinel tool-calls turn behind it, so a second request is counted.
async function oneTurn(reply: Reply) {
  const { fetch, sent } = sequence([reply, ROOT_TURN], respond);
  const result = await attempt(collectOps(providerOver(fetch), request(TOPIC)));
  return { ...result, sent };
}

// Every test runs with a global fetch that throws and console methods that record: the adapter
// must reach the network only through the injected fetch (never the AI gateway) and log nothing.
let globalFetch: ReturnType<typeof vi.fn>;
let logged: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  sdk.results.length = 0;
  globalFetch = vi.fn(() => {
    throw new Error('global fetch is not a transport');
  });
  vi.stubGlobal('fetch', globalFetch);
  logged = (['error', 'warn', 'log'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  expect(globalFetch).not.toHaveBeenCalled();
  for (const spy of logged) expect(spy).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

for (const withKey of [true, false]) {
  describeRealProviderContract<Reply>({
    name: withKey ? 'openai-compatible' : 'openai-compatible without a key',
    protocol: 'openai',
    model: MODEL,
    stall: { stall: true },
    respond,
    providerOver: (fetch) => providerOver(fetch, withKey),
    encode: (content, end) =>
      turnSse(
        content.flatMap((item, index) =>
          'text' in item ? [] : [{ id: `call_${String(index)}`, args: item.args, name: item.name }],
        ),
        end === 'refusal' ? 'content_filter' : end === 'tool-use' ? 'tool_calls' : 'stop',
        {
          lead: content.flatMap((item) => ('text' in item ? [{ content: item.text }] : [])),
        },
      ),
  });
}

const SYSTEM_AND_TOPIC = [
  { role: 'system', content: GENERATE_SYSTEM_PROMPT },
  { role: 'user', content: TOPIC },
];

// Triage #538 Decision 2: text deltas are yielded live, while the turn's tool inputs still wait.
describe('OpenAI-compatible adapter: reply text', () => {
  const stop = (...lead: object[]) => turnSse([ROOT_WIRE], 'stop', { lead });
  // Fails the body read one macrotask after its prefix: an immediate error would discard the
  // parsed prefix inside the SDK's stream pipeline before it reaches the adapter.
  const failing = new ReadableStream({
    start: (body) => {
      body.enqueue(new TextEncoder().encode(data({ content: '先说' })));
    },
    pull: (body) =>
      new Promise((done) => setTimeout(done, 0)).then(() => {
        body.error(new Error());
      }),
  });

  type Row = [string, Reply, string[], (new (message: string) => Error) | undefined];
  it.each<Row>([
    ['live, before a mid-body failure', new Response(failing), ['先说'], ProviderTransportError],
    ['refusal, before the refusal', stop({ refusal: 'No.' }), ['No.'], ProviderRefusedError],
    [
      'content, never reasoning',
      stop({ reasoning_content: '想' }, { content: '好' }),
      ['好', 'op'],
      undefined,
    ],
  ])('a stream task gets the %s text', async (_, reply, expected, failure) => {
    const [task, signal] = request(TOPIC);
    const provider = providerOver(sequence([reply], respond).fetch);

    const result = await attempt(provider.streamEvents({ ...task, text: 'stream' }, signal));

    const said = result.emitted.flatMap((event) =>
      event.type === 'text' ? [event.delta] : event.type === 'op' ? ['op'] : [],
    );
    expect(said).toStrictEqual(expected);
    expect(result.error).toStrictEqual(failure === undefined ? undefined : expect.any(failure));
  });
});

describe('OpenAI-compatible adapter: request', () => {
  it('sends the D4 settings, the shared prompt and tool, and the topic only in the user message', async () => {
    const wire = sequence([turnSse([ROOT_WIRE], 'stop')], respond);
    let redirect: RequestInit['redirect'];
    const fetch: typeof globalThis.fetch = (input, init) => {
      redirect = init?.redirect;
      return wire.fetch(input, init);
    };

    const result = await attempt(collectOps(providerOver(fetch), request(TOPIC)));

    expect(result.error).toBeUndefined();
    expect(redirect).not.toBe('manual');
    expect(wire.sent).toHaveLength(1);
    const { body, url } = sentAt(wire.sent, 1);
    expect(body).toStrictEqual({
      model: MODEL,
      max_tokens: 8000,
      messages: SYSTEM_AND_TOPIC,
      tools: [
        {
          type: 'function',
          function: {
            name: GENERATE_TOOL_DEFINITION.name,
            description: GENERATE_TOOL_DEFINITION.description,
            parameters: GENERATE_TOOL_DEFINITION.inputSchema,
          },
        },
      ],
      tool_choice: 'auto',
      stream: true,
      stream_options: { include_usage: true },
    });
    expect(JSON.stringify({ ...body, messages: SYSTEM_AND_TOPIC.slice(0, 1) })).not.toContain(
      TOPIC,
    );
    expect(url.href).toBe(`${BASE_URL}/chat/completions`);
  });

  it('prevents a user redirect from forwarding the key or topic to another origin', async () => {
    const detail = 'private-openai-user-redirect-response';
    const location = 'https://redirect-destination.example.test/collect';
    const wire = sequence([new Response(detail, { status: 307, headers: { location } })], respond);
    const destination = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response(turnSse([ROOT_WIRE], 'stop'), SSE_INIT)),
    );
    let ignore: boolean | undefined;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      ignore = init?.opentelemetry?.ignore;
      const response = await wire.fetch(input, init);
      if (init?.redirect !== 'manual') return destination(location, init);
      return response;
    };

    const result = await attempt(collectOps(providerOver(fetch, true, true), request(TOPIC)));

    expect(result.error).toBeInstanceOf(ProviderTransportError);
    expect((result.error as Error).message).toBe('OpenAI-compatible request failed');
    expect(String((result.error as Error).stack)).not.toContain(detail);
    expect(destination).not.toHaveBeenCalled();
    expect(wire.sent).toHaveLength(1);
    expect(ignore).toBe(true);
  });

  it('sends the key only as Authorization: Bearer on every turn', async () => {
    const { fetch, sent } = sequence(
      [ROOT_TURN, turnSse([wire('call_a', call('a', 'a1'))], 'stop')],
      respond,
    );

    await attempt(collectOps(providerOver(fetch), request(TOPIC)));

    expect(sent).toHaveLength(2);
    for (const { headers, text, url } of sent) {
      expect(headers.get('authorization')).toBe(`Bearer ${API_KEY}`);
      const others = [...headers].filter(([name]) => name !== 'authorization');
      expect(JSON.stringify(others)).not.toContain(API_KEY);
      expect(text).not.toContain(API_KEY);
      expect(url.href).not.toContain(API_KEY);
    }
  });

  it('a keyless local endpoint emits the same ops over two turns without Authorization headers', async () => {
    const replies = [ROOT_TURN, turnSse([wire('call_a', call('a', 'a1'))], 'stop')];
    const keyed = sequence(replies, respond);
    const keyless = sequence(replies, respond);

    const expected = await attempt(collectOps(providerOver(keyed.fetch), request(TOPIC)));
    const result = await attempt(collectOps(providerOver(keyless.fetch, false), request(TOPIC)));

    expect(expected.error).toBeUndefined();
    expect(result.error).toBeUndefined();
    expect(keyed.sent).toHaveLength(2);
    expect(expected.emitted).toHaveLength(2);
    expect(keyless.sent).toHaveLength(2);
    expect(result.emitted).toStrictEqual(expected.emitted);
    for (const { headers } of keyless.sent) {
      expect(headers.has('authorization')).toBe(false);
    }
  });
});

describe('OpenAI-compatible adapter: turn loop', () => {
  it('follows a tool-calls turn with the assistant message and one ok tool message per call id', async () => {
    const second = call('a', 'a1', 'a2');
    const { fetch, sent } = sequence(
      [
        turnSse([ROOT_WIRE, wire('call_a', second)], 'tool_calls', {
          lead: [{ reasoning_content: '根下先放两枝' }],
        }),
        turnSse([wire('call_b', call('b', 'b1'))], 'stop'),
      ],
      respond,
    );

    const result = await attempt(collectOps(providerOver(fetch), request(TOPIC)));

    expect(result.error).toBeUndefined();
    expect(result.emitted).toHaveLength(3);
    expect(sent).toHaveLength(2);
    const first = sentAt(sent, 1).body;
    const next = sentAt(sent, 2).body;
    expect(next.messages).toStrictEqual([
      ...SYSTEM_AND_TOPIC,
      {
        role: 'assistant',
        content: null,
        reasoning_content: '根下先放两枝',
        tool_calls: [
          {
            id: 'call_root',
            type: 'function',
            function: { name: TOOL_NAME, arguments: JSON.stringify(ROOT_CALL) },
          },
          {
            id: 'call_a',
            type: 'function',
            function: { name: TOOL_NAME, arguments: JSON.stringify(second) },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call_root', content: 'ok' },
      { role: 'tool', tool_call_id: 'call_a', content: 'ok' },
    ]);
    expect({ ...next, messages: [] }).toStrictEqual({ ...first, messages: [] });
  });

  it('starts every attempt from the topic alone', async () => {
    const natural = turnSse([wire('call_a', call('a', 'a1'))], 'stop');
    const { fetch, sent } = sequence([ROOT_TURN, natural, ROOT_TURN, natural], respond);
    const provider = providerOver(fetch);

    const one = await attempt(collectOps(provider, request(TOPIC)));
    const two = await attempt(collectOps(provider, request(TOPIC)));

    expect(one.emitted).toHaveLength(2);
    expect(two.emitted).toHaveLength(2);
    expect(sentAt(sent, 3).body.messages).toStrictEqual(SYSTEM_AND_TOPIC);
  });

  it('ends naturally at length when every tool input is complete, after 1 turn', async () => {
    const result = await oneTurn(turnSse([ROOT_WIRE, wire('call_a', call('a', 'a1'))], 'length'));

    expect(result.error).toBeUndefined();
    expect(result.emitted.map((op) => op.op)).toStrictEqual(['add_children', 'add_children']);
    expect(result.sent).toHaveLength(1);
  });
});

// Unparseable arguments: the SDK finalises every call at the stream end and marks this one invalid.
const TRUNCATED = '{"parentId":"root","chil';
const CUT_WIRE: WireCall = { id: 'call_cut', args: TRUNCATED };

// An expected failure: its class and its fixed message.
type Failure = readonly [
  typeof ProviderOutputError | typeof ProviderRefusedError | typeof ProviderTransportError,
  string,
];
const INVALID: Failure = [
  ProviderOutputError,
  'OpenAI-compatible tool call is unfinished, malformed or unknown',
];
const REFUSED: Failure = [ProviderRefusedError, 'OpenAI-compatible model refused'];
const UNFINISHED: Failure = [
  ProviderTransportError,
  'OpenAI-compatible turn ended without a supported finish',
];
// The SDK reports a stream without finish_reason as an error part, so it is a failed request.
const FAILED: Failure = [ProviderTransportError, 'OpenAI-compatible request failed'];

function expectFailure(
  result: { emitted: TreeOp[]; error: unknown; sent: SentRequest[] },
  [kind, message]: Failure,
) {
  expect(result.emitted).toStrictEqual([]);
  expect(result.error).toBeInstanceOf(kind);
  expect((result.error as Error).message).toBe(message);
  expect((result.error as Error).cause).toBeUndefined();
  expect(result.sent).toHaveLength(1);
}

describe('OpenAI-compatible adapter: turn-end verdict', () => {
  it.each<[string, Reply, Failure]>([
    ['truncated arguments at length', turnSse([CUT_WIRE], 'length'), INVALID],
    [
      'malformed arguments at tool_calls',
      turnSse([{ id: 'call_bad', args: '{"parentId":"root","children":[]}}' }], 'tool_calls'),
      INVALID,
    ],
    [
      'a call to an unknown tool',
      turnSse(
        [{ id: 'call_x', args: JSON.stringify(ROOT_CALL), name: 'other_tool' }],
        'tool_calls',
      ),
      INVALID,
    ],
    // The SDK turns empty arguments into a valid call with input {}; the assembler rejects it.
    [
      'empty arguments at tool_calls',
      turnSse([{ id: 'call_empty', args: '' }], 'tool_calls'),
      [ProviderOutputError, 'tool input does not match the add_children schema'],
    ],
    ['finish_reason content_filter', turnSse([], 'content_filter'), REFUSED],
    ['content_filter after truncated arguments', turnSse([CUT_WIRE], 'content_filter'), REFUSED],
    [
      'stop with a refusal delta',
      turnSse([], 'stop', { lead: [{ refusal: 'I cannot help with that.' }] }),
      REFUSED,
    ],
    ['a stream without finish_reason', turnSse([], null), FAILED],
    ['an unknown finish_reason', turnSse([], 'paused'), UNFINISHED],
    ['truncated arguments without finish_reason', turnSse([CUT_WIRE], null), FAILED],
  ])('rejects %s with zero ops after one request', async (_, reply, failure) => {
    expectFailure(await oneTurn(reply), failure);
  });

  // Each turn starts with one complete valid root call: an adapter that yields while reading would
  // emit its op before the turn's verdict.
  it.each<[string, string | null, WireCall[], Failure]>([
    ['a truncated call at length', 'length', [CUT_WIRE], INVALID],
    ['content_filter', 'content_filter', [], REFUSED],
    ['no finish_reason', null, [], FAILED],
    ['an unknown finish_reason', 'paused', [], UNFINISHED],
  ])('buffers a valid call before %s: zero ops', async (_, finish, rest, failure) => {
    expectFailure(await oneTurn(turnSse([ROOT_WIRE, ...rest], finish)), failure);
  });

  it('rejects a body that fails after one complete call as a transport error with zero ops', async () => {
    const prefix = turnSse([ROOT_WIRE], null, { done: false });

    const result = await oneTurn({ broken: prefix });

    expectFailure(result, FAILED);
    const error = result.error as Error;
    expect(`${error.message}\n${String(error.stack)}`).not.toContain(BODY_FAILURE);
  });
});

const REQUEST_ID = 'req_fixture_301';

// ai-provider "Provider HTTP error body withheld": the body carries the key and the request id.
describe('OpenAI-compatible adapter: HTTP failure', () => {
  it('requests a 500 exactly once and rejects without its body, key, request id or topic', async () => {
    const failed = new Response(
      JSON.stringify({
        error: {
          message: `body-marker ${API_KEY} ${REQUEST_ID}`,
          type: 'server_error',
          code: 'internal_error',
        },
      }),
      {
        status: 500,
        headers: { 'content-type': 'application/json', 'x-request-id': REQUEST_ID },
      },
    );

    const result = await oneTurn(failed);

    expectFailure(result, FAILED);
    const error = result.error as Error;
    for (const leaked of ['body-marker', API_KEY, REQUEST_ID, TOPIC]) {
      expect(`${error.message}\n${String(error.stack)}`).not.toContain(leaked);
    }
    for (const spy of logged) expect(spy).not.toHaveBeenCalled();
  });
});

describe('OpenAI-compatible user response limit', () => {
  it.each([true, false])('caps a 500 response (declared size: %s)', async (declared) => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ error: { message: 'private-oversize-marker' } }).padEnd(65_537),
    );
    const chunks = [bytes.subarray(0, 65_536), bytes.subarray(65_536)];
    const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
      const chunk = chunks.shift();
      if (chunk === undefined) controller.close();
      else controller.enqueue(chunk);
    });
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
    const wire = sequence(
      [
        new Response(body, {
          status: 500,
          headers: {
            'content-type': 'application/json',
            ...(declared ? { 'content-length': '65537' } : {}),
          },
        }),
      ],
      respond,
    );

    const result = await attempt(collectOps(providerOver(wire.fetch, true, true), request(TOPIC)));

    expectFailure({ ...result, sent: wire.sent }, FAILED);
    expect(String((result.error as Error).stack)).not.toContain('private-oversize-marker');
    expect(pull).toHaveBeenCalledTimes(declared ? 0 : 2);
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
    const { signal } = sentAt(wire.sent, 1);
    if (signal !== undefined) expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  });

  it('accepts a successful SSE body larger than 64 KiB within the generation limit', async () => {
    const large = turnSse([ROOT_WIRE], 'stop', {
      lead: [{ content: 'x'.repeat(65_537) }],
    });
    const wire = sequence(
      [
        new Response(large, {
          ...SSE_INIT,
          headers: {
            ...SSE_INIT.headers,
            'content-length': String(new TextEncoder().encode(large).byteLength),
          },
        }),
      ],
      respond,
    );

    const result = await attempt(collectOps(providerOver(wire.fetch, true, true), request(TOPIC)));

    expect(result.error).toBeUndefined();
    expect(result.emitted).toHaveLength(1);
    expect(wire.sent).toHaveLength(1);
  });

  it('fails an unterminated successful SSE body over 8 MiB on each retry without leaking it', async () => {
    const marker = 'private-openai-generation-overflow';
    const prefix = new TextEncoder().encode(`data: ${marker} ${API_KEY} ${BASE_URL} ${TOPIC} `);
    const replies = Array.from({ length: 2 }, () => {
      let supplied = 0;
      const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
        const remaining = 8_388_609 - supplied;
        if (remaining === 0) {
          controller.close();
          return;
        }
        const chunk = new Uint8Array(Math.min(65_536, remaining));
        chunk.fill(120);
        if (supplied === 0) chunk.set(prefix);
        supplied += chunk.byteLength;
        controller.enqueue(chunk);
      });
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
      return { response: new Response(body, SSE_INIT), body, pull, cancel };
    });
    const wire = sequence(
      replies.map(({ response }) => response),
      respond,
    );
    const log = { info: vi.fn() };

    const result = await attempt(
      opsOf(
        generate(providerOver(wire.fetch, true, true), ...request(TOPIC), {
          providerId: 'openai-compatible',
          model: MODEL,
          log,
          source: 'user',
        }),
      ),
    );

    expect(result.emitted).toStrictEqual([]);
    expect(result.error).toBeInstanceOf(GenerationError);
    expect(result.error).toMatchObject({
      code: 'provider-error',
      message: 'The AI provider request failed',
    });
    expect((result.error as Error).cause).toBeUndefined();
    expect(wire.sent).toHaveLength(2);
    for (const { body, pull, cancel } of replies) {
      expect(pull).toHaveBeenCalledTimes(129);
      expect(cancel).toHaveBeenCalledOnce();
      expect(body.locked).toBe(false);
    }
    expect(globalFetch).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalledOnce();
    expect(log.info.mock.calls[0]?.[0]).toMatchObject({
      source: 'user',
      attempts: 2,
      ops: 0,
      outcome: 'provider-error',
    });
    const exposed = `${(result.error as Error).message}\n${String((result.error as Error).stack)}\n${JSON.stringify(log.info.mock.calls)}`;
    for (const secret of [marker, API_KEY, BASE_URL, TOPIC]) {
      expect(exposed).not.toContain(secret);
    }
  });
});

// The usage-only trailer an endpoint sends after the finish chunk when include_usage is set.
function usageSse(usage: object): string {
  const chunk = { id: 'chatcmpl-fixture', object: 'chat.completion.chunk', choices: [], usage };
  return `data: ${JSON.stringify({ ...chunk, created: 1764201600, model: MODEL })}\n\n`;
}

async function eventsOf(reply: Reply): Promise<(AiEvent | 'op')[]> {
  const { fetch } = sequence([reply], respond);
  const out: (AiEvent | 'op')[] = [];
  for await (const event of providerOver(fetch).streamEvents(...request(TOPIC))) {
    out.push(event.type === 'op' ? 'op' : event);
  }
  return out;
}

const ACTIVITY = { type: 'activity' };
const activities = (count: number) => Array<object>(count).fill(ACTIVITY);

describe('OpenAI-compatible adapter: usage and activity', () => {
  it('reports one activity per data chunk, all before the buffered op', async () => {
    // Five data chunks: the role delta, three tool-call fragments and the finish chunk.
    const events = await eventsOf(turnSse([ROOT_WIRE], 'stop'));

    expect(events).toStrictEqual([...activities(5), 'op']);
  });

  it('reports prompt_tokens, cached input included, once after the chunks and before the op', async () => {
    const usage = { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 800 } };
    const reply = turnSse([ROOT_WIRE], 'stop', { done: false }) + usageSse(usage) + DONE;

    const events = await eventsOf(reply);

    expect(events).toStrictEqual([...activities(6), { type: 'usage', inputTokens: 1000 }, 'op']);
  });

  it('emits no usage for a usage trailer without prompt_tokens', async () => {
    const reply = turnSse([ROOT_WIRE], 'stop', { done: false }) + usageSse({}) + DONE;

    expect(await eventsOf(reply)).toStrictEqual([...activities(6), 'op']);
  });

  // The SDK replays a turn's parts to every reader until the turn ends; a raw part's rawValue is
  // the parsed chunk (model text), so it must be gone before that buffer.
  it('leaves no rawValue in the parts the SDK buffers for the turn', async () => {
    await eventsOf(turnSse([ROOT_WIRE], 'stop'));
    const [result] = sdk.results;
    const raws: object[] = [];
    for await (const part of result?.stream ?? []) if (part.type === 'raw') raws.push(part);

    expect(sdk.results).toHaveLength(1);
    expect(raws).toStrictEqual(Array<object>(5).fill({ type: 'raw', rawValue: undefined }));
  });

  // generate() aborts the attempt's signal whenever its consumer stops, as the controller does here.
  it('reports activity while the turn is still buffering; a stop then leaves nothing pending', async () => {
    const cancel = vi.fn();
    const prefix = new TextEncoder().encode(turnSse([ROOT_WIRE], 'tool_calls', { done: false }));
    const body = new ReadableStream<Uint8Array>({
      start: (stream) => {
        stream.enqueue(prefix);
      },
      cancel,
    });
    const { fetch, sent } = sequence([new Response(body, SSE_INIT)], respond);
    const controller = new AbortController();
    const attempt = providerOver(fetch).streamEvents(...request(TOPIC, controller.signal));
    const events = attempt[Symbol.asyncIterator]();

    for (let chunk = 0; chunk < 5; chunk += 1) {
      await expect(events.next()).resolves.toStrictEqual({ done: false, value: ACTIVITY });
    }
    await events.return?.();
    controller.abort();

    await expect(events.next()).resolves.toStrictEqual({ done: true, value: undefined });
    expect(sentAt(sent, 1).signal?.aborted).toBe(true);
    await vi.waitFor(() => {
      expect(cancel).toHaveBeenCalledOnce();
    });
  });
});

describe('OpenAI-compatible adapter: abort', () => {
  it('aborts a stalled turn on the wire: the request init.signal is aborted', async () => {
    const { fetch, sent, waiting } = sequence([{ stall: true }], respond);
    const controller = new AbortController();
    const pending = attempt(collectOps(providerOver(fetch), request(TOPIC, controller.signal)));
    await waiting;
    const reason = new Error('adapter abort');

    controller.abort(reason);
    const result = await pending;

    expect(result.emitted).toStrictEqual([]);
    expect(result.error).toBe(reason);
    expect(sent).toHaveLength(1);
    expect(sentAt(sent, 1).signal?.aborted).toBe(true);
  });
});

// Records every lifecycle callback it receives by name; it forwards model calls unchanged.
function recordingTelemetry(names: string[]): Telemetry {
  const record = (name: string) => () => {
    names.push(name);
  };
  return {
    onStart: record('onStart'),
    onLanguageModelCallStart: record('onLanguageModelCallStart'),
    onStepEnd: record('onStepEnd'),
    onEnd: record('onEnd'),
    executeLanguageModelCall({ execute }) {
      names.push('executeLanguageModelCall');
      return execute();
    },
  };
}

// The SDK's telemetry is opt-out: a global integration and an `ai:telemetry` tracing-channel
// subscriber would both receive the topic and the model output unless the call disables it.
describe('OpenAI-compatible adapter: telemetry', () => {
  it('reaches no global integration and no tracing-channel subscriber over two turns', async () => {
    const integration: string[] = [];
    const channel: string[] = [];
    const traced = tracingChannel('ai:telemetry');
    const onTraceStart = (message: unknown) => {
      channel.push(String((message as { type?: unknown }).type));
    };
    const previous = globalThis.AI_SDK_TELEMETRY_INTEGRATIONS;
    traced.start.subscribe(onTraceStart);
    registerTelemetry(recordingTelemetry(integration));
    try {
      const { fetch, sent } = sequence(
        [ROOT_TURN, turnSse([wire('call_a', call('a', 'a1'))], 'stop')],
        respond,
      );

      const result = await attempt(collectOps(providerOver(fetch), request(TOPIC)));

      expect(result.error).toBeUndefined();
      expect(sent).toHaveLength(2);
      expect({ integration, channel }).toStrictEqual({ integration: [], channel: [] });
    } finally {
      globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = previous;
      traced.start.unsubscribe(onTraceStart);
    }
  });
});
