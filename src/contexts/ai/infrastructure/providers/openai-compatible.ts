import {
  createOpenAICompatible,
  type OpenAICompatibleProviderSettings,
} from '@ai-sdk/openai-compatible';
import {
  APICallError,
  generateText,
  jsonSchema,
  streamText,
  type FinishReason,
  type LanguageModel,
  type ModelMessage,
  type StreamTextTransform,
  type TextStreamPart,
  type ToolModelMessage,
  type ToolSet,
} from 'ai';
import type { NodeId } from '../../acl/map';
import type {
  AiTask,
  ConnectionCheck,
  ConnectionResult,
  Provider,
} from '../../application/provider';
import { runTurnLoop, type TurnEnd, type TurnItem } from '../../application/turn-loop';
import {
  ProviderOutputError,
  ProviderRefusedError,
  ProviderTransportError,
} from '../../domain/errors';
import { connectionResult } from './connection-result';
import { createUserFetch } from './user-transport';

// The OpenAI-compatible adapter (design D3, D4): one single-step AI SDK `streamText` call per turn,
// driven by the shared turn loop. The turn's tool calls are buffered and judged once at the stream
// end (proposal "Issue #301 Fixture Triage"); the first error or abort part aborts the turn's
// request and ends it there (#599). Every failure becomes a provider error with a fixed message
// and no cause.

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
  invalid: boolean;
  failed: boolean;
  finish: FinishReason;
}

// `tool-error` parts are ignored: one always follows an invalid call, which already decides.
function collect(part: Part, turn: TurnParts): void {
  switch (part.type) {
    case 'tool-call':
      if (part.invalid === true) turn.invalid = true;
      else
        turn.calls.push({
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          input: part.input,
        });
      break;
    case 'error':
    case 'abort':
      turn.failed = true;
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
  if (turn.failed) return new ProviderTransportError(REQUEST_FAILED);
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

// Drops each raw part's rawValue (the parsed chunk, so model text) before the SDK buffers the part
// for replay until the turn ends (decision 0046: the byte cap must bound memory); the payload-free
// part still marks one received chunk.
const dropRawValue: StreamTextTransform<ToolSet> = () =>
  new TransformStream<Part, Part>({
    transform(part, controller) {
      controller.enqueue(part.type === 'raw' ? { type: 'raw', rawValue: undefined } : part);
    },
  });

// One activity per raw chunk (its rawValue is already dropped), each reply text delta as it
// arrives (never reasoning; the SDK also streams a refusal as text), and the finish-step
// prompt_tokens, which already count cached input (design D3); no usage event without a count.
function reportOf(part: Part): TurnItem | undefined {
  if (part.type === 'raw') return { type: 'activity' };
  if (part.type === 'text-delta') return { type: 'text', delta: part.text };
  const inputTokens = part.type === 'finish-step' ? part.usage.inputTokens : undefined;
  return inputTokens !== undefined && inputTokens > 0 ? { type: 'usage', inputTokens } : undefined;
}

function ignoreError(): void {
  // Replaces the SDK default, console.error: its errors carry the topic and response bodies.
  // The adapter reads the first error from the stream instead.
}

interface TurnOutcome {
  end: TurnEnd;
  calls: ToolCall[];
}

// Runs one turn to its verdict, yielding its activity, text and usage while it buffers the tool calls,
// then extends the history after a tool-use end with the SDK's assistant message (it keeps
// reasoning parts) and one `ok` result per call. The first error or abort part aborts the turn's
// own request and stops reading: the SDK would otherwise keep one error part per invalid frame of
// an untrusted body until the turn ends (#599), and no later part can change a failed verdict.
// The final step is read only after a tool-use verdict, so a failed or stopped turn never leaves a
// result promise unobserved.
async function* streamTurn(
  model: LanguageModel,
  instructions: string,
  tools: ToolSet,
  history: ModelMessage[],
  signal: AbortSignal,
): AsyncGenerator<TurnItem, TurnOutcome, undefined> {
  const turn: TurnParts = { calls: [], invalid: false, failed: false, finish: 'error' };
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
      include: { rawChunks: true },
      experimental_transform: dropRawValue,
    });
    for await (const part of result.stream) {
      const report = reportOf(part);
      if (report !== undefined) yield report;
      collect(part, turn);
      if (turn.failed) {
        turnAbort.abort();
        break;
      }
    }
    end = verdict(turn);
    if (end === 'tool-use') {
      const { messages } = (await result.finalStep).response;
      history.push(...messages, acknowledged(turn.calls));
    }
  } catch {
    // Swallows the SDK's error (such as a mid-body read failure): an APICallError carries the
    // request body with the topic and may carry the response body.
    end = new ProviderTransportError(REQUEST_FAILED);
  }
  if (end instanceof Error) throw end;
  return { end, calls: turn.calls };
}

// A turn yields its buffered inputs only after its verdict, so a failed turn yields no op.
function attemptTurns(model: LanguageModel, task: AiTask, signal: AbortSignal) {
  // Prior messages first, each a plain string, then the task's user message; tool replays follow.
  const history: ModelMessage[] = [
    ...(task.messages ?? []).map(({ role, text }) => ({ role, content: text })),
    { role: 'user', content: task.user },
  ];
  const tools = toolsFor(task.tools);
  return async function* runTurn(): AsyncGenerator<TurnItem, TurnEnd, undefined> {
    const { end, calls } = yield* streamTurn(model, task.system, tools, history, signal);
    for (const { toolName, input } of calls) yield { type: 'tool-input', name: toolName, input };
    return end;
  };
}

function createChatModel({ model, apiKey, baseURL, fetch }: OpenAICompatibleOptions) {
  // `userEndpoint` selects transport above this SDK settings boundary and is never forwarded.
  // A model object, never a string id: the SDK resolves a string through the AI gateway.
  return createOpenAICompatible({
    name: 'openai-compatible',
    baseURL,
    // Sends stream_options.include_usage, so the endpoint reports the turn's prompt tokens.
    includeUsage: true,
    ...(fetch === undefined ? {} : { fetch }),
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
}: OpenAICompatibleProviderOptions): Provider {
  const chatModel = createChatModel({
    ...options,
    ...(options.userEndpoint === true
      ? {
          fetch: createUserFetch(options.fetch ?? globalThis.fetch, {
            mode: 'errors',
            onOverflow: () => new Error('Generation response exceeds the size limit'),
          }),
        }
      : {}),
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
        runTurn: attemptTurns(chatModel, task, signal),
      });
    },
  };
}
