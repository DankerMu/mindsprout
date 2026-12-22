import { requireUser, versionsForUser } from '@/app/server/account-services';
import { ownsMap } from '@/app/server/map-ownership';
import { logFailure } from '@/shared/failure-log';

// Checks in order: session, map ownership, then the store (design D8). Each version is projected
// to its three listed fields, so nothing else the store holds, such as its roots, can leave.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    const { id } = await params;
    if (!(await ownsMap(user.id, id))) {
      return Response.json({ error: 'not-found' }, { status: 404 });
    }
    const versions = await versionsForUser(user.id).list(id);
    return Response.json({
      versions: versions.map(({ id, createdAt, nodeCount }) => ({ id, createdAt, nodeCount })),
    });
  } catch (error) {
    logFailure('map.versions.get.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
