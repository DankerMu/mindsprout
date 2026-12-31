import {
  createOpenAICompatible,
  type OpenAICompatibleProviderSettings,
} from '@ai-sdk/openai-compatible';
import {
  APICallError,
  NoSuchToolError,
  StreamProviderError,
  TypeValidationError,
  generateText,
  jsonSchema,
  streamText,
  type FinishReason,
  type LanguageModel,
  type ModelMessage,
  type TextStreamPart,
  type ToolModelMessage,
  type ToolSet,
} from 'ai';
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
import { createUserFetch, guardRedirects, redirect, unsupportedImages } from './user-transport';

// The OpenAI-compatible adapter (design D3, D4): one single-step AI SDK `streamText` call per turn,
// driven by the shared turn loop. The turn's tool calls are buffered and judged once at the stream
// end (proposal "Issue #301 Fixture Triage"); the first error or abort part aborts the turn's
// request and ends it there (#599). Activity is counted per response-body chunk at the turn's own
// transport, not from SDK raw parts (#598). Every failure becomes a provider error with a fixed
// message and no cause.

type Task = AiTask | MaterialTask;
type Fetch = typeof globalThis.fetch;

interface OpenAICompatibleOptions {
  apiKey?: string;
  model: string;
  // Chat-completions origin including its version path, such as `https://www.dmxapi.cn/v1`.
  baseURL: string;
  // Transport under the real SDK: tests inject SSE fixtures; composition leaves it unset.
  fetch?: NonNullable<OpenAICompatibleProviderSettings['fetch']>;
  userEndpoint?: boolean;
}

interface OpenAICompatibleProviderOptions extends OpenAICompatibleOptions {
  idFactory: () => NodeId;
}

const MAX_OUTPUT_TOKENS_PER_TURN = 8000;
const CONNECTION_TIMEOUT_MS = 15_000;

// No `execute`: the SDK runs nothing and adds no tool result. No `validate`: the assembler's zod
// parse is the only validation. No `strict`: the request carries the schema as is.
// An empty set sends no tool definition and no tool_choice.
function toolsFor(tools: AiTask['tools']): ToolSet {
  return Object.fromEntries(
    tools.map(({ name, description, inputSchema }) => [
      name,
      { description, inputSchema: jsonSchema(inputSchema) },
    ]),
  );
}

type Part = TextStreamPart<ToolSet>;

interface ToolCall {
  toolCallId: string;
  toolName: string;
  input: unknown;
}

// One turn's buffered parts. `failed` marks an error or abort part, the last part the turn reads;
// `finish` is the `finish` part's reason. It starts as `error`, so a stream that ends without a
// finish part is judged like one whose provider sent no finish_reason.
interface TurnParts {
  calls: ToolCall[];
  arguments: Map<string, string>;
  invalid: boolean;
  failed?: Error;
  finish: FinishReason;
}

type Material = false | 'text' | 'visual';

// The SDK requires a message even on structured errors. A code-only HTTP error
// retains just responseBody; a code-only stream event fails chunk validation.
function rejectedImage(error: unknown) {
  if (StreamProviderError.isInstance(error)) return imageError(error, error.statusCode);
  let payload: unknown;
  if (APICallError.isInstance(error)) {
    try {
      payload = error.data ?? JSON.parse(error.responseBody ?? '');
    } catch {
      // A non-JSON failure has no structured image refusal.
      return false;
    }
  } else if (TypeValidationError.isInstance(error)) payload = error.value;
  return errorEnvelope(payload, APICallError.isInstance(error) ? error.statusCode : undefined);
}

function errorEnvelope(payload: unknown, status?: number) {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    'error' in payload &&
    imageError(payload.error, status)
  );
}

const IMAGE_CODES: readonly unknown[] = [
  'unsupported_image_input',
  'unsupported_image',
  'image_input_not_supported',
];

// Compatible servers may report the same capability discriminator in either field.
function declaresImageRejection(value: object) {
  return (
    ('code' in value && IMAGE_CODES.includes(value.code)) ||
    ('type' in value && IMAGE_CODES.includes(value.type))
  );
}

function imageError(value: unknown, status?: number) {
  if (!value || typeof value !== 'object') return false;
  if (declaresImageRejection(value)) return true;
  if (status !== undefined && ![400, 415, 422].includes(status)) return false;
  if (!('message' in value) || typeof value.message !== 'string') return false;
  const message = value.message.replace(/['"“‘`]?\bimage_url\b['"”’`]?/giu, 'image');
  return (
    unsupportedImages(message) || /\bimage is only supported by certain models\b/iu.test(message)
  );
}

function failedRequest(error: unknown, material: Material) {
  if (material && APICallError.isInstance(error) && redirect(error.statusCode))
    return new ProviderRefusedError('OpenAI-compatible redirect refused');
  if (material === 'visual' && rejectedImage(error)) return new MaterialError('vision-unavailable');
  return new ProviderTransportError(REQUEST_FAILED);
}

// The SDK also marks a decoded but unoffered tool invalid and presents empty
// arguments as {}. Check wire syntax before applying the material evidence rules.
function decodable(
  part: Extract<Part, { type: 'tool-call' }>,
  turn: TurnParts,
  material: Material,
) {
  if (!material) return !part.invalid;
  const raw = turn.arguments.get(part.toolCallId) ?? '';
  if (!raw.trim()) return false;
  if (!part.invalid) return true;
  if (!NoSuchToolError.isInstance(part.error)) return false;
  try {
    JSON.parse(raw);
    return true;
  } catch {
    // Malformed arguments follow the existing pre-output retry policy.
    return false;
  }
}

// `tool-error` parts follow a call the SDK marked invalid, already recorded here.
function collect(part: Part, turn: TurnParts, material: Material): void {
  switch (part.type) {
    case 'tool-input-delta':
      if (material) turn.arguments.set(part.id, (turn.arguments.get(part.id) ?? '') + part.delta);
      break;
    case 'tool-call':
      if (!decodable(part, turn, material)) turn.invalid = true;
      else
        turn.calls.push({
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          input: part.input,
        });
      break;
    case 'error':
    case 'abort':
      turn.failed = failedRequest(part.type === 'error' ? part.error : undefined, material);
      break;
    case 'finish':
      turn.finish = part.finishReason;
      break;
    default:
      break;
  }
}

// D3 turn-end mapping. The SDK maps `stop` with a refusal delta to `content-filter`, a missing
// provider finish_reason to `error` and an unknown one to `other`.
const FINISH_VERDICT: Readonly<Record<FinishReason, TurnEnd | 'refused' | 'unsupported'>> = {
  stop: 'natural',
  // An invalid call has already decided the turn, so every input is complete.
  length: 'natural',
  'tool-calls': 'tool-use',
  'content-filter': 'refused',
  error: 'unsupported',
  interrupted: 'unsupported',
  other: 'unsupported',
};

const REQUEST_FAILED = 'OpenAI-compatible request failed';

// The verdict at the stream end or the first error or abort part, in order: transport failure,
// refusal (even over an invalid call), invalid call, then the turn end. A failure is returned, not
// thrown, so the turn throws it only after leaving the SDK's scope.
function verdict(turn: TurnParts): TurnEnd | Error {
  if (turn.failed) return turn.failed;
  const end = FINISH_VERDICT[turn.finish];
  if (end === 'unsupported') {
    return new ProviderTransportError('OpenAI-compatible turn ended without a supported finish');
  }
  if (end === 'refused') return new ProviderRefusedError('OpenAI-compatible model refused');
  if (turn.invalid) {
    return new ProviderOutputError(
      'OpenAI-compatible tool call is unfinished, malformed or unknown',
    );
  }
  return end;
}

function acknowledged(calls: readonly ToolCall[]): ToolModelMessage {
  return {
    role: 'tool',
    content: calls.map(({ toolCallId, toolName }) => ({
      type: 'tool-result',
      toolCallId,
      toolName,
      output: { type: 'text', value: 'ok' },
    })),
  };
}

// Each reply text delta as it arrives (never reasoning; the SDK also streams a refusal as text),
// and the finish-step prompt_tokens, which already count cached input (design D3); no usage event
// without a count. Activity comes from the transport, not from parts.
function reportOf(part: Part): TurnItem | undefined {
  if (part.type === 'text-delta') return { type: 'text', delta: part.text };
  const inputTokens = part.type === 'finish-step' ? part.usage.inputTokens : undefined;
  return inputTokens !== undefined && inputTokens > 0 ? { type: 'usage', inputTokens } : undefined;
}

// How many response-body chunks the turn has counted so far, the turn's one waiter, if any, and
// the cancel of the turn's response body once it has arrived.
interface ChunkCount {
  counted: number;
  wake: (() => void) | undefined;
  cancel: (() => Promise<void>) | undefined;
}

function wake(count: ChunkCount): void {
  const resume = count.wake;
  count.wake = undefined;
  resume?.();
}

// The turn's transport: hands each response-body chunk on unchanged, one per SDK read with no
// read-ahead, after counting it and waking the turn, so before the SDK parses it. The SDK's cancel
// (it cancels its reader on abort) cancels the body; so does `count.cancel`, which a turn leaving
// early calls before it aborts the request (see `leave`).
function countingFetch(next: Fetch, count: ChunkCount): Fetch {
  return async (input, init) => {
    const response = await next(input, init);
    if (response.body === null) return response;
    const reader = response.body.getReader();
    count.cancel = () => reader.cancel();
    const counted = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            return;
          }
          count.counted += 1;
          wake(count);
          controller.enqueue(value);
        },
        cancel: (reason) => reader.cancel(reason),
      },
      { highWaterMark: 0 },
    );
    return new Response(counted, response);
  };
}

// How the SDK's next() settled, and how many chunks had been counted by then: only those can have
// produced its part.
type Settled = ({ result: IteratorResult<Part> } | { error: unknown }) & { counted: number };

// Asks the SDK for its next part. The one reaction attached to the pending next() records how it
// settled and wakes the turn, so a next() left pending at an early exit never rejects unobserved.
function pull(parts: AsyncIterator<Part>, count: ChunkCount): { settled?: Settled } {
  const slot: { settled?: Settled } = {};
  void parts.next().then(
    (result) => {
      slot.settled = { result, counted: count.counted };
      wake(count);
    },
    (error: unknown) => {
      slot.settled = { error, counted: count.counted };
      wake(count);
    },
  );
  return slot;
}

// Waits for whichever comes first, the pending part or the next counted chunk.
function nextWake(count: ChunkCount): Promise<void> {
  return new Promise((resolve) => {
    count.wake = resolve;
  });
}

// The SDK's parts with one activity per counted chunk, each yielded as soon as it is counted, also
// while the SDK yields no part, and before any part parsed from its chunk. A settled part waits
// only for the activities counted before it settled: chunks counted later, which the SDK keeps
// reading while each activity reaches the consumer, follow the part, so a turn that stops at an
// error part stops reading too (#599). Leaving before the stream ends (a break, a stop or a thrown
// error) cancels the turn's body, aborts its request and returns the SDK iterator; a pending next()
// is already handled.
async function* withActivity(
  stream: AsyncIterable<Part>,
  count: ChunkCount,
  turnAbort: AbortController,
): AsyncGenerator<Part | Extract<TurnItem, { type: 'activity' }>, void, undefined> {
  const parts = stream[Symbol.asyncIterator]();
  let ended = false;
  let reported = 0;
  try {
    for (;;) {
      const slot = pull(parts, count);
      while (slot.settled === undefined || reported < slot.settled.counted) {
        if (reported === count.counted) await nextWake(count);
        else {
          reported += 1;
          yield { type: 'activity' };
        }
      }
      if ('error' in slot.settled) throw slot.settled.error;
      if (slot.settled.result.done === true) {
        ended = true;
        return;
      }
      yield slot.settled.result.value;
    }
  } finally {
    if (!ended) await leave(parts, count, turnAbort);
  }
}

// Cancels the body first, then aborts the request: the user transport pipes the body with the
// request signal, and Node's pipeTo, aborted while a write waits on backpressure (the SDK has
// stopped reading), finishes without cancelling its source. Once its destination is cancelled, the
// abort finds it no longer writable and cancels the original body.
async function leave(
  parts: AsyncIterator<Part>,
  count: ChunkCount,
  turnAbort: AbortController,
): Promise<void> {
  // Its rejection (a body that has already failed) changes nothing here.
  await count.cancel?.().catch(() => undefined);
  turnAbort.abort();
  try {
    await parts.return?.();
  } catch {
    // Swallows the SDK's cleanup rejection after the abort; the turn's verdict is already decided.
  }
}

function ignoreError(): void {
  // Replaces the SDK default, console.error: its errors carry the topic and response bodies.
  // The adapter reads the first error from the stream instead.
}

interface TurnOutcome {
  end: TurnEnd;
  calls: ToolCall[];
}

// One turn's chat model over its counting transport and that transport's chunk count.
interface TurnTransport {
  model: LanguageModel;
  count: ChunkCount;
}

// Runs one turn to its verdict, yielding its activity, text and usage while it buffers the tool calls,
// then extends the history after a tool-use end with the SDK's assistant message (it keeps
// reasoning parts) and one `ok` result per call. The first error or abort part aborts the turn's
// own request and stops reading: the SDK would otherwise keep one error part per invalid frame of
// an untrusted body until the turn ends (#599), and no later part can change a failed verdict.
// No raw chunks are requested, so the SDK's replay buffer keeps no part per received chunk (#598).
// The final step is read only after a tool-use verdict, so a failed or stopped turn never leaves a
// result promise unobserved.
async function* streamTurn(
  { model, count }: TurnTransport,
  material: Material,
  instructions: string,
  tools: ToolSet,
  history: ModelMessage[],
  signal: AbortSignal,
): AsyncGenerator<TurnItem, TurnOutcome, undefined> {
  const turn: TurnParts = { calls: [], arguments: new Map(), invalid: false, finish: 'error' };
  let end: TurnEnd | Error;
  const turnAbort = new AbortController();
  try {
    const result = streamText({
      model,
      instructions,
      messages: [...history],
      tools,
      maxOutputTokens: MAX_OUTPUT_TOKENS_PER_TURN,
      // Each SDK retry is another billed request; generate (D5) owns the single retry.
      maxRetries: 0,
      abortSignal: AbortSignal.any([signal, turnAbort.signal]),
      onError: ignoreError,
      // The SDK's spans and integrations can carry the topic and model output; D5 defers spans.
      telemetry: { isEnabled: false },
    });
    for await (const part of withActivity(result.stream, count, turnAbort)) {
      if (part.type === 'activity') {
        yield part;
        continue;
      }
      const report = reportOf(part);
      if (report !== undefined) yield report;
      collect(part, turn, material);
      if (turn.failed) break;
    }
    end = verdict(turn);
    if (end === 'tool-use') {
      const { messages } = (await result.finalStep).response;
      history.push(...messages, acknowledged(turn.calls));
    }
  } catch (error) {
    // Swallows the SDK's error (such as a mid-body read failure): an APICallError carries the
    // request body with the topic and may carry the response body.
    end = failedRequest(error, material);
  }
  if (end instanceof Error) throw end;
  return { end, calls: turn.calls };
}

// A turn yields its buffered inputs only after its verdict, so a failed turn yields no op. Each turn
// counts its own chunks: the provider, and so `fetch`, is shared across concurrent requests.
function attemptTurns(
  options: OpenAICompatibleOptions,
  fetch: Fetch,
  task: Task,
  signal: AbortSignal,
) {
  // Prior messages first, each a plain string, then the task's user message; tool replays follow.
  const history: ModelMessage[] = [
    ...(task.messages ?? []).map(({ role, text }) => ({ role, content: text })),
    {
      role: 'user',
      content:
        typeof task.user === 'string'
          ? task.user
          : task.user.map((block) =>
              block.kind === 'text'
                ? { type: 'text' as const, text: block.text }
                : { type: 'file' as const, data: block.bytes, mediaType: block.mediaType },
            ),
    },
  ];
  const material =
    typeof task.user === 'string'
      ? false
      : task.user.some((p) => p.kind === 'image')
        ? 'visual'
        : 'text';
  const tools = toolsFor(task.tools);
  return async function* runTurn(): AsyncGenerator<TurnItem, TurnEnd, undefined> {
    const count: ChunkCount = { counted: 0, wake: undefined, cancel: undefined };
    const model = createChatModel({ ...options, fetch: countingFetch(fetch, count) });
    const { end, calls } = yield* streamTurn(
      { model, count },
      material,
      task.system,
      tools,
      history,
      signal,
    );
    for (const { toolName, input } of calls) yield { type: 'tool-input', name: toolName, input };
    return end;
  };
}

function createChatModel({
  model,
  apiKey,
  baseURL,
  fetch,
}: OpenAICompatibleOptions & { fetch: Fetch }) {
  // `userEndpoint` selects transport above this SDK settings boundary and is never forwarded.
  // A model object, never a string id: the SDK resolves a string through the AI gateway.
  return createOpenAICompatible({
    name: 'openai-compatible',
    baseURL,
    // Sends stream_options.include_usage, so the endpoint reports the turn's prompt tokens.
    includeUsage: true,
    fetch,
    ...(apiKey === undefined ? {} : { apiKey }),
  }).chatModel(model);
}

export function createOpenAICompatibleConnectionCheck(
  options: OpenAICompatibleOptions,
): ConnectionCheck {
  return async (signal) => {
    if (signal.aborted) return { result: 'unreachable' };

    const controller = new AbortController();
    let resolveStop: (result: ConnectionResult) => void;
    const stopped = new Promise<ConnectionResult>((resolve) => {
      resolveStop = resolve;
    });
    const abort = () => {
      resolveStop({ result: signal.aborted ? 'unreachable' : 'timeout' });
      controller.abort();
    };
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, CONNECTION_TIMEOUT_MS);
    const received: { status?: number; oversized: boolean } = { oversized: false };
    const receivedResult = () =>
      connectionResult(received.oversized && received.status === 200 ? undefined : received.status);
    try {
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
      const model = createChatModel({ ...options, fetch: transport });
      const answer = generateText({
        model,
        prompt: 'ping',
        maxOutputTokens: 1,
        maxRetries: 0,
        telemetry: { isEnabled: false },
        abortSignal: controller.signal,
      }).then(receivedResult);
      return await Promise.race([stopped, answer]);
    } catch (error) {
      if (received.oversized) return receivedResult();
      // A rejected 200 means the SDK could not use the response, not a successful ping.
      return connectionResult(
        APICallError.isInstance(error) && error.statusCode !== 200 ? error.statusCode : undefined,
      );
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  };
}

export function createOpenAICompatibleProvider({
  idFactory,
  ...options
}: OpenAICompatibleProviderOptions): Provider<Task> {
  // Resolved per request, as the SDK does with no fetch set; the user transport wraps it once.
  const base: Fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const withLimits = (next: Fetch) =>
    options.userEndpoint === true
      ? createUserFetch(next, {
          mode: 'errors',
          onOverflow: () => new Error('Generation response exceeds the size limit'),
        })
      : next;
  const fetch = withLimits(base);
  const materialFetch = withLimits(
    guardRedirects((input, init) => base(input, { ...init, redirect: 'manual' })),
  );
  return {
    async *streamEvents(task, signal) {
      yield* runTurnLoop({
        signal,
        idFactory,
        createAssembler: task.createAssembler,
        maxTurns: task.maxTurns,
        tools: task.tools,
        text: task.text,
        runTurn: attemptTurns(
          options,
          typeof task.user === 'string' ? fetch : materialFetch,
          task,
          signal,
        ),
      });
    },
  };
}
