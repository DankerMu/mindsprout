import { chatHistoryForUser, requireJson, requireUser } from '@/app/server/account-services';
import { ownsMap } from '@/app/server/map-ownership';
import { logFailure } from '@/shared/failure-log';

interface RouteContext {
  params: Promise<{ id: string }>;
}
type History = ReturnType<typeof chatHistoryForUser>;

// Both methods share one check order: session, the method's own guard, map ownership, then the store.
async function withOwnedHistory(
  request: Request,
  params: RouteContext['params'],
  failureEvent: string,
  guard: (request: Request) => Response | undefined,
  respond: (history: History, id: string) => Promise<Response>,
): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    const refused = guard(request);
    if (refused) return refused;
    const { id } = await params;
    if (!(await ownsMap(user.id, id))) {
      return Response.json({ error: 'not-found' }, { status: 404 });
    }
    return await respond(chatHistoryForUser(user.id), id);
  } catch (error) {
    logFailure(failureEvent, error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}

export function GET(request: Request, { params }: RouteContext): Promise<Response> {
  const page: { before?: string } = {};
  return withOwnedHistory(
    request,
    params,
    'map.chat.get.failed',
    () => {
      const bounds = new URL(request.url).searchParams.getAll('before');
      const [before] = bounds;
      if (before === undefined) return undefined;
      if (bounds.length > 1 || !/^\d+$/.test(before)) {
        return Response.json({ error: 'invalid-cursor' }, { status: 400 });
      }
      page.before = before;
      return undefined;
    },
    async (history, id) => Response.json(await history.list(id, page)),
  );
}

export function DELETE(request: Request, { params }: RouteContext): Promise<Response> {
  return withOwnedHistory(
    request,
    params,
    'map.chat.delete.failed',
    requireJson,
    async (history, id) => {
      await history.clear(id);
      return new Response(null, { status: 204 });
    },
  );
}
