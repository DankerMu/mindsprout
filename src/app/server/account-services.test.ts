import { NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/contexts/account/domain/account';
import type {
  ProviderSettings,
  ProviderSettingsRepository,
  SecretCipher,
} from '@/contexts/account/domain/provider-settings';

const mocks = vi.hoisted(() => ({
  sql: {},
  postgres: vi.fn(),
  users: vi.fn(),
  sessions: vi.fn(),
  maps: vi.fn(),
  forUser: vi.fn(),
  providerStore: vi.fn(),
  providerForUser: vi.fn(),
  quotaStore: vi.fn(),
  consumeQuota: vi.fn(),
  secretCipher: vi.fn(),
  hasher: vi.fn(),
  tokens: vi.fn(),
  resolve: vi.fn(),
  register: vi.fn(),
  findByUsername: vi.fn(),
  hash: vi.fn(),
  verify: vi.fn(),
  sessionToken: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
  replacePassword: vi.fn(),
  temporaryPassword: vi.fn(),
}));
vi.mock('postgres', () => ({ default: mocks.postgres }));
vi.mock('@/contexts/account/infrastructure/postgres', () => ({
  PostgresUserRepository: mocks.users,
  PostgresSessionRepository: mocks.sessions,
}));
vi.mock('@/contexts/account/infrastructure/map-store', () => ({
  PostgresMapStore: mocks.maps,
}));
vi.mock('@/contexts/account/infrastructure/provider-settings-store', () => ({
  PostgresProviderSettingsStore: mocks.providerStore,
}));
vi.mock('@/contexts/account/infrastructure/ai-quota-store', () => ({
  PostgresAiQuotaStore: mocks.quotaStore,
}));
vi.mock('@/contexts/account/infrastructure/secret-cipher', () => ({
  AesGcmSecretCipher: mocks.secretCipher,
}));
vi.mock('@/contexts/account/infrastructure/crypto', () => ({
  ScryptPasswordHasher: mocks.hasher,
  CryptoTokenSource: mocks.tokens,
}));

const user: User = {
  id: 'user-1',
  username: 'Alice',
  isAdmin: false,
  createdAt: '2026-11-01T00:00:00.000Z',
};
const now = new Date('2026-11-14T00:00:00.000Z');
const token = 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';

function request(cookie?: string): Request {
  return new Request('http://localhost/api/auth/session', {
    headers: cookie === undefined ? {} : { cookie },
  });
}

// Dynamic imports isolate the lazy module singleton after vi.resetModules().
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv('DATABASE_URL', 'postgres://app:local@localhost/accounts');
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', undefined);
  vi.useFakeTimers();
  vi.setSystemTime(now);
  mocks.postgres.mockReturnValue(mocks.sql);
  mocks.users.mockImplementation(function () {
    return {
      register: mocks.register,
      findByUsername: mocks.findByUsername,
      list: mocks.list,
      replacePasswordAndEndSessions: mocks.replacePassword,
    };
  });
  mocks.sessions.mockImplementation(function () {
    return {
      resolve: mocks.resolve,
      createIfPasswordHashMatches: mocks.create,
      delete: mocks.delete,
    };
  });
  mocks.maps.mockImplementation(function () {
    return { forUser: mocks.forUser };
  });
  mocks.providerStore.mockImplementation(function () {
    return { forUser: mocks.providerForUser };
  });
  mocks.quotaStore.mockImplementation(function () {
    return { consumeAiQuota: mocks.consumeQuota };
  });
  mocks.hasher.mockImplementation(function () {
    return { hash: mocks.hash, verify: mocks.verify };
  });
  mocks.tokens.mockImplementation(function () {
    return { sessionToken: mocks.sessionToken, temporaryPassword: mocks.temporaryPassword };
  });
  mocks.register.mockResolvedValue(user);
  mocks.findByUsername.mockResolvedValue({ user, passwordHash: 'stored-hash' });
  mocks.hash.mockResolvedValue('stored-hash');
  mocks.verify.mockResolvedValue(true);
  mocks.sessionToken.mockReturnValue(token);
  mocks.create.mockResolvedValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it('forwards each quota request’s mode, limit and timestamp through one lazy store', async () => {
  const { consumeAiQuota } = await import('./account-services');
  const at = new Date('2026-12-06T16:00:00Z');
  mocks.consumeQuota.mockResolvedValueOnce('counted').mockResolvedValueOnce('exceeded');
  expect(mocks.quotaStore).not.toHaveBeenCalled();
  await expect(consumeAiQuota('alice', 'grow', 3, at)).resolves.toBe('counted');
  await expect(consumeAiQuota('bob', 'generate', 9, now)).resolves.toBe('exceeded');
  expect(mocks.consumeQuota).toHaveBeenNthCalledWith(1, 'alice', 'grow', 3, at);
  expect(mocks.consumeQuota).toHaveBeenNthCalledWith(2, 'bob', 'generate', 9, now);
  expect(mocks.consumeQuota.mock.calls[0]?.[3]).toBe(at);
  expect(mocks.consumeQuota.mock.calls[1]?.[3]).toBe(now);
  expect(mocks.quotaStore).toHaveBeenCalledExactlyOnceWith(mocks.sql);
  expect(mocks.postgres).toHaveBeenCalledOnce();
});

describe('request session composition', () => {
  it.each([undefined, 'QWxpY2U', 'Qm9i', ''])(
    'requires a present binding %j to match the authenticated account',
    async (binding) => {
      const { requireUser } = await import('./account-services');
      mocks.resolve.mockResolvedValue(user);
      const input = request(`mindsprout_session=${token}`);
      if (binding !== undefined) input.headers.set('x-mindsprout-session-binding', binding);
      const result = await requireUser(input);
      if (binding === undefined || binding === 'QWxpY2U') {
        expect(result).toBe(user);
      } else {
        expect(result).toBeInstanceOf(Response);
        if (!(result instanceof Response)) throw new Error('Expected binding refusal');
        expect(result.status).toBe(401);
        expect(await result.json()).toEqual({ error: 'unauthenticated' });
        expect(mocks.forUser).not.toHaveBeenCalled();
      }
    },
  );

  it('lazily shares one five-connection pool and complete account ports', async () => {
    const { resolveRequestUser, requireUser } = await import('./account-services');
    expect(mocks.postgres).not.toHaveBeenCalled();
    mocks.resolve.mockResolvedValue(user);
    await expect(resolveRequestUser(request(`mindsprout_session=${token}`))).resolves.toBe(user);
    await expect(requireUser(request(`mindsprout_session=${token}`))).resolves.toBe(user);
    expect(mocks.postgres).toHaveBeenCalledExactlyOnceWith(
      'postgres://app:local@localhost/accounts',
      { max: 5 },
    );
    expect(mocks.users).toHaveBeenCalledExactlyOnceWith(mocks.sql);
    expect(mocks.sessions).toHaveBeenCalledExactlyOnceWith(mocks.sql);
    expect(mocks.hasher).toHaveBeenCalledOnce();
    expect(mocks.tokens).toHaveBeenCalledOnce();
    expect(mocks.resolve).toHaveBeenCalledTimes(2);
    expect(mocks.resolve).toHaveBeenCalledWith(token, now);
  });

  it('shares the lazy account pool with per-user map repositories', async () => {
    const { mapsForUser, requireUser } = await import('./account-services');
    expect(mocks.postgres).not.toHaveBeenCalled();
    const aliceMaps = { list: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn() };
    const bobMaps = { list: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn() };
    mocks.forUser.mockReturnValueOnce(aliceMaps).mockReturnValueOnce(bobMaps);
    expect(mapsForUser('alice-id')).toBe(aliceMaps);
    mocks.resolve.mockResolvedValue(user);
    await expect(requireUser(request(`mindsprout_session=${token}`))).resolves.toBe(user);
    expect(mapsForUser('bob-id')).toBe(bobMaps);
    expect(mocks.forUser).toHaveBeenNthCalledWith(1, 'alice-id');
    expect(mocks.forUser).toHaveBeenNthCalledWith(2, 'bob-id');
    expect(mocks.forUser).toHaveBeenCalledTimes(2);
    expect(mocks.postgres).toHaveBeenCalledExactlyOnceWith(
      'postgres://app:local@localhost/accounts',
      { max: 5 },
    );
    expect(mocks.maps).toHaveBeenCalledExactlyOnceWith(mocks.sql);
    expect(mocks.users).toHaveBeenCalledExactlyOnceWith(mocks.sql);
    expect(mocks.sessions).toHaveBeenCalledExactlyOnceWith(mocks.sql);
  });

  it('fails on first composed use without a database URL, before creating a pool', async () => {
    vi.stubEnv('DATABASE_URL', undefined);
    const { requireUser } = await import('./account-services');
    await expect(requireUser(request(`mindsprout_session=${token}`))).rejects.toThrow(
      'DATABASE_URL',
    );
    expect(mocks.postgres).not.toHaveBeenCalled();
    vi.stubEnv('DATABASE_URL', 'postgres://app:local@localhost/accounts');
    mocks.resolve.mockResolvedValue(user);
    await expect(requireUser(request(`mindsprout_session=${token}`))).resolves.toBe(user);
    expect(mocks.postgres).toHaveBeenCalledOnce();
  });

  it.each([
    undefined,
    '',
    'other=value',
    'mindsprout_session=',
    'mindsprout_session; =wrong; xmindsprout_session=wrong; mindsprout_session_extra=wrong',
    'MindSprout_session=wrong; other=mindsprout_session=wrong',
  ])('refuses absent or malformed session cookie %j without database access', async (cookie) => {
    vi.stubEnv('DATABASE_URL', undefined);
    const { requireUser } = await import('./account-services');
    const response = await requireUser(request(cookie));
    expect(response).toBeInstanceOf(Response);
    if (!(response instanceof Response)) throw new Error('Expected unauthenticated response');
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'unauthenticated' });
    expect(mocks.postgres).not.toHaveBeenCalled();
    expect(mocks.resolve).not.toHaveBeenCalled();
  });

  it.each([
    [`other=wrong;\t mindsprout_session \t=${token}; other=last`, token],
    ['mindsprout_session=first; mindsprout_session=second', 'first'],
    ['mindsprout_session=; malformed; mindsprout_session=second', 'second'],
    ['mindsprout_session=%E0%A4%A; other=last', '%E0%A4%A'],
    ['mindsprout_session= leading trailing ; other=last', ' leading trailing '],
    ['mindsprout_session=opaque=value; other=last', 'opaque=value'],
  ])('preserves the first nonempty exact-name cookie in %s', async (cookie, expected) => {
    const { resolveRequestUser } = await import('./account-services');
    mocks.resolve.mockResolvedValue(user);
    await expect(resolveRequestUser(request(cookie))).resolves.toBe(user);
    expect(mocks.resolve).toHaveBeenCalledExactlyOnceWith(expected, now);
  });

  it.each(['forged', 'expired', 'unknown'])(
    'refuses a repository-denied %s session',
    async (value) => {
      const { requireUser } = await import('./account-services');
      mocks.resolve.mockResolvedValue(undefined);
      const response = await requireUser(request(`mindsprout_session=${value}`));
      expect(response).toBeInstanceOf(Response);
      if (!(response instanceof Response)) throw new Error('Expected unauthenticated response');
      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toEqual({ error: 'unauthenticated' });
      expect(mocks.resolve).toHaveBeenCalledExactlyOnceWith(value, now);
    },
  );

  it('propagates unexpected repository failures instead of denying authentication', async () => {
    const { requireUser } = await import('./account-services');
    const failure = new Error('database unavailable');
    mocks.resolve.mockRejectedValue(failure);
    await expect(requireUser(request(`mindsprout_session=${token}`))).rejects.toBe(failure);
  });
});

describe('admin composition', () => {
  it('lists and resets through the real use cases on the shared lazy account ports', async () => {
    const { listAccounts, resetAccountPassword, requireUser, mapsForUser } =
      await import('./account-services');
    const admin = { ...user, isAdmin: true };
    expect(mocks.postgres).not.toHaveBeenCalled();
    mocks.list.mockResolvedValue([admin, user]);
    mocks.temporaryPassword.mockReturnValue('temporary_secret');
    mocks.replacePassword.mockResolvedValue(true);
    await expect(listAccounts(admin)).resolves.toEqual([admin, user]);
    await expect(resetAccountPassword(admin, user.id)).resolves.toBe('temporary_secret');
    expect(mocks.list).toHaveBeenCalledExactlyOnceWith();
    expect(mocks.temporaryPassword).toHaveBeenCalledExactlyOnceWith();
    expect(mocks.hash).toHaveBeenCalledExactlyOnceWith('temporary_secret');
    expect(mocks.replacePassword).toHaveBeenCalledExactlyOnceWith('user-1', 'stored-hash');
    mocks.resolve.mockResolvedValue(admin);
    await expect(requireUser(request(`mindsprout_session=${token}`))).resolves.toBe(admin);
    mapsForUser(admin.id);
    expect(mocks.postgres).toHaveBeenCalledExactlyOnceWith(
      'postgres://app:local@localhost/accounts',
      { max: 5 },
    );
    expect(mocks.users).toHaveBeenCalledExactlyOnceWith(mocks.sql);
    expect(mocks.sessions).toHaveBeenCalledExactlyOnceWith(mocks.sql);
    expect(mocks.maps).toHaveBeenCalledExactlyOnceWith(mocks.sql);
    expect(mocks.hasher).toHaveBeenCalledOnce();
    expect(mocks.tokens).toHaveBeenCalledOnce();
  });

  it('retains use-case authorization before privileged port operations', async () => {
    const { listAccounts, resetAccountPassword } = await import('./account-services');
    await expect(listAccounts(user)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(resetAccountPassword(user, user.id)).rejects.toMatchObject({ code: 'forbidden' });
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.temporaryPassword).not.toHaveBeenCalled();
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.replacePassword).not.toHaveBeenCalled();
  });

  it('preserves the unknown-account outcome from atomic replacement', async () => {
    const { resetAccountPassword } = await import('./account-services');
    mocks.temporaryPassword.mockReturnValue('temporary_secret');
    mocks.replacePassword.mockResolvedValue(false);
    await expect(resetAccountPassword({ ...user, isAdmin: true }, 'unknown')).rejects.toMatchObject(
      {
        code: 'not-found',
      },
    );
    expect(mocks.replacePassword).toHaveBeenCalledExactlyOnceWith('unknown', 'stored-hash');
  });
});

describe('session response cookies', () => {
  it.each(['development', 'production'] as const)(
    'sets and clears the scoped cookie in %s',
    async (environment) => {
      vi.stubEnv('NODE_ENV', environment);
      vi.stubEnv('DATABASE_URL', undefined);
      const { setSessionCookie, clearSessionCookie } = await import('./account-services');
      const response = NextResponse.json({});
      const set = vi.spyOn(response.cookies, 'set');
      setSessionCookie(response, token, 'Alice');
      const secure = environment === 'production';
      expect(set).toHaveBeenNthCalledWith(1, 'mindsprout_session', token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 2592000,
        secure,
      });
      expect(response.headers.getSetCookie()).toEqual([
        `mindsprout_session=${token}; Path=/; Expires=Mon, 14 Dec 2026 00:00:00 GMT; Max-Age=2592000;${secure ? ' Secure;' : ''} HttpOnly; SameSite=lax`,
        `mindsprout_session_binding=QWxpY2U; Path=/; Expires=Mon, 14 Dec 2026 00:00:00 GMT; Max-Age=2592000;${secure ? ' Secure;' : ''} SameSite=lax`,
      ]);
      clearSessionCookie(response);
      expect(set).toHaveBeenNthCalledWith(3, 'mindsprout_session', '', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
        secure,
      });
      expect(response.headers.getSetCookie()).toEqual([
        `mindsprout_session=; Path=/; Max-Age=0;${secure ? ' Secure;' : ''} HttpOnly; SameSite=lax`,
        `mindsprout_session_binding=; Path=/; Max-Age=0;${secure ? ' Secure;' : ''} SameSite=lax`,
      ]);
      expect(mocks.postgres).not.toHaveBeenCalled();
    },
  );
});

describe('credential composition', () => {
  const credentials = { username: ' Alice ', password: ' exact password ' };

  it('reads the JSON body, preserving strings and leaving length policy to the core', async () => {
    const { readCredentials } = await import('./account-services');
    const input = { username: '', password: 'p'.repeat(257), extra: true };
    const request = new Request('http://localhost/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    await expect(readCredentials(request)).resolves.toEqual({
      username: '',
      password: 'p'.repeat(257),
    });
    expect(request.bodyUsed).toBe(true);
    expect(mocks.postgres).not.toHaveBeenCalled();
  });

  it.each(['{', 'null', '[]', 'true', '{}', '{"username":"a","password":null}'])(
    'rejects invalid JSON credentials %s without opening the database',
    async (body) => {
      const { readCredentials } = await import('./account-services');
      const request = new Request('http://localhost/api/auth/register', { method: 'POST', body });
      await expect(readCredentials(request)).rejects.toMatchObject({
        name: 'AccountError',
        code: 'invalid-input',
      });
      expect(mocks.postgres).not.toHaveBeenCalled();
      expect(mocks.hash).not.toHaveBeenCalled();
      expect(mocks.register).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );

  it('registers and signs in through the real use cases sharing the session ports', async () => {
    const { registerAccount, signInAccount, resolveRequestUser } =
      await import('./account-services');
    expect(mocks.postgres).not.toHaveBeenCalled();
    await expect(registerAccount(credentials)).resolves.toEqual({ user, token });
    expect(mocks.hash).toHaveBeenCalledExactlyOnceWith(' exact password ');
    expect(mocks.register).toHaveBeenCalledExactlyOnceWith(' Alice ', 'stored-hash');
    await expect(signInAccount(credentials)).resolves.toEqual({ user, token });
    expect(mocks.findByUsername).toHaveBeenCalledExactlyOnceWith(' Alice ');
    expect(mocks.verify).toHaveBeenCalledExactlyOnceWith(' exact password ', 'stored-hash');
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create).toHaveBeenNthCalledWith(
      1,
      token,
      { userId: 'user-1', expiresAt: '2026-12-14T00:00:00.000Z' },
      'stored-hash',
    );
    expect(mocks.create).toHaveBeenNthCalledWith(
      2,
      token,
      { userId: 'user-1', expiresAt: '2026-12-14T00:00:00.000Z' },
      'stored-hash',
    );
    mocks.resolve.mockResolvedValue(user);
    await expect(resolveRequestUser(request(`mindsprout_session=${token}`))).resolves.toBe(user);
    expect(mocks.postgres).toHaveBeenCalledExactlyOnceWith(
      'postgres://app:local@localhost/accounts',
      { max: 5 },
    );
    expect(mocks.users).toHaveBeenCalledOnce();
    expect(mocks.sessions).toHaveBeenCalledOnce();
    expect(mocks.hasher).toHaveBeenCalledOnce();
    expect(mocks.tokens).toHaveBeenCalledOnce();
  });

  it.each(['registerAccount', 'signInAccount'] as const)(
    '%s retains core invalid-input checks before account or session operations',
    async (operation) => {
      const services = await import('./account-services');
      await expect(services[operation]({ username: '', password: 'pw' })).rejects.toMatchObject({
        name: 'AccountError',
        code: 'invalid-input',
      });
      expect(mocks.hash).not.toHaveBeenCalled();
      expect(mocks.register).not.toHaveBeenCalled();
      expect(mocks.findByUsername).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );

  it('preserves interrupted registration as an internal failure without retrying', async () => {
    const { registerAccount } = await import('./account-services');
    mocks.create.mockResolvedValue(false);
    await expect(registerAccount(credentials)).rejects.toMatchObject({
      name: 'Error',
      message: 'Registration session issuance refused',
    });
    expect(mocks.register).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
      token,
      { userId: 'user-1', expiresAt: '2026-12-14T00:00:00.000Z' },
      'stored-hash',
    );
  });

  it('preserves stale sign-in refusal after a credential reset', async () => {
    const { signInAccount } = await import('./account-services');
    mocks.create.mockResolvedValue(false);
    await expect(signInAccount(credentials)).rejects.toMatchObject({
      name: 'AccountError',
      code: 'invalid-credentials',
    });
    expect(mocks.verify).toHaveBeenCalledExactlyOnceWith(' exact password ', 'stored-hash');
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
      token,
      { userId: 'user-1', expiresAt: '2026-12-14T00:00:00.000Z' },
      'stored-hash',
    );
    expect(mocks.register).not.toHaveBeenCalled();
  });
});

describe('JSON media guard', () => {
  it.each([
    'application/json',
    'APPLICATION/JSON',
    ' \tApplication/Json\t ',
    'application/json; charset=utf-8',
    'application/json \t; charset="utf-8"; profile="a;b"',
    'application/json; profile="escaped\\"quote"',
  ])('accepts the JSON media type %j without consuming the body', async (contentType) => {
    const { requireJson } = await import('./account-services');
    const input = new Request('http://localhost', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: '{}',
    });
    expect(requireJson(input)).toBeUndefined();
    expect(input.bodyUsed).toBe(false);
    expect(mocks.postgres).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    '',
    'application/x-www-form-urlencoded',
    'multipart/form-data; boundary=example',
    'text/plain',
    'application/problem+json',
    'application/*+json',
    'application/jsonp',
    'application /json',
    'application/json, text/plain',
    'application/json; charset',
    'application/json; charset=',
    'application/json; charset="unterminated',
    'application/json; charset=utf-8 garbage',
    'application/json;',
    'application/json; =utf-8',
    'application/json\u00a0',
  ])('refuses unsupported or malformed media type %j without side effects', async (contentType) => {
    vi.stubEnv('DATABASE_URL', undefined);
    const { requireJson } = await import('./account-services');
    const input = new Request('http://localhost', { method: 'POST', body: '{}' });
    if (contentType === undefined) input.headers.delete('content-type');
    else input.headers.set('content-type', contentType);
    const response = requireJson(input);
    expect(response?.status).toBe(415);
    await expect(response?.json()).resolves.toEqual({ error: 'unsupported-media-type' });
    expect(response?.headers.get('set-cookie')).toBeNull();
    expect(input.bodyUsed).toBe(false);
    expect(mocks.postgres).not.toHaveBeenCalled();
    expect(mocks.delete).not.toHaveBeenCalled();
  });
});

describe('request sign-out composition', () => {
  it.each([undefined, '', 'other=value', 'mindsprout_session=', 'MindSprout_session=wrong'])(
    'succeeds without database configuration for absent or empty token %j',
    async (cookie) => {
      vi.stubEnv('DATABASE_URL', undefined);
      const { signOutRequest } = await import('./account-services');
      await expect(signOutRequest(request(cookie))).resolves.toBeUndefined();
      expect(mocks.postgres).not.toHaveBeenCalled();
      expect(mocks.delete).not.toHaveBeenCalled();
      expect(mocks.resolve).not.toHaveBeenCalled();
    },
  );

  it.each([
    [`mindsprout_session=${token}`, token],
    ['mindsprout_session=unknown', 'unknown'],
    ['xmindsprout_session=wrong; mindsprout_session=forged', 'forged'],
    ['mindsprout_session=first; mindsprout_session=second', 'first'],
    ['mindsprout_session=; malformed; mindsprout_session=%E0%A4%A', '%E0%A4%A'],
    ['mindsprout_session= leading trailing ; other=last', ' leading trailing '],
    ['mindsprout_session=opaque=value; other=last', 'opaque=value'],
  ])(
    'deletes only the exact opaque token in %s without authorization',
    async (cookie, expected) => {
      const { signOutRequest } = await import('./account-services');
      await expect(signOutRequest(request(cookie))).resolves.toBeUndefined();
      expect(mocks.delete).toHaveBeenCalledExactlyOnceWith(expected);
      expect(mocks.resolve).not.toHaveBeenCalled();
      expect(mocks.postgres).toHaveBeenCalledExactlyOnceWith(
        'postgres://app:local@localhost/accounts',
        { max: 5 },
      );
    },
  );

  it('propagates session deletion failures unchanged', async () => {
    const { signOutRequest } = await import('./account-services');
    const failure = new Error('database unavailable');
    mocks.delete.mockRejectedValue(failure);
    await expect(signOutRequest(request(`mindsprout_session=${token}`))).rejects.toBe(failure);
    expect(mocks.delete).toHaveBeenCalledExactlyOnceWith(token);
  });

  it('propagates missing configuration for a present token without opening a pool', async () => {
    vi.stubEnv('DATABASE_URL', undefined);
    const { signOutRequest } = await import('./account-services');
    await expect(signOutRequest(request(`mindsprout_session=${token}`))).rejects.toThrow(
      'DATABASE_URL',
    );
    expect(mocks.postgres).not.toHaveBeenCalled();
    expect(mocks.delete).not.toHaveBeenCalled();
  });
});

class InMemoryProviderSettings implements ProviderSettingsRepository {
  saveCalls = 0;
  clearCalls = 0;

  constructor(public record: ProviderSettings | undefined) {}

  get(): Promise<ProviderSettings | undefined> {
    return Promise.resolve(this.record && { ...this.record });
  }

  save(mutation: Parameters<ProviderSettingsRepository['save']>[0]): Promise<ProviderSettings> {
    this.saveCalls += 1;
    this.record = mutation(this.record);
    return Promise.resolve({ ...this.record });
  }

  clear(): Promise<void> {
    this.clearCalls += 1;
    this.record = undefined;
    return Promise.resolve();
  }
}

describe('provider settings composition', () => {
  const openAIInput = {
    protocol: 'openai-compatible',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5',
  } as const;
  const anthropicInput = {
    protocol: 'anthropic',
    baseUrl: 'https://api.example.test',
    model: 'claude-fixture',
  } as const;
  const providerRecord = (
    input: Omit<ProviderSettings, 'encryptedKey'>,
    encryptedKey: string | null = 'stored-ciphertext',
  ): ProviderSettings => ({ ...input, encryptedKey });
  const openAIRecord = (model: string, encryptedKey: string): ProviderSettings =>
    providerRecord({ ...openAIInput, model }, encryptedKey);

  async function compose(record: ProviderSettings | undefined) {
    const repository = new InMemoryProviderSettings(record);
    mocks.providerForUser.mockReturnValue(repository);
    const { providerSettingsForUser } = await import('./account-services');
    return { repository, services: providerSettingsForUser('provider-user') };
  }

  it.each([undefined, ''])(
    'keeps reads, clears and test resolution working for secret %j',
    async (secret) => {
      vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', secret);
      const stored = providerRecord(openAIInput);
      const { repository, services } = await compose({ ...stored });
      expect(services.available).toBe(false);
      await expect(services.get()).resolves.toEqual({ ...openAIInput, hasKey: true });
      const supplied = { ...openAIInput, apiKey: 'plaintext-fixture-key' };
      await expect(services.save(supplied)).resolves.toBe('unavailable');
      await expect(services.resolveTestConfig(openAIInput)).resolves.toBe('unavailable');
      await expect(services.resolveTestConfig(supplied)).resolves.toEqual(supplied);
      expect(repository).toMatchObject({ record: stored, saveCalls: 0, clearCalls: 0 });
      expect(mocks.secretCipher).not.toHaveBeenCalled();
      await services.clear();
      expect(repository).toMatchObject({ record: undefined, clearCalls: 1 });
      await expect(services.get()).resolves.toBeNull();
    },
  );

  it.each([
    ['no row', undefined, 'none'],
    ['keyed row', providerRecord(openAIInput), 'unavailable'],
    ['keyless row', providerRecord(openAIInput, null), 'unavailable'],
  ] satisfies [string, ProviderSettings | undefined, 'none' | 'unavailable'][])(
    'resolves credentials without a cipher for a %s',
    async (_kind, stored, expected) => {
      const { services } = await compose(stored);
      await expect(services.resolveProviderCredentials()).resolves.toBe(expected);
    },
  );

  it.each([
    ['malformed input', { ...openAIInput, extra: true }, undefined],
    ['no-row keyless Anthropic', { ...anthropicInput, apiKey: '' }, undefined],
    [
      'changed-endpoint keyless Anthropic',
      { ...anthropicInput, baseUrl: 'https://changed.example.test', apiKey: '' },
      providerRecord(anthropicInput),
    ],
  ] satisfies [string, unknown, ProviderSettings | undefined][])(
    'rejects %s without mutation before reporting unavailability',
    async (_kind, input, stored) => {
      const { repository, services } = await compose(stored);
      await expect(services.save(input)).rejects.toMatchObject({
        name: 'AccountError',
        code: 'invalid-input',
      });
      expect(repository).toMatchObject({ record: stored, saveCalls: 0, clearCalls: 0 });
    },
  );

  it('accepts same-endpoint stored-key Anthropic as valid but unavailable without a cipher', async () => {
    const stored = providerRecord(anthropicInput);
    const { repository, services } = await compose(stored);
    await expect(services.save({ ...anthropicInput, apiKey: '' })).resolves.toBe('unavailable');
    expect(repository).toMatchObject({ record: stored, saveCalls: 0, clearCalls: 0 });
  });

  it('shares resources but reads each user’s current settings and decrypts on every call', async () => {
    const secret = Buffer.from(Array.from({ length: 32 }, (_, index) => index));
    vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', secret.toString('base64'));
    const encrypt = vi.fn<SecretCipher['encrypt']>().mockReturnValue('alice-ciphertext');
    const decrypt = vi.fn<SecretCipher['decrypt']>();
    mocks.secretCipher.mockImplementation(function () {
      return { encrypt, decrypt };
    });
    const aliceRepo = new InMemoryProviderSettings(undefined);
    const bobRepo = new InMemoryProviderSettings(openAIRecord('bob-before', 'bob-ciphertext'));
    const repositories: Record<string, InMemoryProviderSettings> = {
      alice: aliceRepo,
      bob: bobRepo,
    };
    mocks.providerForUser.mockImplementation((id: string) => repositories[id]);
    const { providerSettingsForUser } = await import('./account-services');
    const alice = providerSettingsForUser('alice');
    const bob = providerSettingsForUser('bob');

    expect(alice.available).toBe(true);
    await expect(alice.get()).resolves.toBeNull();
    await expect(bob.get()).resolves.toMatchObject({ model: 'bob-before' });
    const saved = await alice.save({ ...openAIInput, apiKey: 'replacement-fixture-key' });
    if (saved === 'unavailable') throw new Error('Expected configured settings to save');
    expect(saved.hasKey).toBe(true);
    expect(aliceRepo.record).toEqual(providerRecord(openAIInput, 'alice-ciphertext'));
    bobRepo.record = openAIRecord('bob-after', 'bob-ciphertext');
    await expect(alice.get()).resolves.toEqual({ ...openAIInput, hasKey: true });
    await expect(bob.get()).resolves.toMatchObject({ model: 'bob-after' });

    for (const apiKey of ['first-plaintext', 'second-plaintext']) {
      decrypt.mockReturnValue(apiKey);
      await expect(alice.resolveProviderCredentials()).resolves.toEqual({ ...openAIInput, apiKey });
    }
    decrypt.mockReturnValue('probe-key');
    await expect(bob.resolveTestConfig(openAIInput)).resolves.toEqual({
      ...openAIInput,
      apiKey: 'probe-key',
    });
    await bob.clear();
    await expect(bob.get()).resolves.toBeNull();
    await expect(alice.get()).resolves.toEqual({ ...openAIInput, hasKey: true });
    expect(mocks.postgres).toHaveBeenCalledOnce();
    expect(mocks.providerStore).toHaveBeenCalledExactlyOnceWith(mocks.sql);
    expect(mocks.secretCipher).toHaveBeenCalledExactlyOnceWith(secret);
    expect(mocks.providerForUser.mock.calls).toEqual([['alice'], ['bob']]);
    expect(encrypt).toHaveBeenCalledExactlyOnceWith('replacement-fixture-key', 'alice');
    expect(decrypt.mock.calls).toEqual([
      ['alice-ciphertext', 'alice'],
      ['alice-ciphertext', 'alice'],
      ['bob-ciphertext', 'bob'],
    ]);
  });
});
