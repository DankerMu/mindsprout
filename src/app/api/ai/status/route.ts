import { requireUser } from '@/app/server/account-services';
import { aiServiceFor } from '@/app/server/ai-services';
import { logFailure } from '@/shared/failure-log';

export async function GET(request: Request): Promise<Response> {
  let response: Response;
  try {
    const user = await requireUser(request);
    if (user instanceof Response) {
      response = user;
    } else {
      // Unreadable settings are configured. The first AI request reports the failure.
      const { kind } = await aiServiceFor(user.id);
      response = Response.json({ available: kind !== 'ai-unavailable' });
    }
  } catch (error) {
    logFailure('ai.status.failed', error);
    response = Response.json({ error: 'internal' }, { status: 500 });
  }
  response.headers.set('cache-control', 'no-store');
  return response;
}
