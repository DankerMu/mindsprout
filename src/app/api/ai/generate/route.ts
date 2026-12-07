import { z } from 'zod';
import { requireJson, requireUser } from '@/app/server/account-services';
import { type AiServiceForResult, aiServiceFor } from '@/app/server/ai-services';
import { MAX_JSON_BODY_BYTES, readBoundedBody } from '@/app/server/request-body';
import { GenerationError, generate } from '@/contexts/ai/application/generate';
import { generateTask } from '@/contexts/ai/application/generate-prompt';
import { logFailure } from '@/shared/failure-log';

// The limit counts UTF-16 code units on the raw string, so it is `length`, not zod's `max`
// (which counts code points past the limit). The topic reaches `generate` untrimmed.
const generateBody = z.strictObject({
  topic: z.string().refine((topic) => topic.length <= 200 && topic.trim() !== ''),
  rootId: z.string().min(1),
});

type GenerateBody = z.infer<typeof generateBody>;

const STREAM_HEADERS = { 'content-type': 'text/event-stream', 'cache-control': 'no-store' };

const encoder = new TextEncoder();

function frame(event: 'op' | 'error' | 'done', data: object): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// Iteration starts in `start`, not on the first pull: `generate`'s timer starts at the first
// `next()`. Disconnect reaches the provider through `signal` alone (Next aborts it when the
// response closes); `cancel` only stops writes, because `return()` would queue behind `next()`.
function eventStream(
  resolved: Extract<AiServiceForResult, { kind: 'service' }>,
  body: GenerateBody,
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
      try {
        for await (const op of generate(provider, generateTask(body.topic, body.rootId), signal, {
          providerId,
          model,
          log,
          source,
        })) {
          write(frame('op', op));
        }
        if (!signal.aborted) write(frame('done', {}));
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

export async function POST(request: Request): Promise<Response> {
  try {
    const unsupported = requireJson(request);
    if (unsupported) return unsupported;
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    // Swallows a body that cannot be read or parsed as JSON; `undefined` then fails the schema.
    let input: unknown;
    try {
      const text = await readBoundedBody(request, MAX_JSON_BODY_BYTES);
      if (text instanceof Response) return text;
      input = JSON.parse(text);
    } catch {
      input = undefined;
    }
    const body = generateBody.safeParse(input);
    if (!body.success) return Response.json({ error: 'invalid-input' }, { status: 400 });
    const resolved = await aiServiceFor(user.id);
    if (resolved.kind !== 'service') {
      return Response.json({ error: resolved.kind }, { status: 503 });
    }
    return new Response(eventStream(resolved, body.data, request.signal), {
      headers: STREAM_HEADERS,
    });
  } catch (error) {
    logFailure('ai.generate.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
