import { mapsForUser, requireUser } from '@/app/server/account-services';
import { logFailure } from '@/shared/failure-log';

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    return Response.json(await mapsForUser(user.id).list());
  } catch (error) {
    logFailure('map.list.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
