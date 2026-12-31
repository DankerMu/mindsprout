import Anthropic, { APIError, type ClientOptions } from '@anthropic-ai/sdk';
import { partialParse } from '@anthropic-ai/sdk/_vendor/partial-json-parser/parser';
import type {
  BetaContentBlock,
  BetaContentBlockParam,
  BetaMessageParam,
  BetaMessageStreamParams,
  BetaRawContentBlockDelta,
  BetaRawMessageStreamEvent,
  BetaStopReason,
  BetaTextBlock,
  BetaThinkingBlock,
  BetaToolResultBlockParam,
  BetaUsage,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { NodeId } from '../../acl/map';
import type { MaterialTask } from '../../application/import-prompt';
import type {
  AiTask,
  ConnectionCheck,
  ConnectionResult,
  Provider,
} from '../../application/provider';
import { runTurnLoop, type TurnEnd, type TurnItem } from '../../application/turn-loop';
import {
  MaterialError,
  ProviderOutputError,
  ProviderRefusedError,
  ProviderTransportError,
} from '../../domain/errors';
import { connectionResult } from './connection-result';
import { createUserFetch } from './user-transport';

// The Claude adapter (design D3, D4): one raw `client.beta.messages.create` stream per turn,
// driven by the shared turn loop. Every failure becomes a provider error with a fixed message and no cause
// (proposal "Issue #303 Fixture Triage").

type Task = AiTask | MaterialTask;

interface AnthropicOptions {
  apiKey: string;
  model: string;
  // Gateway origin such as dmxapi; unset means the SDK default host.
  baseURL?: string;
  // Tests inject responses under the real SDK client; composition leaves the transport unset.
  fetch?: ClientOptions['fetch'];
  userEndpoint?: boolean;
}

interface AnthropicProviderOptions extends AnthropicOptions {
  idFactory: () => NodeId;
}

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
// Matches the installed SDK's normal protocol header (client.ts); user ambient aliases cannot erase it.
const SDK_ANTHROPIC_VERSION = '2026-10-21';
const MAX_TOKENS_PER_TURN = 8000;

function requestBody(
  model: string,
  task: Task,
  messages: readonly BetaMessageParam[],
): BetaMessageStreamParams {
  return {
    model,
    max_tokens: MAX_TOKENS_PER_TURN,
    // The SDK sends `betas` as the anthropic-beta header, never in the body.
    ...(typeof task.user === 'string'
      ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const }
      : {}),
    output_config: { effort: task.effort },
    system: [{ type: 'text', text: task.system, cache_control: { type: 'ephemeral' } }],
    // A task with no tools sends neither key.
    ...(task.tools.length === 0
      ? {}
      : {
          tools: task.tools.map(({ name, description, inputSchema }) => ({
            name,
            description,
            input_schema: inputSchema,
            strict: true,
            eager_input_streaming: true,
          })),
          tool_choice: { type: 'auto' },
        }),
    messages: [...messages],
  };
}

const UNFINISHED_INPUT = 'Claude tool input is unfinished or not valid JSON';

// One turn's tool inputs by content index. `json` holds the tool name and `partial_json` text of
// each open tool_use block; `inputs` the strict parse of each stopped one. The SDK's `block.input`
// is never read: it is a partial-JSON parse that silently completes truncated input. Tools the task
// did not offer are deferred to the stop reason and suppress every later tool input. Unfinished input still aborts
// when another block starts; only a terminal refusal can supersede either invalidity. `replied`
// records a non-empty text delta of a text task (`replies`), which the turn loop forwards.
interface TurnInputs {
  material: false | 'text' | 'visual';
  json: Map<number, { name: string; json: string }>;
  inputs: Map<number, unknown>;
  toolNames: ReadonlySet<string>;
  unfinished: boolean;
  unknownTool: boolean | { name: string; json: string };
  replies: boolean;
  replied: boolean;
}

// D3/D4 turn-end mapping, in order. A refusal wins over an unfinished input: a decline while a
// tool_use block is open returns the refusal directly and cuts that block. An open block left at
// the message end is unfinished too. Claude has no content-filter stop reason.
function turnEnd(reason: BetaStopReason | null, turn: TurnInputs): TurnEnd {
  if (reason === 'refusal') throw new ProviderRefusedError('Claude refused the request');
  if (turn.unknownTool === true) throw new ProviderOutputError('Claude called an unknown tool');
  if (turn.unfinished || turn.json.size > 0) throw new ProviderOutputError(UNFINISHED_INPUT);
  if (reason === 'tool_use') return 'tool-use';
  if (reason === 'end_turn' || reason === 'stop_sequence' || reason === 'max_tokens') {
    return 'natural';
  }
  throw new ProviderTransportError('Claude turn ended with an unsupported stop reason');
}

function parseStrict(json: string): { input: unknown } | undefined {
  try {
    return { input: JSON.parse(json) as unknown };
  } catch {
    // The explicitly exported vendored parser preserves the pinned SDK's fatal/non-truncated
    // classification. Its value is discarded: JSON.parse remains the only acceptance path.
    try {
      partialParse(json);
    } catch {
      // Swallows the parser error and raw JSON; the fixed provider error is the only surface.
      throw new ProviderOutputError(UNFINISHED_INPUT);
    }
    return undefined;
  }
}

function startBlock(
  event: Extract<BetaRawMessageStreamEvent, { type: 'content_block_start' }>,
  turn: TurnInputs,
): void {
  // Only a refusal may end a turn with an unfinished input, and nothing follows it on the stream.
  if (turn.unfinished) throw new ProviderOutputError(UNFINISHED_INPUT);
  const block = event.content_block;
  if (block.type === 'tool_use' && !turn.unknownTool) {
    // Material evidence ordering must see a decoded tree call even if it was not offered.
    if (turn.material || turn.toolNames.has(block.name))
      turn.json.set(event.index, { name: block.name, json: '' });
    else turn.unknownTool = true;
  }
  // An emitted op or forwarded text cannot be withdrawn, so a fallback hop after one ends the attempt.
  if (block.type === 'fallback' && (turn.inputs.size > 0 || turn.replied)) {
    throw new ProviderTransportError('Claude fell back after output was yielded');
  }
}

function stopBlock(index: number, turn: TurnInputs): TurnItem | undefined {
  const open = turn.json.get(index);
  if (open === undefined) return undefined;
  turn.json.delete(index);
  // As on the text path, suppress later calls until a possible terminal refusal.
  // Only the material path needs the unoffered arguments for evidence precedence.
  if (!turn.toolNames.has(open.name)) {
    turn.unknownTool = open;
    return undefined;
  }
  const parsed = parseStrict(open.json);
  if (parsed === undefined) {
    turn.unfinished = true;
    return undefined;
  }
  turn.inputs.set(index, parsed.input);
  return { type: 'tool-input', name: open.name, input: parsed.input };
}

// Returns the text delta or the tool input completed by `event`, if any.
function acceptEvent(event: BetaRawMessageStreamEvent, turn: TurnInputs): TurnItem | undefined {
  if (event.type === 'content_block_start') {
    startBlock(event, turn);
  } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
    turn.replied ||= turn.replies && event.delta.text !== '';
    return { type: 'text', delta: event.delta.text };
  } else if (event.type === 'content_block_delta' && event.delta.type === 'input_json_delta') {
    const open = turn.json.get(event.index);
    if (open !== undefined) open.json += event.delta.partial_json;
  } else if (event.type === 'content_block_stop') {
    return stopBlock(event.index, turn);
  }
  return undefined;
}

// Block types dropped before the last fallback block on replay (vendor "Continuing the
// conversation" table). `connector_text` is not in the SDK's content union, hence a string set.
const DROPPED_BEFORE_FALLBACK: ReadonlySet<string> = new Set([
  'thinking',
  'redacted_thinking',
  'connector_text',
]);

// Turn n's assistant content as received (fallback blocks in place) minus the blocks above before
// the last fallback block, with each tool_use input replaced by its strict parse, then one `ok`
// tool_result per tool_use, in order. A turn that kept a tool_use before a fallback block has
// already rejected, so every acked call follows the last fallback; an unfinished turn has
// rejected too, so every replayed input passed the strict parse.
function acknowledged(content: readonly BetaContentBlock[], turn: TurnInputs): BetaMessageParam[] {
  const lastFallback = content.map((block) => block.type).lastIndexOf('fallback');
  const replay = content.flatMap((block, index): BetaContentBlockParam[] => {
    if (index < lastFallback && DROPPED_BEFORE_FALLBACK.has(block.type)) return [];
    if (block.type !== 'tool_use') return [block];
    return [{ type: 'tool_use', id: block.id, name: block.name, input: turn.inputs.get(index) }];
  });
  const acks = content.flatMap((block): BetaToolResultBlockParam[] =>
    block.type === 'tool_use'
      ? [{ type: 'tool_result', tool_use_id: block.id, content: 'ok' }]
      : [],
  );
  return [
    { role: 'assistant', content: replay },
    { role: 'user', content: acks },
  ];
}

function redirect(status: unknown) {
  return typeof status === 'number' && status >= 300 && status < 400;
}

// Never expose the SDK error: it can contain material or credentials.
function imageRejection(error: unknown) {
  if (!(error instanceof APIError)) return false;
  if (error.errorCode === 'unsupported_image_input') return true;
  if (
    error.status !== undefined &&
    error.status !== 400 &&
    error.status !== 422 &&
    error.status !== 415
  )
    return false;
  const unsupported =
    /\b(?:does(?: not|n['’]t) support (?:images?|vision)|(?:images?|vision)(?: inputs?)? (?:is |are )?(?:not supported|unsupported)|unsupported (?:image|vision) inputs?)\b/iu;
  return (
    error.type === 'invalid_request_error' &&
    typeof error.apiMessage === 'string' &&
    unsupported.test(error.apiMessage)
  );
}

function classified(error: unknown, material: TurnInputs['material']): Error {
  if (material && error instanceof APIError && redirect(error.status))
    return new ProviderRefusedError('Claude redirect refused');
  if (material === 'visual' && imageRejection(error))
    return new MaterialError('vision-unavailable');
  if (
    error instanceof MaterialError ||
    error instanceof ProviderOutputError ||
    error instanceof ProviderTransportError ||
    error instanceof ProviderRefusedError
  ) {
    return error;
  }
  return new ProviderTransportError('Claude request failed');
}

// Only replay state lives here. Tool inputs intentionally stay out of content until acknowledged()
// substitutes the adapter's strict parse; the SDK never partially parses them on this raw stream.
function applyTextDelta(block: BetaTextBlock, delta: BetaRawContentBlockDelta): BetaTextBlock {
  if (delta.type === 'text_delta') return { ...block, text: block.text + delta.text };
  if (delta.type === 'citations_delta') {
    return { ...block, citations: [...(block.citations ?? []), delta.citation] };
  }
  return block;
}

function applyThinkingDelta(
  block: BetaThinkingBlock,
  delta: BetaRawContentBlockDelta,
): BetaThinkingBlock {
  if (delta.type === 'thinking_delta') {
    return { ...block, thinking: block.thinking + delta.thinking };
  }
  if (delta.type === 'signature_delta') return { ...block, signature: delta.signature };
  return block;
}

function accumulateDelta(
  event: Extract<BetaRawMessageStreamEvent, { type: 'content_block_delta' }>,
  content: BetaContentBlock[],
): void {
  const block = content[event.index];
  if (block === undefined) return;
  if (block.type === 'text') {
    content[event.index] = applyTextDelta(block, event.delta);
  } else if (block.type === 'thinking') {
    content[event.index] = applyThinkingDelta(block, event.delta);
  } else if (block.type === 'compaction' && event.delta.type === 'compaction_delta') {
    content[event.index] = {
      ...block,
      content: event.delta.content,
      encrypted_content: event.delta.encrypted_content,
    };
  }
}

function accumulateContent(event: BetaRawMessageStreamEvent, content: BetaContentBlock[]): void {
  if (event.type === 'content_block_start') {
    content[event.index] = { ...event.content_block };
  } else if (event.type === 'content_block_delta') accumulateDelta(event, content);
}

interface TurnOutcome {
  end: TurnEnd;
  content: BetaContentBlock[];
}

// The turn's input tokens, cached input included (design D3), from message_start only: the
// message_delta usage is cumulative and nullable. A gateway may send no usage, hence the runtime
// checks; without an input count there is no usage event, never a sum of cache counts alone.
function turnUsage(event: BetaRawMessageStreamEvent): TurnItem | undefined {
  if (event.type !== 'message_start') return undefined;
  const usage = event.message.usage as Partial<BetaUsage> | undefined;
  if (typeof usage?.input_tokens !== 'number') return undefined;
  const cached = (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  const inputTokens = usage.input_tokens + cached;
  return inputTokens > 0 ? { type: 'usage', inputTokens } : undefined;
}

function rejectFallback(event: BetaRawMessageStreamEvent, material: TurnInputs['material']) {
  if (!material || !fellBack(event)) return;
  if (material === 'visual') throw new MaterialError('vision-unavailable');
  throw new ProviderRefusedError('Claude fallback refused');
}

function fellBack(event: BetaRawMessageStreamEvent) {
  if (event.type === 'content_block_start') return event.content_block.type === 'fallback';
  const usage =
    event.type === 'message_start'
      ? event.message.usage
      : 'usage' in event
        ? event.usage
        : undefined;
  return usage?.iterations?.some((item) => item.type === 'fallback_message');
}

// Raw events arrive before SDK tool-input parsing. Creation and iteration failures share the safe
// classification; iteration failures also abort the wire. A consumer return closes the raw
// iterator, whose own cleanup aborts an unfinished request.
async function* streamTurn(
  client: Anthropic,
  body: BetaMessageStreamParams,
  signal: AbortSignal,
  turn: TurnInputs,
): AsyncGenerator<TurnItem, TurnOutcome, undefined> {
  const content: BetaContentBlock[] = [];
  let stopReason: BetaStopReason | null = null;
  try {
    const policy = turn.material
      ? { headers: { 'anthropic-beta': null }, fetchOptions: { redirect: 'manual' as const } }
      : {};
    const stream = await client.beta.messages.create(
      { ...body, stream: true },
      { signal, ...policy },
    );
    try {
      for await (const event of stream) {
        yield { type: 'activity' };
        rejectFallback(event, turn.material);
        const usage = turnUsage(event);
        if (usage !== undefined) yield usage;
        accumulateContent(event, content);
        if (event.type === 'message_delta') stopReason = event.delta.stop_reason;
        const item = acceptEvent(event, turn);
        if (item !== undefined) yield item;
      }
      const end = turnEnd(stopReason, turn);
      if (typeof turn.unknownTool === 'object') {
        const { name, json } = turn.unknownTool;
        const parsed = parseStrict(json);
        if (!parsed) throw new ProviderOutputError(UNFINISHED_INPUT);
        yield { type: 'tool-input', name, input: parsed.input };
      }
      return { end, content };
    } catch (error) {
      stream.controller.abort();
      throw error;
    }
  } catch (error) {
    throw classified(error, turn.material);
  }
}

function openingMessages(task: Task): BetaMessageParam[] {
  const { user } = task;
  if (typeof user !== 'string') {
    const content = user.map((part, i): BetaContentBlockParam => {
      const cache = i === user.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {};
      if (part.kind === 'text') return { type: 'text', text: part.text, ...cache };
      return {
        type: 'image',
        source: {
          type: 'base64',
          media_type: part.mediaType,
          data: Buffer.from(part.bytes).toString('base64'),
        },
        ...cache,
      };
    });
    return [{ role: 'user', content }];
  }
  // Prior messages first, then the task's user message, each a plain string except the first user
  // message among them: one text block carrying the cache breakpoint (BetaTextBlockParam). It is
  // built once here, so every continuation turn resends it unchanged; tool replays follow.
  const opening = [...(task.messages ?? []), { role: 'user' as const, text: user }];
  const cached = opening.findIndex(({ role }) => role === 'user');
  return opening.map(({ role, text }, index): BetaMessageParam => ({
    role,
    content:
      index === cached ? [{ type: 'text', text, cache_control: { type: 'ephemeral' } }] : text,
  }));
}

function attemptTurns(client: Anthropic, model: string, task: Task, signal: AbortSignal) {
  const history = openingMessages(task);
  const material =
    typeof task.user === 'string'
      ? false
      : task.user.some((block) => block.kind === 'image')
        ? 'visual'
        : 'text';
  return async function* runTurn(): AsyncGenerator<TurnItem, TurnEnd, undefined> {
    const turn: TurnInputs = {
      material,
      json: new Map(),
      inputs: new Map(),
      toolNames: new Set(task.tools.map((tool) => tool.name)),
      unfinished: false,
      unknownTool: false,
      replies: task.text !== 'none',
      replied: false,
    };
    const body = requestBody(model, task, history);
    const { end, content } = yield* streamTurn(client, body, signal, turn);
    if (end === 'tool-use') history.push(...acknowledged(content, turn));
    return end;
  };
}

function suppressedCustomHeaders(): [string, null][] {
  const suppressed: [string, null][] = [];
  const custom = process.env.ANTHROPIC_CUSTOM_HEADERS;
  if (custom) {
    // Match the SDK's parsing exactly so every ambient name is nulled before pinned auth headers.
    for (const line of custom.split('\n')) {
      const colon = line.indexOf(':');
      if (colon >= 0) suppressed.push([line.substring(0, colon).trim(), null]);
    }
  }
  return suppressed;
}

function createClient({ apiKey, baseURL, fetch, userEndpoint }: AnthropicOptions) {
  return new Anthropic({
    // Passed so the SDK never reads ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or the on-disk
    // credential chain for a key.
    apiKey,
    // SDK 1.13 sends `apiKey` as `Authorization: Bearer`; the key travels only as x-api-key.
    // User endpoints additionally null every ambient custom-header name; platform headers remain.
    defaultHeaders:
      userEndpoint === true
        ? [
            ...suppressedCustomHeaders(),
            ['x-api-key', apiKey],
            ['authorization', null],
            ['anthropic-version', SDK_ANTHROPIC_VERSION],
          ]
        : { 'x-api-key': apiKey, authorization: null },
    // null, not undefined: an unset baseURL is the SDK default host, never ANTHROPIC_BASE_URL.
    baseURL: baseURL ?? null,
    // Each SDK retry is another billed request; generate (D5) owns the single retry.
    maxRetries: 0,
    // The SDK's debug log prints request and response bodies, which carry the topic.
    logLevel: 'off',
    // Given, so the SDK ignores ANTHROPIC_OPEN_TELEMETRY*: its spans can carry the topic and model
    // output (content mode), and design D5 defers spans.
    openTelemetry: false,
    fetch,
  });
}

const CONNECTION_TIMEOUT_MS = 15_000;

export function createAnthropicConnectionCheck(options: AnthropicOptions): ConnectionCheck {
  const { model } = options;
  return async (signal) => {
    if (signal.aborted) return { result: 'unreachable' };

    // Every probe is a user-endpoint operation, with invocation-local SDK and transport state.
    const received: { status?: number; oversized: boolean } = { oversized: false };
    const receivedResult = () =>
      connectionResult(received.oversized && received.status === 200 ? undefined : received.status);
    const transport = createUserFetch(
      async (input, init) => {
        const response = await (options.fetch ?? globalThis.fetch)(input, init);
        received.status = response.status;
        return response;
      },
      {
        mode: 'all',
        onOverflow: () => {
          received.oversized = true;
          return new Error('Probe response exceeds the size limit');
        },
      },
    );
    const client = createClient({ ...options, userEndpoint: true, fetch: transport });
    const controller = new AbortController();
    const abort = () => {
      controller.abort();
    };
    // The SDK's fetch timeout ends at the headers. The probe deadline also covers a stalled body.
    const stopped = new Promise<ConnectionResult>((resolve) => {
      controller.signal.onabort = () => {
        resolve({ result: signal.aborted ? 'unreachable' : 'timeout' });
      };
    });
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, CONNECTION_TIMEOUT_MS);
    try {
      const answer = client.messages
        .create(
          { model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] },
          { signal: controller.signal, fetchOptions: { redirect: 'manual' } },
        )
        .withResponse()
        .then(() => receivedResult());
      return await Promise.race([stopped, answer]);
    } catch (error) {
      if (received.oversized) return receivedResult();
      return connectionResult(
        error instanceof APIError && typeof error.status === 'number' && error.status !== 200
          ? error.status
          : undefined,
      );
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      controller.signal.onabort = null;
    }
  };
}

// Strip 3xx bodies before the user size guard or SDK reads them. A large or stalled
// redirect must not turn a terminal refusal into a retryable transport failure.
function guardRedirects(next: typeof globalThis.fetch): typeof globalThis.fetch {
  return async (input, init) => {
    const response = await next(input, init);
    if (!redirect(response.status)) return response;
    void response.body?.cancel().catch(() => undefined);
    return new Response(null, { status: response.status });
  };
}

export function createAnthropicProvider(options: AnthropicProviderOptions): Provider<Task> {
  const { model, idFactory } = options;
  const fetch = guardRedirects(options.fetch ?? globalThis.fetch);
  const client = createClient({
    ...options,
    ...(options.userEndpoint === true
      ? {
          fetch: createUserFetch(fetch, {
            mode: 'errors',
            onOverflow: () => new Error('Generation response exceeds the size limit'),
          }),
        }
      : { fetch }),
  });
  return {
    async *streamEvents(task, signal) {
      yield* runTurnLoop({
        signal,
        idFactory,
        createAssembler: task.createAssembler,
        maxTurns: task.maxTurns,
        tools: task.tools,
        text: task.text,
        runTurn: attemptTurns(client, model, task, signal),
      });
    },
  };
}
