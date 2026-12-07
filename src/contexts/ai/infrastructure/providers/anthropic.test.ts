import { getEventListeners } from 'node:events';
import { createRequire } from 'node:module';
import type {
  BetaRawMessageStreamEvent,
  BetaRefusalStopDetails,
  BetaStopReason,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  describeProviderContract,
  PROVIDER_SCENARIOS,
  type ProviderHarness,
  type ProviderScenarioName,
} from '../../../../../tests/support/provider-contract';
import {
  attempt,
  call,
  counterIds,
  request,
  sentAt,
  sequence,
  streamOps,
  type ToolCall,
  transport,
} from '../../../../../tests/support/provider-transport';
import {
  GENERATE_SYSTEM_PROMPT,
  GENERATE_TOOL_DEFINITION,
} from '../../application/generate-prompt';
import type { ConnectionCheck } from '../../application/provider';
import {
  ProviderOutputError,
  ProviderRefusedError,
  ProviderTransportError,
} from '../../domain/errors';
import { createAnthropicConnectionCheck, createAnthropicProvider } from './anthropic';

// Hand-authored Messages SSE fixtures (Anthropic streaming wire format: message_start, then a
// content_block_start / _delta / _stop group per block, message_delta with the stop reason,
// message_stop), typed against the SDK's own BetaRawMessageStreamEvent so a shape drift fails
// typecheck. They are served through the injected `fetch` under the real SDK client; each fetch
// call is one model turn.

type StreamEvent = BetaRawMessageStreamEvent;

const API_KEY = 'fixture-credential-302';
const MODEL = 'claude-opus-5-5';
const FALLBACK_MODEL = 'claude-fallback-fixture';
const TOPIC = '学习 TypeScript';
const TOOL_NAME = GENERATE_TOOL_DEFINITION.name;
const SSE_INIT = { status: 200, headers: { 'content-type': 'text/event-stream' } };

function messageStart(): StreamEvent {
  return {
    type: 'message_start',
    message: {
      id: 'msg_fixture',
      type: 'message',
      role: 'assistant',
      model: MODEL,
      content: [],
      container: null,
      context_management: null,
      diagnostics: null,
      stop_details: null,
      stop_reason: null,
      stop_sequence: null,
      usage: {
        cache_creation: null,
        cache_creation_input_tokens: null,
        cache_read_input_tokens: null,
        fallback_credit: null,
        inference_geo: null,
        input_tokens: 900,
        iterations: null,
        output_tokens: 1,
        output_tokens_details: null,
        server_tool_use: null,
        service_tier: 'standard',
        speed: null,
      },
    },
  };
}

// A tool_use block whose input arrives as `partial_json` chunks (eager input streaming starts the
// block with an empty `input`); `json` is split so the adapter must accumulate it.
function rawToolUse(index: number, id: string, json: string): StreamEvent[] {
  const cut = Math.floor(json.length / 2);
  return [
    {
      type: 'content_block_start',
      index,
      content_block: { type: 'tool_use', id, name: TOOL_NAME, input: {} },
    },
    ...[json.slice(0, cut), json.slice(cut)].map((chunk): StreamEvent => ({
      type: 'content_block_delta',
      index,
      delta: { type: 'input_json_delta', partial_json: chunk },
    })),
    { type: 'content_block_stop', index },
  ];
}

function toolUse(index: number, id: string, input: ToolCall): StreamEvent[] {
  return rawToolUse(index, id, JSON.stringify(input));
}

function textBlock(index: number, text: string): StreamEvent[] {
  return [
    {
      type: 'content_block_start',
      index,
      content_block: { type: 'text', text: '', citations: null },
    },
    { type: 'content_block_delta', index, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index },
  ];
}

// A server-side fallback boundary: a start/stop pair with no deltas (BetaFallbackBlock).
const FALLBACK_BLOCK = {
  type: 'fallback',
  from: { model: MODEL },
  to: { model: FALLBACK_MODEL },
  trigger: { type: 'refusal', category: null },
} as const;

function fallbackBlock(index: number): StreamEvent[] {
  return [
    { type: 'content_block_start', index, content_block: FALLBACK_BLOCK },
    { type: 'content_block_stop', index },
  ];
}

// A thinking block: the text as one thinking_delta (none when display is omitted), then the
// signature_delta just before its stop, as the API streams it.
function thinkingBlock(index: number, thinking: string, signature: string): StreamEvent[] {
  const text: StreamEvent[] = [
    {
      type: 'content_block_delta',
      index,
      delta: { type: 'thinking_delta', thinking, estimated_tokens: null },
    },
  ];
  return [
    {
      type: 'content_block_start',
      index,
      content_block: { type: 'thinking', thinking: '', signature: '' },
    },
    ...(thinking === '' ? [] : text),
    { type: 'content_block_delta', index, delta: { type: 'signature_delta', signature } },
    { type: 'content_block_stop', index },
  ];
}

function redactedThinkingBlock(index: number, data: string): StreamEvent[] {
  return [
    { type: 'content_block_start', index, content_block: { type: 'redacted_thinking', data } },
    { type: 'content_block_stop', index },
  ];
}

// The vendor refusal shape (refusals-and-fallback, "What a refusal looks like"); the SDK's other
// BetaRefusalStopDetails fields are null, as for a request without fallback credit.
const REFUSAL_DETAILS: BetaRefusalStopDetails = {
  type: 'refusal',
  category: 'cyber',
  explanation: 'This request was declined because it could enable cyber harm.',
  fallback_credit_token: null,
  fallback_has_prefill_claim: null,
  recommended_model: null,
};

// stop_details is null for every stop reason other than refusal.
function turnOf(blocks: StreamEvent[][], stopReason: BetaStopReason | null): StreamEvent[] {
  const stopDetails = stopReason === 'refusal' ? REFUSAL_DETAILS : null;
  return [
    messageStart(),
    ...blocks.flat(),
    {
      type: 'message_delta',
      context_management: null,
      delta: {
        container: null,
        stop_details: stopDetails,
        stop_reason: stopReason,
        stop_sequence: null,
      },
      usage: {
        cache_creation_input_tokens: null,
        cache_read_input_tokens: null,
        fallback_credit: null,
        input_tokens: null,
        iterations: null,
        output_tokens: 120,
        output_tokens_details: null,
        server_tool_use: null,
      },
    },
    { type: 'message_stop' },
  ];
}

function sse(events: readonly StreamEvent[]): string {
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}

// `stall` sends nothing; `open` sends its events and then stalls the same way.
type Reply = StreamEvent[] | Response | 'stall' | { open: StreamEvent[] };

// A body that sends `prefix` and then settles only when `signal` aborts.
function heldBody(prefix: string, signal: AbortSignal | undefined, started: () => void) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (prefix !== '') controller.enqueue(new TextEncoder().encode(prefix));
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

// A stalled or open turn's body settles only when the request's own init.signal aborts.
function respond(answer: Reply, signal: AbortSignal | undefined, started: () => void): Response {
  if (answer instanceof Response) return answer;
  if (Array.isArray(answer)) return new Response(sse(answer), SSE_INIT);
  const prefix = answer === 'stall' ? '' : sse(answer.open);
  return new Response(heldBody(prefix, signal, started), SSE_INIT);
}

function providerOver(fetch: ReturnType<typeof transport>['fetch'], baseURL?: string) {
  return createAnthropicProvider({
    apiKey: API_KEY,
    model: MODEL,
    idFactory: counterIds('srv-'),
    fetch,
    ...(baseURL === undefined ? {} : { baseURL }),
  });
}

// One fixture turn with a sentinel tool_use turn behind it, so a second request is counted.
async function oneTurn(reply: Reply) {
  const wire = sequence([reply, ROOT_TURN], respond);
  const result = await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));
  return { ...result, wire };
}

function consoleSpies() {
  return (['debug', 'info', 'log', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );
}

// Every ANTHROPIC_* variable is cleared, then the ones the SDK reads for credentials, host and
// logging get decoys, so a client that falls back to the environment for them is caught. The SDK
// always merges ANTHROPIC_CUSTOM_HEADERS under the client's default headers: only the names the
// adapter pins (x-api-key, authorization) are overridden; any other name in it is sent as is.
beforeEach(() => {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('ANTHROPIC_')) vi.stubEnv(name, undefined);
  }
  vi.stubEnv('ANTHROPIC_API_KEY', 'env-decoy-api-key');
  vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'env-decoy-auth-token');
  vi.stubEnv('ANTHROPIC_BASE_URL', 'https://env-decoy.invalid');
  vi.stubEnv('ANTHROPIC_LOG', 'debug');
  vi.stubEnv(
    'ANTHROPIC_CUSTOM_HEADERS',
    'x-api-key: env-decoy-custom-key\nauthorization: Bearer env-decoy-custom-token\nx-unpinned: custom-pass-through',
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const PROBE_BASE_URL = 'https://probe.example.test';
const PROBE_DETAIL = 'private-probe-response-marker';

function checkOver(fetch: typeof globalThis.fetch): ConnectionCheck {
  return createAnthropicConnectionCheck({
    apiKey: API_KEY,
    model: MODEL,
    baseURL: PROBE_BASE_URL,
    fetch,
  });
}

describe('Claude connection check', () => {
  let caller: AbortController;

  beforeEach(() => {
    caller = new AbortController();
    vi.useFakeTimers();
  });

  afterEach(() => {
    try {
      expect(vi.getTimerCount()).toBe(0);
      expect(getEventListeners(caller.signal, 'abort')).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['honors', 'ignores'] as const)(
    'aborts at 15 seconds and returns timeout even if a stalled body %s the abort',
    async (behavior) => {
      const release = new AbortController();
      const wire = transport(
        () => PROBE_DETAIL,
        (prefix, signal, started) =>
          new Response(heldBody(prefix, behavior === 'honors' ? signal : release.signal, started), {
            headers: { 'content-type': 'application/json' },
          }),
      );
      let settled = false;
      const pending = checkOver(wire.fetch)(caller.signal).then((result) => {
        settled = true;
        return result;
      });
      await wire.waiting;
      const { signal } = sentAt(wire.sent, 1);
      try {
        await vi.advanceTimersByTimeAsync(14_999);
        expect(signal?.aborted).toBe(false);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(signal?.aborted).toBe(true);
        expect(settled).toBe(true);
        expect(await pending).toStrictEqual({ result: 'timeout' });
        expect(wire.sent).toHaveLength(1);
      } finally {
        release.abort();
      }
    },
  );

  it('aborts an in-flight request on caller cancellation without returning its reason', async () => {
    const wire = sequence(['stall'], respond);
    const pending = checkOver(wire.fetch)(caller.signal);
    await wire.waiting;
    caller.abort(new Error(PROBE_DETAIL));

    expect(await pending).toStrictEqual({ result: 'unreachable' });
    expect(sentAt(wire.sent, 1).signal?.aborted).toBe(true);
    expect(wire.sent).toHaveLength(1);
  });
});

// Contract harness: canonical inputs become one tool_use block per call, a tool-use end becomes
// `tool_use` and a natural end `end_turn`.
function claudeHarness(scenario: ProviderScenarioName): ProviderHarness {
  const wire = transport((turn) => {
    const canonical = PROVIDER_SCENARIOS[scenario][turn - 1];
    if (canonical === undefined) throw new Error(`turn ${String(turn)} is not in ${scenario}`);
    if (canonical === 'stall') return 'stall';
    const blocks = canonical.calls.map((input, index) =>
      toolUse(index, `toolu_${String(turn)}_${String(index)}`, input),
    );
    return turnOf(blocks, canonical.end === 'tool-use' ? 'tool_use' : 'end_turn');
  }, respond);
  return {
    provider: providerOver(wire.fetch),
    turnsRequested: () => wire.sent.length,
    waiting: wire.waiting,
  };
}

describeProviderContract('anthropic', claudeHarness);

const ROOT_CALL = call('root', 'a', 'b');
const ROOT_USE = toolUse(0, 'toolu_root', ROOT_CALL);
const ROOT_TURN = turnOf([ROOT_USE], 'tool_use');
// The SDK's partial-JSON parse completes this prefix to a schema-valid call.
const TRUNCATED = '{"parentId":"root","children":[{"id":"a","text":"节点 a"}';

// A tool_use block carrying TRUNCATED, with or without its content_block_stop.
function cutToolUse(index: number, stops: boolean): StreamEvent[] {
  const events = rawToolUse(index, 'toolu_cut', TRUNCATED);
  return stops ? events : events.slice(0, -1);
}
const NATURAL_TURN = turnOf([toolUse(0, 'toolu_a', call('a', 'a1'))], 'end_turn');
const SINGLE_TURN = turnOf([toolUse(0, 'toolu_root', ROOT_CALL)], 'end_turn');

describe('Claude adapter: request', () => {
  it('sends the D4 settings, the shared prompt and tool, and the topic only in the user turn', async () => {
    const wire = sequence([SINGLE_TURN], respond);

    await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

    const { body, headers, url } = sentAt(wire.sent, 1);
    expect(body).toStrictEqual({
      model: MODEL,
      max_tokens: 8000,
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      system: [
        { type: 'text', text: GENERATE_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
      ],
      tools: [
        {
          name: GENERATE_TOOL_DEFINITION.name,
          description: GENERATE_TOOL_DEFINITION.description,
          input_schema: GENERATE_TOOL_DEFINITION.inputSchema,
          strict: true,
          eager_input_streaming: true,
        },
      ],
      tool_choice: { type: 'auto' },
      messages: [{ role: 'user', content: TOPIC }],
      stream: true,
    });
    expect(JSON.stringify({ ...body, messages: [] })).not.toContain(TOPIC);
    expect(headers.get('anthropic-beta')?.split(',')).toContain('server-side-fallback-2026-07-01');
    expect(url.origin + url.pathname).toBe('https://api.anthropic.com/v1/messages');
  });

  it('sends the key only as x-api-key over the env key, token, host, log and pinned custom-header decoys, and logs nothing', async () => {
    const logged = consoleSpies();
    const wire = sequence([ROOT_TURN, NATURAL_TURN], respond);

    await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

    expect(wire.sent).toHaveLength(2);
    for (const sent of wire.sent) {
      expect(sent.headers.get('x-api-key')).toBe(API_KEY);
      // An unpinned ANTHROPIC_CUSTOM_HEADERS name reaches the wire: the SDK always merges them.
      expect(sent.headers.get('x-unpinned')).toBe('custom-pass-through');
      expect(sent.headers.has('authorization')).toBe(false);
      const others = [...sent.headers].filter(([name]) => name !== 'x-api-key');
      expect(JSON.stringify(others)).not.toContain(API_KEY);
      expect(JSON.stringify(others)).not.toContain('env-decoy');
      expect(sent.text).not.toContain(API_KEY);
      expect(sent.url.href).not.toContain(API_KEY);
    }
    for (const spy of logged) expect(spy).not.toHaveBeenCalled();
  });

  it('uses the injected baseURL host', async () => {
    const wire = sequence([SINGLE_TURN], respond);

    await attempt(
      streamOps(providerOver(wire.fetch, 'https://gateway.example.test'), request(TOPIC)),
    );

    const { url } = sentAt(wire.sent, 1);
    expect(url.origin + url.pathname).toBe('https://gateway.example.test/v1/messages');
  });

  it('starts no SDK span even when ANTHROPIC_OPEN_TELEMETRY asks for content traces', async () => {
    vi.stubEnv('ANTHROPIC_OPEN_TELEMETRY', 'true');
    vi.stubEnv('ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE', 'content');
    const { trace, INVALID_SPAN_CONTEXT } = sdkOpenTelemetryApi();
    const started: string[] = [];
    const tracer = {
      startSpan(name: string) {
        started.push(name);
        return trace.wrapSpanContext(INVALID_SPAN_CONTEXT);
      },
    };
    expect(trace.setGlobalTracerProvider({ getTracer: () => tracer })).toBe(true);
    try {
      const wire = sequence([ROOT_TURN, NATURAL_TURN], respond);

      const result = await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

      expect(result.error).toBeUndefined();
      expect(wire.sent).toHaveLength(2);
      expect(started).toStrictEqual([]);
    } finally {
      trace.disable();
    }
  });
});

// The slice of `@opentelemetry/api` the span test uses. It is the SDK's own dependency, resolved
// from the SDK's location so this repo takes no direct dependency on it; registration is global
// (one registry per API major version), so the SDK sees a provider registered through it.
interface OpenTelemetryApi {
  trace: {
    setGlobalTracerProvider(provider: { getTracer(): unknown }): boolean;
    wrapSpanContext(context: unknown): unknown;
    disable(): void;
  };
  INVALID_SPAN_CONTEXT: unknown;
}

function sdkOpenTelemetryApi(): OpenTelemetryApi {
  const sdk = createRequire(import.meta.url).resolve('@anthropic-ai/sdk');
  return createRequire(sdk)('@opentelemetry/api') as OpenTelemetryApi;
}

describe('Claude adapter: turn loop', () => {
  it('follows a tool_use turn with its assistant content and one ok tool_result per call', async () => {
    const firstCalls = [ROOT_CALL, call('a', 'a1', 'a2')];
    const wire = sequence(
      [
        turnOf(
          [
            textBlock(0, '先建根节点'),
            thinkingBlock(1, '根下先放两枝', 'sig-signed-302'),
            toolUse(2, 'toolu_1', ROOT_CALL),
            toolUse(3, 'toolu_2', call('a', 'a1', 'a2')),
          ],
          'tool_use',
        ),
        turnOf([toolUse(0, 'toolu_3', call('b', 'b1'))], 'end_turn'),
      ],
      respond,
    );

    const result = await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

    expect(result.error).toBeUndefined();
    expect(result.emitted).toHaveLength(3);
    const first = sentAt(wire.sent, 1).body;
    const second = sentAt(wire.sent, 2).body;
    expect(second.messages).toStrictEqual([
      { role: 'user', content: TOPIC },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: '先建根节点', citations: null },
          { type: 'thinking', thinking: '根下先放两枝', signature: 'sig-signed-302' },
          { type: 'tool_use', id: 'toolu_1', name: TOOL_NAME, input: firstCalls[0] },
          { type: 'tool_use', id: 'toolu_2', name: TOOL_NAME, input: firstCalls[1] },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' },
          { type: 'tool_result', tool_use_id: 'toolu_2', content: 'ok' },
        ],
      },
    ]);
    expect({ ...second, messages: [] }).toStrictEqual({ ...first, messages: [] });
    expect(sentAt(wire.sent, 2).text).toContain(
      JSON.stringify({ type: 'thinking', thinking: '根下先放两枝', signature: 'sig-signed-302' }),
    );
  });

  it('starts every attempt from the topic alone', async () => {
    const wire = sequence([ROOT_TURN, NATURAL_TURN, ROOT_TURN, NATURAL_TURN], respond);
    const provider = providerOver(wire.fetch);

    const one = await attempt(streamOps(provider, request(TOPIC)));
    const two = await attempt(streamOps(provider, request(TOPIC)));

    expect(one.emitted).toHaveLength(2);
    expect(two.emitted).toHaveLength(2);
    expect(sentAt(wire.sent, 3).body.messages).toStrictEqual([{ role: 'user', content: TOPIC }]);
  });

  it('maps stop_sequence to a natural end after 1 turn', async () => {
    const wire = sequence(
      [turnOf([toolUse(0, 'toolu_root', ROOT_CALL)], 'stop_sequence'), ROOT_TURN],
      respond,
    );

    const result = await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

    expect(result.error).toBeUndefined();
    expect(result.emitted).toHaveLength(1);
    expect(wire.sent).toHaveLength(1);
  });

  // The last row is the SDK's own non-APIError "stream ended" error: not malformed tool input.
  it.each<[string, Reply]>([
    ['stop reason pause_turn', turnOf([ROOT_USE], 'pause_turn')],
    [
      'stop reason model_context_window_exceeded',
      turnOf([ROOT_USE], 'model_context_window_exceeded'),
    ],
    ['a missing stop reason', turnOf([ROOT_USE], null)],
    ['a body that closes before message_delta', [messageStart(), ...ROOT_USE]],
  ])('rejects %s as a transport error after its op', async (_, reply) => {
    const result = await oneTurn(reply);

    expect(result.emitted).toHaveLength(1);
    expect(result.error).toBeInstanceOf(ProviderTransportError);
    expect(result.wire.sent).toHaveLength(1);
  });
});

// A strict-parse failure or an unclosed tool_use block leaves the turn unfinished; the verdict is
// taken at the turn end (proposal "Issue #303 Fixture Triage", turn-end mapping).
describe('Claude adapter: turn-end verdict', () => {
  it.each<[string, StreamEvent[][], number]>([
    ['with no tool call', [], 0],
    ['cutting a truncated tool input at its block stop', [cutToolUse(0, true)], 0],
    ['cutting a tool input whose block never stops', [cutToolUse(0, false)], 0],
    ['after an op of the same turn', [ROOT_USE], 1],
  ])('rejects a refusal %s as refused after one request', async (_, blocks, ops) => {
    const result = await oneTurn(turnOf(blocks, 'refusal'));

    expect(result.emitted).toHaveLength(ops);
    expect(result.error).toBeInstanceOf(ProviderRefusedError);
    expect((result.error as Error).cause).toBeUndefined();
    expect(result.wire.sent).toHaveLength(1);
  });

  it.each<[string, boolean]>([
    ['truncated at its block stop', true],
    ['whose block never stops', false],
  ])(
    'rejects a tool input %s at the token cap as invalid output after the complete op',
    async (_, stops) => {
      const result = await oneTurn(turnOf([ROOT_USE, cutToolUse(1, stops)], 'max_tokens'));

      expect(result.emitted).toHaveLength(1);
      expect(result.error).toBeInstanceOf(ProviderOutputError);
      expect(result.wire.sent).toHaveLength(1);
    },
  );

  it('ends naturally at the token cap when every tool input is complete', async () => {
    const result = await oneTurn(
      turnOf([ROOT_USE, toolUse(1, 'toolu_a', call('a', 'a1'))], 'max_tokens'),
    );

    expect(result.error).toBeUndefined();
    expect(result.emitted.map((op) => op.op)).toStrictEqual(['add_children', 'add_children']);
    expect(result.wire.sent).toHaveLength(1);
  });

  it('rejects a block after an unfinished tool input as invalid output and aborts the request', async () => {
    const wire = sequence(
      [{ open: [messageStart(), ...cutToolUse(0, true), ...toolUse(1, 'toolu_root', ROOT_CALL)] }],
      respond,
    );

    const result = await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

    expect(result.emitted).toStrictEqual([]);
    expect(result.error).toBeInstanceOf(ProviderOutputError);
    expect(sentAt(wire.sent, 1).signal?.aborted).toBe(true);
  });
});

describe('Claude adapter: tool input and fallback', () => {
  it('rejects a truncated partial_json at block stop as invalid output, never repaired', async () => {
    const wire = sequence([turnOf([cutToolUse(0, true)], 'tool_use')], respond);

    const result = await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

    expect(result.emitted).toStrictEqual([]);
    expect(result.error).toBeInstanceOf(ProviderOutputError);
    expect((result.error as Error).message).not.toContain('节点');
    expect(wire.sent).toHaveLength(1);
  });

  // The SDK rejects this at block stop with a message quoting the raw JSON.
  const MALFORMED = rawToolUse(
    0,
    'toolu_bad',
    '{"parentId":"root","children":[{"id":"a","text":"leak-marker"}]}}',
  );
  it.each<[string, Reply]>([
    ['a closed body', turnOf([MALFORMED], 'tool_use')],
    ['an open body', { open: [messageStart(), ...MALFORMED] }],
  ])(
    'rejects malformed input JSON over %s as invalid output without the raw JSON and aborts the request',
    async (_, reply) => {
      const result = await oneTurn(reply);

      expect(result.emitted).toStrictEqual([]);
      expect(result.error).toBeInstanceOf(ProviderOutputError);
      const error = result.error as Error;
      expect(`${error.message}\n${String(error.stack)}`).not.toContain('leak-marker');
      expect(error.cause).toBeUndefined();
      expect(sentAt(result.wire.sent, 1).signal?.aborted).toBe(true);
      expect(result.wire.sent).toHaveLength(1);
    },
  );

  it('replays a fallback-first turn with the fallback block in place and acks only the later call', async () => {
    const wire = sequence(
      [turnOf([fallbackBlock(0), toolUse(1, 'toolu_after', ROOT_CALL)], 'tool_use'), NATURAL_TURN],
      respond,
    );

    const result = await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

    expect(result.error).toBeUndefined();
    expect(result.emitted).toHaveLength(2);
    expect(sentAt(wire.sent, 2).body.messages).toStrictEqual([
      { role: 'user', content: TOPIC },
      {
        role: 'assistant',
        content: [
          FALLBACK_BLOCK,
          { type: 'tool_use', id: 'toolu_after', name: TOOL_NAME, input: ROOT_CALL },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_after', content: 'ok' }],
      },
    ]);
  });

  it('rejects a fallback block after a yielded tool input as a transport error', async () => {
    const wire = sequence(
      [
        turnOf(
          [
            toolUse(0, 'toolu_root', ROOT_CALL),
            fallbackBlock(1),
            toolUse(2, 'toolu_a', call('a', 'a1')),
          ],
          'tool_use',
        ),
        NATURAL_TURN,
      ],
      respond,
    );

    const result = await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

    expect(result.emitted).toHaveLength(1);
    expect(result.error).toBeInstanceOf(ProviderTransportError);
    expect((result.error as Error).message).toBe('Claude fell back after a tool input was yielded');
    expect(wire.sent).toHaveLength(1);
  });

  it('drops thinking blocks before the last fallback block and replays the rest unchanged', async () => {
    const wire = sequence(
      [
        turnOf(
          [
            textBlock(0, '主模型的话'),
            thinkingBlock(1, '', 'sig-primary'),
            redactedThinkingBlock(2, 'redacted-primary'),
            fallbackBlock(3),
            thinkingBlock(4, '换模型后继续', 'sig-fallback'),
            toolUse(5, 'toolu_after', ROOT_CALL),
          ],
          'tool_use',
        ),
        NATURAL_TURN,
      ],
      respond,
    );

    const result = await attempt(streamOps(providerOver(wire.fetch), request(TOPIC)));

    expect(result.error).toBeUndefined();
    expect(result.emitted).toHaveLength(2);
    expect(sentAt(wire.sent, 2).body.messages).toStrictEqual([
      { role: 'user', content: TOPIC },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: '主模型的话', citations: null },
          FALLBACK_BLOCK,
          { type: 'thinking', thinking: '换模型后继续', signature: 'sig-fallback' },
          { type: 'tool_use', id: 'toolu_after', name: TOOL_NAME, input: ROOT_CALL },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_after', content: 'ok' }],
      },
    ]);
  });
});

const REQUEST_ID = 'req_fixture_303';

// ai-provider "Provider HTTP error body withheld": the body carries the key and the request id.
describe('Claude adapter: HTTP failure', () => {
  it.each<[number, string, Record<string, string>]>([
    [529, 'overloaded_error', { 'x-should-retry': 'true' }],
    [500, 'api_error', {}],
  ])(
    'requests a %i exactly once and rejects without its body, key or request id',
    async (status, type, retry) => {
      const logged = consoleSpies();
      const failed = new Response(
        JSON.stringify({
          type: 'error',
          error: { type, message: `body-marker ${API_KEY} ${REQUEST_ID}` },
          request_id: REQUEST_ID,
        }),
        {
          status,
          headers: { 'content-type': 'application/json', 'request-id': REQUEST_ID, ...retry },
        },
      );

      const result = await oneTurn(failed);

      expect(result.wire.sent).toHaveLength(1);
      expect(result.emitted).toStrictEqual([]);
      expect(result.error).toBeInstanceOf(ProviderTransportError);
      const error = result.error as Error;
      expect(error.message).toBe('Claude request failed');
      expect(error.cause).toBeUndefined();
      for (const leaked of ['body-marker', API_KEY, REQUEST_ID]) {
        expect(`${error.message}\n${String(error.stack)}`).not.toContain(leaked);
      }
      for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    },
  );
});
