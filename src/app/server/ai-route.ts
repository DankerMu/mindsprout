import type { ZodType } from 'zod';
import { requireJson, requireUser } from '@/app/server/account-services';
import { type AiServiceForResult, aiServiceFor } from '@/app/server/ai-services';
import { ownsMap } from '@/app/server/map-ownership';
import { readBoundedBody } from '@/app/server/request-body';
import type { TreeOp } from '@/contexts/ai/acl/map';
import { fits, requestText } from '@/contexts/ai/application/context-budget';
import { countChanges } from '@/contexts/ai/application/count-changes';
import type { AiTask } from '@/contexts/ai/application/provider';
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

// Iteration starts in `start`, not on the first pull: `generate`'s timer starts at the first
// `next()`. Disconnect reaches the provider through `signal` alone (Next aborts it when the
// response closes); `cancel` only stops writes, because `return()` would queue behind `next()`.
function eventStream(
  resolved: ResolvedAiService,
  task: AiTask,
  signal: AbortSignal,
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
      // The ops sent so far, for Chat's change counts. Collected synchronously: an await inside
      // the loop would pause generate() at a yield while its idle timer runs.
      const ops: TreeOp[] = [];
      try {
        for await (const event of generate(provider, task, signal, {
          providerId,
          model,
          log,
          source,
        })) {
          // usage stays on the server; ops and reply text are framed. Only tasks whose `text` is
          // not 'none' (Chat) yield text, so Generate, Grow and Import frames are unchanged.
          if (event.type === 'op') {
            ops.push(event.op);
            write(frame('op', event.op));
          } else if (event.type === 'text') {
            write(frame('text', { delta: event.delta }));
          }
        }
        // Chat's done carries the change counts of the ops sent; every other mode sends {}.
        const done = task.mode === 'chat' ? { changes: countChanges(ops) } : {};
        if (!signal.aborted) write(frame('done', done));
      } catch (error) {
        if (!(error instanceof GenerationError)) throw error;
        write(frame('error', { code: error.code, message: error.message, source }));
      }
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
export function streamAiEvents(
  resolved: ResolvedAiService,
  task: AiTask,
  signal: AbortSignal,
  options: { fit?: true } = {},
): Response {
  if (options.fit && !fits(requestText(task), 1, resolved.service.contextTokens)) {
    const refusal = {
      code: 'context-too-large',
      message: CONTEXT_TOO_LARGE_MESSAGE,
      source: resolved.source,
    };
    return new Response(frame('error', refusal), { headers: STREAM_HEADERS });
  }
  return new Response(eventStream(resolved, task, signal), { headers: STREAM_HEADERS });
}
