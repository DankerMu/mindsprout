import type { ZodType } from 'zod';
import { requireJson, requireUser } from '@/app/server/account-services';
import { type AiServiceForResult, aiServiceFor } from '@/app/server/ai-services';
import { ownsMap } from '@/app/server/map-ownership';
import { readBoundedBody } from '@/app/server/request-body';
import type { TreeOp } from '@/contexts/ai/acl/map';
import { fits, requestText } from '@/contexts/ai/application/context-budget';
import { countChanges } from '@/contexts/ai/application/count-changes';
import type { AiEvent, AiTask } from '@/contexts/ai/application/provider';
import type { executeMaterial } from '@/contexts/ai/application/material-execution';
import { GenerationError, generate } from '@/contexts/ai/application/generate';

export type ResolvedAiService = Extract<AiServiceForResult, { kind: 'service' }>;

interface AdmittedAiRequest<Body> {
  body: Body;
  resolved: ResolvedAiService;
  // The signed-in user's id, for Chat's history read after admission.
  userId: string;
}

interface AdmitAiRequestOptions<Body> {
  schema: ZodType<Body>;
  maxBytes: number;
  // The id of the stored map the request needs (Chat): a map the user does not own is 404,
  // checked after the schema and before provider resolution.
  mapId?: (body: Body) => string;
}

export async function admitAiRequest<Body>(
  request: Request,
  { schema, maxBytes, mapId }: AdmitAiRequestOptions<Body>,
): Promise<Response | AdmittedAiRequest<Body>> {
  const unsupported = requireJson(request);
  if (unsupported) return unsupported;
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  // Swallows a body that cannot be read or parsed as JSON; `undefined` then fails the schema.
  let input: unknown;
  try {
    const text = await readBoundedBody(request, maxBytes);
    if (text instanceof Response) return text;
    input = JSON.parse(text);
  } catch {
    input = undefined;
  }
  const body = schema.safeParse(input);
  if (!body.success) return Response.json({ error: 'invalid-input' }, { status: 400 });
  if (mapId && !(await ownsMap(user.id, mapId(body.data)))) {
    return Response.json({ error: 'not-found' }, { status: 404 });
  }
  const resolved = await aiServiceFor(user.id);
  if (resolved.kind !== 'service') {
    return Response.json({ error: resolved.kind }, { status: 503 });
  }
  return { body: body.data, resolved, userId: user.id };
}

const STREAM_HEADERS = { 'content-type': 'text/event-stream', 'cache-control': 'no-store' };

const encoder = new TextEncoder();

function frame(event: 'op' | 'text' | 'error' | 'done', data: object): Uint8Array<ArrayBuffer> {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// How a stream ended, for Chat's storing rule (design D7): the outcome, decided once, and what was
// sent. `aborted` is a client disconnect before the terminal frame; `error` is a GenerationError.
export interface StreamEnd {
  outcome: 'done' | 'error' | 'aborted';
  // The task handed to generate(): for Chat, the request the fit procedure chose to send.
  task: AiTask;
  // The text deltas sent, concatenated; the turn loop never yields an empty delta.
  text: string;
  ops: readonly TreeOp[];
  // The first input token count reported across the whole generate() call. A retry happens only
  // while nothing was emitted and resends the same request, so this is the request's first turn.
  inputTokens: number | null;
}

type Sent = Omit<StreamEnd, 'outcome' | 'task'> & { ops: TreeOp[] };

// Records one event in `sent` and returns its frame, if it has one. usage stays on the server;
// only tasks whose `text` is not 'none' (Chat) yield text, so Generate, Grow and Import frames are
// unchanged.
function collect(event: AiEvent, sent: Sent): Uint8Array | undefined {
  if (event.type === 'op') {
    sent.ops.push(event.op);
    return frame('op', event.op);
  }
  if (event.type === 'text') {
    sent.text += event.delta;
    return frame('text', { delta: event.delta });
  }
  if (event.type === 'usage' && sent.inputTokens === null) sent.inputTokens = event.inputTokens;
  return undefined;
}

// A refusal before the provider call: the error codes no GenerationError carries, with fixed
// diagnostics that never hold request text.
type RefusalCode = 'context-too-large' | 'summary-failed';

const REFUSAL_MESSAGES: Record<RefusalCode, string> = {
  'context-too-large': 'The request does not fit the model context length',
  'summary-failed': 'The earlier conversation could not be summarised',
};

function refusal(code: RefusalCode, source: ResolvedAiService['source']): Uint8Array<ArrayBuffer> {
  return frame('error', { code, message: REFUSAL_MESSAGES[code], source });
}

// What a prepare step decides inside the stream, before the provider call (Chat's fit procedure,
// design D8): the task to send, a refusal, or a client disconnect.
export type Prepared =
  { kind: 'send'; task: AiTask } | { kind: 'refuse'; code: RefusalCode } | { kind: 'aborted' };

type Write = (chunk?: Uint8Array) => void;

// Runs the prepare step; a refusal writes its one error frame and an abort writes nothing. Either
// closes the stream and returns undefined: nothing was sent, so no end hook runs.
async function preparedTask(
  prepare: () => Promise<Prepared>,
  source: ResolvedAiService['source'],
  write: Write,
): Promise<AiTask | undefined> {
  const prepared = await prepare();
  if (prepared.kind === 'send') return prepared.task;
  if (prepared.kind === 'refuse') write(refusal(prepared.code, source));
  write();
  return undefined;
}

// A material run can span many generation tasks but has one Import terminal frame.
type StreamTask =
  | AiTask
  | {
      mode: 'material';
      events: (
        signal: AbortSignal,
        options: Parameters<typeof executeMaterial>[3],
      ) => AsyncIterable<AiEvent>;
    };

function streamFailure(task: StreamTask, error: unknown) {
  if (error instanceof GenerationError) return error;
  // A confirmed material request must always have a fixed terminal diagnostic.
  if (task.mode === 'material') return new GenerationError('provider-error');
  throw error;
}

// Streams the task, writing each op and text frame as it arrives; returns how
// the stream ended and its terminal frame, which the caller writes after the end hook.
async function runTask(
  resolved: ResolvedAiService,
  task: StreamTask,
  signal: AbortSignal,
  write: Write,
): Promise<{ end: Omit<StreamEnd, 'task'>; terminal: Uint8Array | undefined }> {
  const { service, source } = resolved;
  const { provider, providerId, model, log } = service;
  // What was sent so far, collected synchronously: an await inside the loop would pause
  // generate() at a yield while its idle timer runs.
  const sent: Sent = { text: '', ops: [], inputTokens: null };
  let outcome: StreamEnd['outcome'] = 'aborted';
  let terminal: Uint8Array | undefined;
  let truncated = false;
  try {
    const options = {
      providerId,
      model,
      log,
      source,
      ...(task.mode === 'chat'
        ? {}
        : {
            onTruncation(value: boolean) {
              truncated = value;
            },
          }),
    };
    const events =
      task.mode === 'material'
        ? task.events(signal, options)
        : generate(provider, task, signal, options);
    for await (const event of events) {
      if (task.mode === 'material' && signal.aborted) break;
      const chunk = collect(event, sent);
      if (chunk !== undefined) write(chunk);
    }
    const done = task.mode === 'chat' ? { changes: countChanges(sent.ops) } : { truncated };
    if (!signal.aborted) {
      outcome = 'done';
      terminal = frame('done', done);
    }
  } catch (error) {
    const safe = streamFailure(task, error);
    outcome = 'error';
    terminal = frame('error', { code: safe.code, message: safe.message, source });
  }
  return { end: { outcome, ...sent }, terminal };
}

// Iteration starts in `start`, not on the first pull: `generate`'s timer starts at the first
// `next()`. Next aborts the request signal on disconnect. For material runs also cancel
// outstanding provider work immediately if the response consumer closes its reader first.
// A prepare step runs before generate() is created; only it awaits before the provider call.
// `onEnd` runs once the outcome is decided and before the terminal frame, also after a disconnect.
function eventStream(
  resolved: ResolvedAiService,
  input: StreamTask | (() => Promise<Prepared>),
  signal: AbortSignal,
  onEnd: ((end: StreamEnd) => Promise<void>) | undefined,
): ReadableStream<Uint8Array> {
  let cancelled = false;
  const disconnect =
    typeof input !== 'function' && input.mode === 'material' ? new AbortController() : undefined;
  const active = disconnect ? AbortSignal.any([signal, disconnect.signal]) : signal;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      // Both enqueue and close throw on a cancelled stream; nothing is written after a cancel.
      const write: Write = (chunk) => {
        if (cancelled) return;
        if (chunk === undefined) controller.close();
        else if (!disconnect || !active.aborted) controller.enqueue(chunk);
      };
      const task =
        typeof input === 'function' ? await preparedTask(input, resolved.source, write) : input;
      if (task === undefined) return;
      const { end, terminal } = await runTask(resolved, task, active, write);
      if (onEnd !== undefined && task.mode !== 'material') await onEnd({ ...end, task });
      if (terminal !== undefined) write(terminal);
      write();
    },
    cancel() {
      cancelled = true;
      disconnect?.abort();
    },
  });
}

// `task` is the task to send, or Chat's prepare step, which runs inside the stream and decides the
// task or a refusal (design D8). `fit` checks a task with ratio 1 against the service's context
// length before any provider call (spec ai-context-budget "An import that does not fit is
// refused"); only Import sets it. `onEnd` is awaited when the stream ends, before its terminal
// frame; only Chat sets it, to store the turn, and it must not reject.
export function streamAiEvents(
  resolved: ResolvedAiService,
  task: StreamTask | (() => Promise<Prepared>),
  signal: AbortSignal,
  options: { fit?: true; onEnd?: (end: StreamEnd) => Promise<void> } = {},
): Response {
  const { contextTokens } = resolved.service;
  if (
    typeof task !== 'function' &&
    options.fit &&
    task.mode !== 'material' &&
    !fits(requestText(task), 1, contextTokens)
  ) {
    return new Response(refusal('context-too-large', resolved.source), { headers: STREAM_HEADERS });
  }
  return new Response(eventStream(resolved, task, signal, options.onEnd), {
    headers: STREAM_HEADERS,
  });
}
