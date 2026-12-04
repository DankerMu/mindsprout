import { providerSettingsForUser, requireJson, requireUser } from '@/app/server/account-services';
import { logFailure } from '@/shared/failure-log';

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    const { available, get } = providerSettingsForUser(user.id);
    return Response.json({ available, settings: await get() });
  } catch (error) {
    logFailure('settings.provider.get.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const unsupported = requireJson(request);
    if (unsupported) return unsupported;
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    await providerSettingsForUser(user.id).clear();
    return new Response(null, { status: 204 });
  } catch (error) {
    logFailure('settings.provider.delete.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
