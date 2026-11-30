import { requireUser } from '@/app/server/account-services';
import { logFailure } from '@/shared/failure-log';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    return Response.json({ username: user.username, isAdmin: user.isAdmin });
  } catch (error) {
    logFailure('account.session.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
