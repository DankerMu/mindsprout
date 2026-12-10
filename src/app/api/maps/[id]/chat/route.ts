import {
  chatHistoryForUser,
  mapsForUser,
  requireJson,
  requireUser,
} from '@/app/server/account-services';
import { UnsupportedSchemaVersionError } from '@/contexts/account/acl/map';
import { logFailure } from '@/shared/failure-log';

// The history store never answers "no map", so ownership is checked on the map first (RLS).
async function ownsMap(userId: string, id: string): Promise<boolean> {
  try {
    return (await mapsForUser(userId).get(id)) !== undefined;
  } catch (error) {
    // A newer-schema map is still the user's map; only its content is unreadable here.
    if (error instanceof UnsupportedSchemaVersionError) return true;
    throw error;
  }
}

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
  return withOwnedHistory(
    request,
    params,
    'map.chat.get.failed',
    () => undefined,
    async (history, id) => Response.json({ entries: await history.list(id) }),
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
