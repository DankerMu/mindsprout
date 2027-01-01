import { requireSession } from '@/app/server/account-services';
import { materialJson, materialResponse } from '@/app/server/material-route';
import { materialBoundary } from '@/contexts/ai/infrastructure/material-request';
import { logFailure } from '@/shared/failure-log';

function sameOrigin(request: Request) {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin') return false;
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  const url = new URL(request.url);
  // Next supplies the incoming scheme with its own internal authority.
  // Caddy preserves the public Host. Do not accept a forwarded host override.
  const host = request.headers.get('host') ?? url.host;
  const standardPort = url.protocol === 'https:' ? /:443$/u : /:80$/u;
  return origin === url.protocol + '//' + host.toLowerCase().replace(standardPort, '');
}

export function OPTIONS(request: Request) {
  if (
    !sameOrigin(request) ||
    request.headers.has('access-control-request-method') ||
    request.headers.has('access-control-request-headers')
  )
    return materialJson({ error: 'forbidden' }, 403);
  return new Response(null, {
    status: 204,
    headers: { allow: 'OPTIONS, POST', 'cache-control': 'no-store' },
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    materialBoundary(request.headers);
  } catch {
    return materialJson({ error: 'unsupported-media-type' }, 415);
  }
  if (!sameOrigin(request)) return materialJson({ error: 'forbidden' }, 403);
  try {
    const session = await requireSession(request, 'required');
    if (session instanceof Response) {
      session.headers.set('cache-control', 'no-store');
      return session;
    }
    return await materialResponse(request, session);
  } catch (error) {
    logFailure('ai.material.failed', error);
    return materialJson({ error: 'internal' }, 500);
  }
}
