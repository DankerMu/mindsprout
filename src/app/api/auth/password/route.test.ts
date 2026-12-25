import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requirePasswordChange } from '@/app/server/account-services';
import { register, signIn } from '@/contexts/account/application/auth';
import { AccountError } from '@/contexts/account/domain/account';
import { SESSION_BINDING_HEADER, SESSION_COOKIE, sessionBinding } from '@/shared/session-binding';
import { accountPorts } from '../../../../../tests/support/account-ports';
import { POST } from './route';

// Exercise the route, session binding, account-services composition and use case together.
const ports = accountPorts();
const { errorLog } = vi.hoisted(() => ({ errorLog: vi.fn() }));
vi.mock('@/shared/logger', () => ({ logger: { error: errorLog } }));
vi.mock('postgres', () => ({ default: () => ({}) }));
vi.mock('@/contexts/account/infrastructure/postgres', () => ({
  PostgresUserRepository: vi.fn(function () {
    return ports.users;
  }),
  PostgresSessionRepository: vi.fn(function () {
    return ports.sessions;
  }),
}));
vi.mock('@/contexts/account/infrastructure/crypto', () => ({
  ScryptPasswordHasher: vi.fn(function () {
    return ports.hasher;
  }),
  CryptoTokenSource: vi.fn(function () {
    return ports.tokens;
  }),
}));

const currentPassword = randomUUID();
const change = { currentPassword, newPassword: randomUUID() };
const credentials = { username: 'Alice', password: currentPassword };
let requester: string;
let peer: string;

beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', 'postgres://localhost/accounts');
  vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', undefined);
  vi.setSystemTime(ports.clock.now());
  ports.users.records.clear();
  ports.sessions.records.clear();
  requester = (await register(credentials, ports)).token;
  peer = (await signIn(credentials, ports)).token;
  errorLog.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function request(body: BodyInit = JSON.stringify(change)): Request {
  return new Request('http://localhost/api/auth/password', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: SESSION_COOKIE + '=' + requester },
    body,
    duplex: 'half',
  } as RequestInit);
}

it('binds the change to the session resolved before the body is consumed', async () => {
  const input = request();
  const apply = await requirePasswordChange(input);
  if (apply instanceof Response) throw new Error('Expected an authenticated session');
  input.headers.set('cookie', SESSION_COOKIE + '=' + peer);
  await apply(change);
  expect(ports.sessions.records.has(requester)).toBe(true);
  expect(ports.sessions.records.has(peer)).toBe(false);
});

async function rejected(input: Request, status: number, error: string) {
  const state = () => [ports.users.records, ports.sessions.records];
  const before = structuredClone(state());
  const verify = vi.spyOn(ports.hasher, 'verify');
  const hash = vi.spyOn(ports.hasher, 'hash');
  const response = await POST(input);
  expect(response.status).toBe(status);
  expect(response.headers.has('set-cookie')).toBe(false);
  expect(await response.json()).toStrictEqual({ error });
  expect(isDeepStrictEqual(state(), before)).toBe(true);
  expect(verify).toHaveBeenCalledTimes(status === 403 ? 1 : 0);
  expect(hash).not.toHaveBeenCalled();
  if (status !== 500) expect(errorLog).not.toHaveBeenCalled();
}

it.each(['absent', 'unknown', 'stale', 'empty', 'media', 'size'])(
  'rejects %s before reading a declared oversized body',
  async (kind) => {
    const input = request();
    if (kind === 'absent') input.headers.delete('cookie');
    if (kind === 'unknown') input.headers.set('cookie', SESSION_COOKIE + '=' + randomUUID());
    if (kind === 'stale') input.headers.set(SESSION_BINDING_HEADER, sessionBinding('alice'));
    if (kind === 'empty') input.headers.set(SESSION_BINDING_HEADER, '');
    if (kind !== 'size') input.headers.set('content-type', 'text/plain');
    input.headers.set('content-length', '16385');
    const read = vi.spyOn(input, 'body', 'get');
    if (kind === 'media') await rejected(input, 415, 'unsupported-media-type');
    else if (kind === 'size') await rejected(input, 413, 'too-large');
    else await rejected(input, 401, 'unauthenticated');
    expect(read).not.toHaveBeenCalled();
  },
);

it.each([undefined, 'bad', '1'])(
  'stops at streamed byte overflow with length %s',
  async (length) => {
    const json = JSON.stringify(change);
    const chunks = [new TextEncoder().encode(json.padEnd(16382)), new TextEncoder().encode('字')];
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          const chunk = chunks.shift();
          if (chunk) controller.enqueue(chunk);
          else controller.error(new Error('read past overflow'));
        },
      },
      { highWaterMark: 0 },
    );
    const input = request(stream);
    if (length) input.headers.set('content-length', length);
    await rejected(input, 413, 'too-large');
  },
);

it.each([
  '{',
  'null',
  '[]',
  '{}'.padEnd(16384),
  new Uint8Array([0xc3, 0x28]),
  JSON.stringify({ currentPassword }),
  JSON.stringify({ newPassword: change.newPassword }),
  JSON.stringify({ ...change, currentPassword: null }),
  JSON.stringify({ ...change, newPassword: 1 }),
  ...[5, 257].map((n) => JSON.stringify({ currentPassword: '', newPassword: 'x'.repeat(n) })),
])('rejects bad input %# before checking the current password', async (body) => {
  await rejected(request(body), 400, 'invalid-input');
});

it.each([0, 2, 257])('verifies even a %i-unit wrong current password', async (n) => {
  await rejected(
    request(JSON.stringify({ ...change, currentPassword: 'x'.repeat(n) })),
    403,
    'invalid-credentials',
  );
});

it.each(['x'.repeat(6), 'x'.repeat(256), '😀😀😀', currentPassword])(
  'changes the password on the bound request and keeps only its session %#',
  async (newPassword) => {
    const json = JSON.stringify({ currentPassword, newPassword });
    const input = request(json.padEnd(16384 - new TextEncoder().encode(json).length + json.length));
    if (newPassword !== currentPassword)
      input.headers.set(SESSION_BINDING_HEADER, sessionBinding('Alice'));
    input.headers.set('content-length', '16384');
    const response = await POST(input);
    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(ports.sessions.records.has(requester)).toBe(true);
    expect(ports.sessions.records.has(peer)).toBe(false);
    expect((await signIn({ username: 'Alice', password: newPassword }, ports)).user.username).toBe(
      'Alice',
    );
    expect(errorLog).not.toHaveBeenCalled();
  },
);

it.each([new Error(currentPassword), new AccountError('not-found')])(
  'reports unexpected account failures without exposing any input %#',
  async (failure) => {
    vi.spyOn(ports.users, 'findByUsername').mockRejectedValueOnce(failure);
    await rejected(request(), 500, 'internal');
    expect(errorLog).toHaveBeenCalledExactlyOnceWith({
      event: 'account.password.failed',
      errorName: failure.name,
    });
  },
);
