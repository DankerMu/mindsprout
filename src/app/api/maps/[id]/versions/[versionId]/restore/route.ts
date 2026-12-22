import { requireJson, requireUser, versionsForUser } from '@/app/server/account-services';
import { mapFailureResponse, mapResponse } from '@/app/server/map-response';

// Checks the session, then the content type; the store's one transaction then checks the map, its
// stored schema version and last the version id (design D8). The body is never read.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> },
): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    const refused = requireJson(request);
    if (refused) return refused;
    const { id, versionId } = await params;
    return mapResponse(await versionsForUser(user.id).restore(id, versionId));
  } catch (error) {
    return mapFailureResponse('map.versions.restore.failed', error);
  }
}
