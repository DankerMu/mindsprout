import type { ZodType } from 'zod';
import { consumeAiQuota, requireJson, requireUser } from '@/app/server/account-services';
import { type AiServiceForResult, aiServiceFor } from '@/app/server/ai-services';
import { readBoundedBody } from '@/app/server/request-body';
import type { ConsumeAiQuota } from '@/contexts/account/application/ai-quota';
import type { AiTask } from '@/contexts/ai/application/provider';
import { GenerationError, generate } from '@/contexts/ai/application/generate';
import { loadEnv } from '@/shared/env';
import { logger } from '@/shared/logger';

type ResolvedAiService = Extract<AiServiceForResult, { kind: 'service' }>;

interface AdmittedAiRequest<Body> {
  body: Body;
  resolved: ResolvedAiService;
}

interface AdmitAiRequestOptions<Body> {
  schema: ZodType<Body>;
  maxBytes: number;
  mode: Parameters<ConsumeAiQuota>[1];
}

function warnQuotaFailure(error: unknown): void {
  // Allow-list the diagnostic: ledger errors can contain SQL, user content or credentials.
  logger.warn({
    event: 'ai.quota.failed',
    errorName: error instanceof Error ? error.name : typeof error,
  });
}

export async function admitAiRequest<Body>(
  request: Request,
  { schema, maxBytes, mode }: AdmitAiRequestOptions<Body>,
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
  const resolved = await aiServiceFor(user.id);
  if (resolved.kind !== 'service') {
    return Response.json({ error: resolved.kind }, { status: 503 });
  }
  if (resolved.source === 'platform') {
    const limit = loadEnv(process.env).AI_DAILY_QUOTA;
    try {
      const result = await consumeAiQuota(user.id, mode, limit, new Date());
      if (result === 'exceeded') {
        return Response.json({ error: 'quota-exceeded' }, { status: 429 });
      }
    } catch (error) {
      warnQuotaFailure(error);
    }
  }
  return { body: body.data, resolved };
}

const STREAM_HEADERS = { 'content-type': 'text/event-stream', 'cache-control': 'no-store' };

const encoder = new TextEncoder();

function frame(event: 'op' | 'error' | 'done', data: object): Uint8Array {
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
      try {
        for await (const op of generate(provider, task, signal, {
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

export function streamTreeOps(
  resolved: ResolvedAiService,
  task: AiTask,
  signal: AbortSignal,
): Response {
  return new Response(eventStream(resolved, task, signal), { headers: STREAM_HEADERS });
}
