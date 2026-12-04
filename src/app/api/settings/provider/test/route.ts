import { providerSettingsForUser, requireJson, requireUser } from '@/app/server/account-services';
import { connectionCheckFor, type ProviderConfig } from '@/app/server/ai-services';
import { readBoundedBody } from '@/app/server/request-body';
import { AccountError } from '@/contexts/account/domain/account';
import {
  parseProviderSettingsInput,
  type ProviderSettingsInput,
} from '@/contexts/account/domain/provider-settings';
import type { ConnectionResult } from '@/contexts/ai/application/provider';
import { loadEnv } from '@/shared/env';
import { logFailure } from '@/shared/failure-log';
import { logger } from '@/shared/logger';

const PROVIDER_SETTINGS_BODY_BYTES = 8192;

async function checkConnection(
  settings: ProviderSettingsInput,
  signal: AbortSignal,
): Promise<ConnectionResult> {
  const config: ProviderConfig = {
    protocol: settings.protocol,
    baseURL: settings.baseUrl,
    model: settings.model,
    ...(settings.apiKey === undefined ? {} : { apiKey: settings.apiKey }),
  };
  const outcome = await connectionCheckFor(config)(signal);
  const result: ConnectionResult =
    outcome.result === 'http-error'
      ? { result: outcome.result, status: outcome.status }
      : { result: outcome.result };
  logger.info({
    event: 'settings.provider.test',
    protocol: settings.protocol,
    result: result.result,
    ...(result.result === 'http-error' ? { status: result.status } : {}),
  });
  return result;
}

async function readInput(request: Request): Promise<ProviderSettingsInput | Response> {
  const text = await readBoundedBody(request, PROVIDER_SETTINGS_BODY_BYTES);
  if (text instanceof Response) return text;
  try {
    return parseProviderSettingsInput(JSON.parse(text));
  } catch {
    return Response.json({ error: 'invalid-input' }, { status: 400 });
  }
}

async function resolveInput(
  userId: string,
  input: ProviderSettingsInput,
): Promise<ProviderSettingsInput | Response> {
  const settings = providerSettingsForUser(userId);
  let resolved: ProviderSettingsInput | 'unavailable';
  try {
    resolved = await settings.resolveTestConfig(input);
  } catch (error) {
    if (error instanceof AccountError && error.code === 'invalid-input') {
      return Response.json({ error: error.code }, { status: 400 });
    }
    throw error;
  }
  if (!settings.available) {
    return Response.json({ error: 'settings-unavailable' }, { status: 503 });
  }
  if (resolved === 'unavailable') {
    return Response.json({ error: 'provider-settings-unavailable' }, { status: 503 });
  }
  return resolved;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const unsupported = requireJson(request);
    if (unsupported) return unsupported;
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    const input = await readInput(request);
    if (input instanceof Response) return input;

    if (loadEnv(process.env).AI_PROVIDER === 'mock') {
      return Response.json(await checkConnection(input, request.signal));
    }

    const resolved = await resolveInput(user.id, input);
    if (resolved instanceof Response) return resolved;
    return Response.json(await checkConnection(resolved, request.signal));
  } catch (error) {
    logFailure('settings.provider.test.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
