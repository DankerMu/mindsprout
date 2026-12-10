import type { ZodType } from 'zod';
import { requireJson, requireUser } from '@/app/server/account-services';
import { type AiServiceForResult, aiServiceFor } from '@/app/server/ai-services';
import { ownsMap } from '@/app/server/map-ownership';
import { readBoundedBody } from '@/app/server/request-body';
import type { TreeOp } from '@/contexts/ai/acl/map';
import { fits, requestText } from '@/contexts/ai/application/context-budget';
import { countChanges } from '@/contexts/ai/application/count-changes';
import type { AiEvent, AiTask } from '@/contexts/ai/application/provider';
import { GenerationError, generate } from '@/contexts/ai/application/generate';

type ResolvedAiService = Extract<AiServiceForResult, { kind: 'service' }>;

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
  // The text deltas sent, concatenated; the turn loop never yields an empty delta.
  text: string;
  ops: readonly TreeOp[];
  // The first input token count reported across the whole generate() call. A retry happens only
  // while nothing was emitted and resends the same request, so this is the request's first turn.
  inputTokens: number | null;
}

type Sent = Omit<StreamEnd, 'outcome'> & { ops: TreeOp[] };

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

// Iteration starts in `start`, not on the first pull: `generate`'s timer starts at the first
// `next()`. Disconnect reaches the provider through `signal` alone (Next aborts it when the
// response closes); `cancel` only stops writes, because `return()` would queue behind `next()`.
// `onEnd` runs once the outcome is decided and before the terminal frame, also after a disconnect.
function eventStream(
  resolved: ResolvedAiService,
  task: AiTask,
  signal: AbortSignal,
  onEnd: ((end: StreamEnd) => Promise<void>) | undefined,
): ReadableStream<Uint8Array> {
  let cancelled = false;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      // Both enqueue and close throw on a cancelled stream; nothing is written after a cancel.
      const write = (chunk?: Uint8Array): void => {
        if (cancelled) return;
        if (chunk === undefined) controller.close();
        else controller.enqueue(chunk);
      };
      const { service, source } = resolved;
      const { provider, providerId, model, log } = service;
      // What was sent so far, collected synchronously: an await inside the loop would pause
      // generate() at a yield while its idle timer runs.
      const sent: Sent = { text: '', ops: [], inputTokens: null };
      let outcome: StreamEnd['outcome'] = 'aborted';
      let terminal: Uint8Array | undefined;
      try {
        for await (const event of generate(provider, task, signal, {
          providerId,
          model,
          log,
          source,
        })) {
          const chunk = collect(event, sent);
          if (chunk !== undefined) write(chunk);
        }
        // Chat's done carries the change counts of the ops sent; every other mode sends {}.
        const done = task.mode === 'chat' ? { changes: countChanges(sent.ops) } : {};
        if (!signal.aborted) {
          outcome = 'done';
          terminal = frame('done', done);
        }
      } catch (error) {
        if (!(error instanceof GenerationError)) throw error;
        outcome = 'error';
        terminal = frame('error', { code: error.code, message: error.message, source });
      }
      if (onEnd !== undefined) await onEnd({ outcome, ...sent });
      if (terminal !== undefined) write(terminal);
      write();
    },
    cancel() {
      cancelled = true;
    },
  });
}

// The fixed diagnostic of a request refused before the provider call; never request text.
const CONTEXT_TOO_LARGE_MESSAGE = 'The request does not fit the model context length';

// `fit` checks the request with ratio 1 against the service's context length before any provider
// call (spec ai-context-budget "An import that does not fit is refused"); only Import sets it.
// `onEnd` is awaited when the stream ends, before its terminal frame; only Chat sets it, to store
// the turn, and it must not reject.
export function streamAiEvents(
  resolved: ResolvedAiService,
  task: AiTask,
  signal: AbortSignal,
  options: { fit?: true; onEnd?: (end: StreamEnd) => Promise<void> } = {},
): Response {
  if (options.fit && !fits(requestText(task), 1, resolved.service.contextTokens)) {
    const refusal = {
      code: 'context-too-large',
      message: CONTEXT_TOO_LARGE_MESSAGE,
      source: resolved.source,
    };
    return new Response(frame('error', refusal), { headers: STREAM_HEADERS });
  }
  return new Response(eventStream(resolved, task, signal, options.onEnd), {
    headers: STREAM_HEADERS,
  });
}
