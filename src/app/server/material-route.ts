import { projectMaterialRun } from '@/contexts/ai/application/material-control';
import { executeMaterial } from '@/contexts/ai/application/material-execution';
import type { MaterialReader } from '@/contexts/ai/application/material-input';
import { planMaterial } from '@/contexts/ai/application/material-planner';
import { MaterialError } from '@/contexts/ai/domain/errors';
import { readMaterial } from '@/contexts/ai/infrastructure/material-reader';
import { readMaterialRequest } from '@/contexts/ai/infrastructure/material-request';
import { streamAiEvents } from './ai-route';
import { aiServiceFor } from './ai-services';

interface Session {
  user: { id: string };
  token: string;
}

export function materialJson(body: object, status: number) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

function stale() {
  return materialJson({ error: 'material-plan-stale' }, 409);
}

async function prepare(request: Request, session: Session, read: MaterialReader) {
  const observed = await readMaterialRequest(request);
  const { control, source } = observed;
  const resolved = await aiServiceFor(session.user.id, { sessionToken: session.token });
  request.signal.throwIfAborted();
  if (resolved.kind !== 'service') return materialJson({ error: resolved.kind }, 503);
  const material = await read(source, request.signal);
  request.signal.throwIfAborted();
  const input = source.kind === 'paste' ? source : { kind: 'file' as const, input: material.input };
  let budget;
  try {
    budget = planMaterial(control, input, resolved.service.contextTokens);
  } catch (error) {
    // A valid plan once fit. A changed model or input can now make it impossible to recompute.
    if (control.phase === 'run' && MaterialError.codeOf(error) === 'material-too-large')
      return stale();
    throw error;
  }
  if (control.phase === 'run') {
    if (!resolved.consent.confirm(control, material, budget)) return stale();
    const job = { target: control, source: input, plan: budget };
    return streamAiEvents(
      resolved,
      {
        mode: 'material',
        events: (signal, options) =>
          executeMaterial(resolved.service.provider, job, signal, options),
      },
      request.signal,
    );
  }
  const plan = resolved.consent.issue(control, material, budget);
  projectMaterialRun(observed, plan);
  return materialJson(plan, 200);
}

function refusalCode(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : MaterialError.codeOf(error);
}

// Do not serialize raw exceptions, filenames, diagnostics or untrusted status fields.
function refusal(error: unknown) {
  const code = refusalCode(error);
  switch (code) {
    case 'invalid-material':
      return materialJson({ error: code }, 400);
    case 'unsupported-media-type':
      return materialJson({ error: code }, 415);
    case 'unsupported-material':
    case 'conversion-failed':
      return materialJson({ error: code }, 422);
    case 'conversion-busy':
      return materialJson({ error: code }, 503);
    case 'material-too-large': {
      const control = error instanceof Error && 'limit' in error && error.limit === 'control';
      return materialJson(control ? { error: code, limit: 'control' } : { error: code }, 413);
    }
    default:
      return materialJson({ error: 'internal' }, 500);
  }
}

// The public route authenticates the session and checks origin before reading the body.
export async function materialResponse(
  request: Request,
  session: Session,
  read: MaterialReader = readMaterial,
) {
  try {
    return await prepare(request, session, read);
  } catch (error) {
    if (request.signal.aborted) return materialJson({ error: 'invalid-material' }, 400);
    return refusal(error);
  }
}
