import { providerSettingsForUser, requireJson, requireUser } from '@/app/server/account-services';
import { readBoundedBody } from '@/app/server/request-body';
import { AccountError } from '@/contexts/account/domain/account';
import type { ProviderSettingsView } from '@/contexts/account/domain/provider-settings';
import { logFailure } from '@/shared/failure-log';

const PROVIDER_SETTINGS_BODY_BYTES = 8192;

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

export async function PUT(request: Request): Promise<Response> {
  try {
    const unsupported = requireJson(request);
    if (unsupported) return unsupported;
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    const text = await readBoundedBody(request, PROVIDER_SETTINGS_BODY_BYTES);
    if (text instanceof Response) return text;
    let input: unknown;
    try {
      input = JSON.parse(text);
    } catch {
      return Response.json({ error: 'invalid-input' }, { status: 400 });
    }
    const { available, save } = providerSettingsForUser(user.id);
    let settings: ProviderSettingsView | 'unavailable';
    try {
      settings = await save(input);
    } catch (error) {
      if (error instanceof AccountError && error.code === 'invalid-input') {
        return Response.json({ error: error.code }, { status: 400 });
      }
      throw error;
    }
    if (settings === 'unavailable') {
      return Response.json({ error: 'settings-unavailable' }, { status: 503 });
    }
    return Response.json({ available, settings });
  } catch (error) {
    logFailure('settings.provider.put.failed', error);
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
