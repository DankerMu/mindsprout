import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { register } from '@/contexts/account/application/auth';
import { AccountError } from '@/contexts/account/domain/account';
import { accountPorts } from '../../../../../tests/support/account-ports';

const { registerAccount, errorLog, actual } = vi.hoisted(() => ({
  registerAccount: vi.fn(),
  errorLog: vi.fn(),
  actual: {} as Pick<typeof AccountServices, 'registerAccount'>,
}));
vi.mock('@/app/server/account-services', async (importOriginal) => {
  const original = await importOriginal<typeof AccountServices>();
  actual.registerAccount = original.registerAccount;
  return { ...original, registerAccount };
});
vi.mock('@/shared/logger', () => ({ logger: { error: errorLog } }));

import { POST } from './route';

const credentials = { username: ' Alice ', password: ' body-secret ' };
const token = 'private-session-token';
function request(body: BodyInit = JSON.stringify(credentials), duplex?: 'half'): Request {
  return new Request('http://localhost/api/auth/register?password=query-secret', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: 'mindsprout_session=cookie-secret' },
    body,
    duplex,
  } as RequestInit);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-14T00:00:00.000Z'));
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('POST /api/auth/register', () => {
  it.each([
    { ...credentials, username: '' },
    { ...credentials, username: 'a'.repeat(65) },
    { ...credentials, password: '' },
    { ...credentials, password: 'x'.repeat(5) },
    { ...credentials, password: 'x'.repeat(257) },
  ])('rejects invalid bounds without an account or cookie, case %#', async (input) => {
    const ports = accountPorts();
    registerAccount.mockImplementation((body: typeof credentials) => register(body, ports));
    const response = await POST(request(JSON.stringify(input)));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toStrictEqual({ error: 'invalid-input' });
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(await ports.users.list()).toEqual([]);
    expect(ports.sessions.records.size).toBe(0);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each(['x'.repeat(6), '😀'.repeat(3), 'x'.repeat(256)])(
    'registers and signs in at the UTF-16 password bounds, case %#',
    async (password) => {
      const ports = accountPorts();
      registerAccount.mockImplementation((body: typeof credentials) => register(body, ports));
      const response = await POST(request(JSON.stringify({ ...credentials, password })));
      expect(response.status).toBe(201);
      const users = await ports.users.list();
      expect(users).toHaveLength(1);
      await expect(response.json()).resolves.toStrictEqual({
        username: credentials.username,
        isAdmin: users[0]?.isAdmin,
      });
      expect(response.headers.has('set-cookie')).toBe(true);
      expect(ports.sessions.records.size).toBe(1);
    },
  );

  it.each([undefined, 'application/x-www-form-urlencoded', 'text/plain'])(
    'refuses media type %s before reading credentials or creating an account',
    async (contentType) => {
      const input = request(
        contentType === 'application/x-www-form-urlencoded'
          ? 'username=Alice&password=body-secret'
          : JSON.stringify(credentials),
      );
      if (contentType === undefined) input.headers.delete('content-type');
      else input.headers.set('content-type', contentType);
      const json = vi.spyOn(input, 'json');
      const response = await POST(input);
      expect(response.status).toBe(415);
      await expect(response.json()).resolves.toEqual({ error: 'unsupported-media-type' });
      expect(json).not.toHaveBeenCalled();
      expect(input.bodyUsed).toBe(false);
      expect(registerAccount).not.toHaveBeenCalled();
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(errorLog).not.toHaveBeenCalled();
    },
  );

  it('rejects declared body overflow before reading or creating an account', async () => {
    registerAccount.mockResolvedValue({ user: { username: ' Alice ', isAdmin: false }, token });
    const json = JSON.stringify(credentials);
    const input = request(json + ' '.repeat(16385 - json.length));
    input.headers.set('content-length', '16385');
    const bodyRead = vi.spyOn(input, 'body', 'get');

    const response = await POST(input);

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: 'too-large' });
    expect(bodyRead).not.toHaveBeenCalled();
    expect(registerAccount).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('rejects streamed body overflow before account or session work', async () => {
    registerAccount.mockResolvedValue({ user: { username: ' Alice ', isAdmin: false }, token });
    const json = new TextEncoder().encode(JSON.stringify(credentials));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(json);
        controller.enqueue(new TextEncoder().encode(' '.repeat(16385 - json.byteLength)));
        controller.close();
      },
    });

    const response = await POST(request(stream, 'half'));

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: 'too-large' });
    expect(registerAccount).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('validates an exactly 16384-byte body without creating an account', async () => {
    const input = request('{}' + ' '.repeat(16382));
    input.headers.set('content-length', '16384');

    const response = await POST(input);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(registerAccount).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('rejects malformed UTF-8 without account or session work', async () => {
    const response = await POST(request(new Uint8Array([0xc3, 0x28])));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(registerAccount).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each(['APPLICATION/JSON', 'application/json; charset=utf-8'])(
    'registers JSON credentials with media type %s',
    async (contentType) => {
      registerAccount.mockResolvedValue({ user: { username: ' Alice ', isAdmin: false }, token });
      const input = request();
      input.headers.set('content-type', contentType);
      const response = await POST(input);
      expect(response.status).toBe(201);
      expect(registerAccount).toHaveBeenCalledExactlyOnceWith(credentials);
    },
  );

  it.each([
    ['development', false],
    ['development', true],
    ['production', false],
    ['production', true],
  ] as const)('creates a public session in %s with admin=%s', async (environment, isAdmin) => {
    vi.stubEnv('NODE_ENV', environment);
    registerAccount.mockResolvedValue({
      user: { id: 'private-id', username: ' Alice ', isAdmin, createdAt: 'private-date' },
      token,
    });
    const response = await POST(request(JSON.stringify({ ...credentials, extra: 'accepted' })));
    expect(registerAccount).toHaveBeenCalledExactlyOnceWith(credentials);
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ username: ' Alice ', isAdmin });
    expect(response.headers.getSetCookie()).toEqual([
      `mindsprout_session=${token}; Path=/; Expires=Mon, 14 Dec 2026 00:00:00 GMT; Max-Age=2592000;${environment === 'production' ? ' Secure;' : ''} HttpOnly; SameSite=lax`,
      `mindsprout_session_binding=IEFsaWNlIA; Path=/; Expires=Mon, 14 Dec 2026 00:00:00 GMT; Max-Age=2592000;${environment === 'production' ? ' Secure;' : ''} SameSite=lax`,
    ]);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each([
    '',
    '{',
    'null',
    '[]',
    '["Alice","pw-test"]',
    '"Alice"',
    '42',
    'true',
    '{}',
    '{"password":"pw-test"}',
    '{"username":"Alice"}',
    '{"username":null,"password":"pw-test"}',
    '{"username":"Alice","password":null}',
    '{"username":42,"password":"pw-test"}',
    '{"username":"Alice","password":42}',
    '{"username":false,"password":"pw-test"}',
    '{"username":"Alice","password":false}',
    '{"username":[],"password":"pw-test"}',
    '{"username":"Alice","password":[]}',
    '{"username":{},"password":"pw-test"}',
    '{"username":"Alice","password":{}}',
  ])('refuses invalid runtime credentials %s before account creation', async (body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(registerAccount).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid-input', 400],
    ['username-taken', 409],
  ] as const)('maps %s without a cookie or secret log', async (code, status) => {
    registerAccount.mockRejectedValue(new AccountError(code));
    const response = await POST(request());
    expect(registerAccount).toHaveBeenCalledExactlyOnceWith(credentials);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: code });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each([
    [new Error('Registration session issuance refused'), 'Error'],
    [
      Object.assign(new Error('body-secret cookie-secret private-session-token'), { credentials }),
      'Error',
    ],
    [new AccountError('invalid-credentials'), 'AccountError'],
    [new AccountError('forbidden'), 'AccountError'],
    [new AccountError('not-found'), 'AccountError'],
  ])(
    'keeps unexpected failures internal, including interrupted registration: %s',
    async (error, errorName) => {
      registerAccount.mockRejectedValue(error);
      const response = await POST(request());
      expect(registerAccount).toHaveBeenCalledExactlyOnceWith(credentials);
      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toEqual({ error: 'internal' });
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'account.register.failed',
        errorName,
      });
      expect(JSON.stringify(errorLog.mock.calls)).not.toMatch(/secret|token|Alice/);
    },
  );

  it('names the missing provider variable, without any value, when the environment is invalid', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('LOG_LEVEL', 'info');
    vi.stubEnv('DATABASE_URL', 'postgres://app:app@localhost:5432/app_test');
    vi.stubEnv('AI_PROVIDER', 'anthropic');
    vi.stubEnv('AI_MODEL', 'test-model');
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://sk-leaky-secret.example');
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);
    vi.stubEnv('OPENAI_API_KEY', undefined);
    vi.stubEnv('OPENAI_BASE_URL', undefined);
    registerAccount.mockImplementation(actual.registerAccount);
    const response = await POST(request());
    expect(registerAccount).toHaveBeenCalledExactlyOnceWith(credentials);
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'internal' });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).toHaveBeenCalledExactlyOnceWith({
      event: 'account.register.failed',
      errorName: 'EnvConfigError',
      envFields: ['ANTHROPIC_API_KEY'],
    });
    const logged = JSON.stringify(errorLog.mock.calls);
    for (const secret of [
      'sk-leaky-secret',
      'Alice',
      'body-secret',
      'cookie-secret',
      'query-secret',
    ]) {
      expect(logged).not.toContain(secret);
    }
  });
});
