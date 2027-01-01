import type { NextResponse } from 'next/server';
import postgres from 'postgres';
import type { MapRepository, MapVersions } from '@/contexts/account/acl/map';
import { listUsers, resetPassword } from '@/contexts/account/application/admin';
import {
  changePassword,
  register,
  resolveSession,
  signIn,
  signOut,
} from '@/contexts/account/application/auth';
import {
  clearProviderSettings,
  getProviderSettings,
  resolveProviderCredentials,
  resolveTestConfig,
  saveProviderSettings,
} from '@/contexts/account/application/provider-settings';
import { AccountError, type User } from '@/contexts/account/domain/account';
import type { ProviderSettingsView } from '@/contexts/account/domain/provider-settings';
import { PostgresChatHistoryStore } from '@/contexts/account/infrastructure/chat-history-store';
import { CryptoTokenSource, ScryptPasswordHasher } from '@/contexts/account/infrastructure/crypto';
import { PostgresMapStore } from '@/contexts/account/infrastructure/map-store';
import {
  PostgresSessionRepository,
  PostgresUserRepository,
} from '@/contexts/account/infrastructure/postgres';
import { PostgresProviderSettingsStore } from '@/contexts/account/infrastructure/provider-settings-store';
import { AesGcmSecretCipher } from '@/contexts/account/infrastructure/secret-cipher';
import { decodeCanonical } from '@/shared/canonical-base64';
import { loadEnv } from '@/shared/env';

import {
  SESSION_COOKIE,
  SESSION_BINDING_COOKIE,
  SESSION_BINDING_HEADER,
  readCookie,
  sessionBinding,
} from '@/shared/session-binding';
import { MAX_JSON_BODY_BYTES, readBoundedBody } from './request-body';
// Match HTTP tokens and quoted parameter values, not JSON suffixes or a second media type.
const JSON_MEDIA_TYPE =
  /^[\t ]*application\/json[\t ]*(?:;[\t ]*[!#$%&'*+.^_`|~0-9a-z-]+=(?:[!#$%&'*+.^_`|~0-9a-z-]+|"(?:[\t !#-[\]-~\x80-\xff]|\\[\t !-~\x80-\xff])*")[\t ]*)*$/i;
type AuthPorts = Parameters<typeof register>[1];
interface AccountResources {
  ports: AuthPorts;
  maps: PostgresMapStore;
  chatHistory: PostgresChatHistoryStore;
  providerSettings: PostgresProviderSettingsStore;
  cipher: AesGcmSecretCipher | undefined;
}
let resources: AccountResources | undefined;

function accountResources(): AccountResources {
  if (resources) return resources;
  const { DATABASE_URL, ADMIN_USERNAME, PROVIDER_KEY_ENCRYPTION_SECRET } = loadEnv(process.env);
  if (!DATABASE_URL) throw new Error('DATABASE_URL is required for account services');
  const secret = decodeCanonical(PROVIDER_KEY_ENCRYPTION_SECRET, 32);
  const sql = postgres(DATABASE_URL, { max: 5 });
  resources = {
    ports: {
      users: new PostgresUserRepository(sql, ADMIN_USERNAME),
      sessions: new PostgresSessionRepository(sql),
      hasher: new ScryptPasswordHasher(),
      tokens: new CryptoTokenSource(),
      clock: { now: () => new Date() },
    },
    maps: new PostgresMapStore(sql),
    chatHistory: new PostgresChatHistoryStore(sql),
    providerSettings: new PostgresProviderSettingsStore(sql),
    cipher: secret === undefined ? undefined : new AesGcmSecretCipher(secret),
  };
  return resources;
}

export function mapsForUser(userId: string): MapRepository {
  return accountResources().maps.forUser(userId);
}

export function versionsForUser(userId: string): MapVersions {
  return accountResources().maps.versionsForUser(userId);
}

export function chatHistoryForUser(userId: string) {
  return accountResources().chatHistory.forUser(userId);
}

export function providerSettingsForUser(userId: string) {
  const { providerSettings, cipher } = accountResources();
  const settings = providerSettings.forUser(userId);
  const resolvePorts = cipher === undefined ? { settings } : { settings, cipher };
  return {
    available: cipher !== undefined,
    get: () => getProviderSettings(settings),
    save: async (input: unknown): Promise<ProviderSettingsView | 'unavailable'> => {
      if (cipher !== undefined) return saveProviderSettings(userId, input, { settings, cipher });
      await resolveTestConfig(userId, input, { settings });
      return 'unavailable';
    },
    clear: () => clearProviderSettings(settings),
    resolveProviderCredentials: () => resolveProviderCredentials(userId, resolvePorts),
    resolveTestConfig: (input: unknown) => resolveTestConfig(userId, input, resolvePorts),
  };
}

export function requireJson(request: Request): Response | undefined {
  const contentType = request.headers.get('content-type') ?? '';
  if (JSON_MEDIA_TYPE.test(contentType)) return undefined;
  return Response.json({ error: 'unsupported-media-type' }, { status: 415 });
}

export async function readAuthBody(request: Request): Promise<unknown> {
  try {
    const text = await readBoundedBody(request, MAX_JSON_BODY_BYTES);
    if (text instanceof Response) return text;
    return JSON.parse(text) as unknown;
  } catch {
    throw new AccountError('invalid-input');
  }
}

export async function readCredentials(
  request: Request,
): Promise<Parameters<typeof register>[0] | Response> {
  const body = await readAuthBody(request);
  if (body instanceof Response) return body;
  if (
    typeof body !== 'object' ||
    body === null ||
    Array.isArray(body) ||
    !('username' in body) ||
    typeof body.username !== 'string' ||
    !('password' in body) ||
    typeof body.password !== 'string'
  ) {
    throw new AccountError('invalid-input');
  }
  return { username: body.username, password: body.password };
}

export function registerAccount(input: Parameters<typeof register>[0]) {
  return register(input, accountResources().ports);
}

export function signInAccount(input: Parameters<typeof signIn>[0]) {
  return signIn(input, accountResources().ports);
}

export function listAccounts(actor: User): Promise<User[]> {
  return listUsers(actor, accountResources().ports);
}

export function resetAccountPassword(actor: User, userId: string): Promise<string> {
  return resetPassword(actor, userId, accountResources().ports);
}

function requestToken(request: Request): string | undefined {
  return readCookie(request.headers.get('cookie') ?? '', SESSION_COOKIE);
}

async function resolveRequestSession(request: Request) {
  const token = requestToken(request);
  if (token === undefined) return undefined;
  const user = await resolveSession(token, accountResources().ports);
  return user && { user, token };
}

export async function resolveRequestUser(request: Request): Promise<User | undefined> {
  return (await resolveRequestSession(request))?.user;
}

export async function signOutRequest(request: Request): Promise<void> {
  const token = requestToken(request);
  if (token === undefined) return;
  await signOut(token, accountResources().ports);
}

export async function requireSession(
  request: Request,
  bindingPolicy: 'optional' | 'required' = 'optional',
) {
  const session = await resolveRequestSession(request);
  const binding = request.headers.get(SESSION_BINDING_HEADER);
  if (
    session &&
    (binding === null
      ? bindingPolicy === 'optional'
      : binding === sessionBinding(session.user.username))
  )
    return session;
  return Response.json({ error: 'unauthenticated' }, { status: 401 });
}

export async function requireUser(request: Request): Promise<User | Response> {
  const session = await requireSession(request);
  return session instanceof Response ? session : session.user;
}

// Bind the change to the very session we authenticated, without exposing its token to the route.
export async function requirePasswordChange(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  return (input: Parameters<typeof changePassword>[2]) =>
    changePassword(session.user, session.token, input, accountResources().ports);
}

function writeSessionCookies(
  response: NextResponse,
  token: string,
  binding: string,
  maxAge: number,
): void {
  const scope = {
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
    secure: loadEnv(process.env).NODE_ENV === 'production',
  };
  response.cookies.set(SESSION_COOKIE, token, { ...scope, httpOnly: true });
  response.cookies.set(SESSION_BINDING_COOKIE, binding, scope);
}

export function setSessionCookie(response: NextResponse, token: string, username: string): void {
  writeSessionCookies(response, token, sessionBinding(username), 2592000);
}

export function clearSessionCookie(response: NextResponse): void {
  writeSessionCookies(response, '', '', 0);
}
