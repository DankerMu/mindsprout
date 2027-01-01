import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SESSION_BINDING_HEADER, SESSION_COOKIE } from '@/shared/session-binding';
import { parseFrames } from '../../../../../tests/support/chat-route';
import { OPTIONS, POST } from './route';

const sql = vi.hoisted(() => vi.fn());
const log = vi.hoisted(() => vi.fn());
vi.mock('postgres', () => ({ default: () => sql }));
vi.mock('@/shared/logger', () => ({ logger: { info: log, warn: log, error: log } }));

const endpoint = 'http://localhost:3000/api/ai/material';
const control = {
  phase: 'plan',
  scope: 'map',
  targetId: 'root',
  title: 'private-title',
  roots: [{ id: 'root', text: '', children: [] }],
};
const auth = { cookie: SESSION_COOKIE + '=private-session', [SESSION_BINDING_HEADER]: 'QWxpY2U' };
const fetch = vi.fn();

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DATABASE_URL', 'postgres://localhost/test');
  vi.stubEnv('AI_PROVIDER', 'mock');
  vi.stubEnv('AI_CONTEXT_TOKENS', '500000');
  vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', undefined);
  vi.stubGlobal('fetch', fetch);
  sql.mockResolvedValue([
    { id: 'owner', username: 'Alice', is_admin: false, created_at: new Date() },
  ]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  expect(fetch).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain('private');
  vi.resetAllMocks();
});

function upload(source: string | File = 'private-text', plan?: unknown, url = endpoint) {
  const body = new FormData();
  body.set('control', JSON.stringify(plan ? { ...control, phase: 'run', plan } : control));
  if (typeof source === 'string') body.set('text', source);
  else body.set('file', source);
  return new Request(url, { method: 'POST', headers: auth, body });
}

async function answer(pending: Promise<Response> | Response, status: number) {
  const response = await pending;
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.has('access-control-allow-origin')).toBe(false);
  expect(response.headers.has('set-cookie')).toBe(false);
  const body = await response.text();
  expect(body).not.toContain('private');
  return { body, type: response.headers.get('content-type') };
}

async function refusal(request: Request, status: number, error: string) {
  const result = await answer(POST(request), status);
  expect(JSON.parse(result.body)).toStrictEqual({ error });
}

it('requires the exact binding before reading any bytes even for a signed-in user', async () => {
  const request = upload();
  request.headers.delete(SESSION_BINDING_HEADER);
  await refusal(request, 401, 'unauthenticated');
  expect(request.bodyUsed).toBe(false);
});

it.each([
  [{}, 204],
  [{ origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' }, 204],
  [{ origin: 'https://other.invalid' }, 403],
  [{ 'sec-fetch-site': 'cross-site' }, 403],
  [
    {
      origin: 'https://other.invalid',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'x-mindsprout-session-binding',
    },
    403,
  ],
  [{ origin: 'http://localhost:3000', 'access-control-request-method': 'POST' }, 403],
  [{ 'access-control-request-headers': 'x-mindsprout-session-binding' }, 403],
] as const)(
  'checks OPTIONS metadata %# without reading a body or authenticating',
  async (headers, status) => {
    const request = new Request(endpoint, { method: 'OPTIONS', body: 'private' });
    for (const [key, value] of Object.entries(headers)) request.headers.set(key, value);
    const reply = OPTIONS(request);
    const result = await answer(reply, status);
    expect(sql).not.toHaveBeenCalled();
    expect(request.bodyUsed).toBe(false);
    expect(reply.headers.has('access-control-allow-methods')).toBe(false);
    expect(reply.headers.has('access-control-allow-headers')).toBe(false);
    if (status === 204) {
      expect(reply.headers.get('allow')).toBe('OPTIONS, POST');
      expect(reply.body).toBeNull();
    } else {
      expect(JSON.parse(result.body)).toStrictEqual({ error: 'forbidden' });
    }
  },
);

it.each(['application/json', 'multipart/form-data', 'multipart/form-data; boundary=""'])(
  'rejects %s before resolving a session or touching the body',
  async (value) => {
    const request = upload();
    request.headers.set('content-type', value);
    await refusal(request, 415, 'unsupported-media-type');
    expect(sql).not.toHaveBeenCalled();
    expect(request.bodyUsed).toBe(false);
  },
);

it.each([
  { 'sec-fetch-site': 'cross-site' },
  { 'sec-fetch-site': 'same-site' },
  { origin: 'null' },
  {
    origin: 'https://elsewhere.invalid',
    'x-forwarded-host': 'elsewhere.invalid',
    'x-forwarded-proto': 'https',
  },
  { origin: 'https://localhost:3000' },
  { origin: 'https://localhost:3000', 'x-forwarded-proto': 'https' },
  { origin: 'http://localhost:3001' },
  { origin: 'http://localhost:3000/private' },
  { origin: 'https://192.0.2.1', host: 'maps.example', 'sec-fetch-site': 'same-origin' },
])('rejects nonlocal browser metadata %# before session or body', async (headers) => {
  const request = upload();
  for (const [k, v] of Object.entries(headers)) request.headers.set(k, v);
  await refusal(request, 403, 'forbidden');
  expect(request.bodyUsed).toBe(false);
  expect(sql).not.toHaveBeenCalled();
});

it.each([
  { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' },
  { origin: 'https://maps.example', host: 'maps.example', 'x-forwarded-proto': 'https' },
  { origin: 'https://maps.example', host: 'MAPS.example:443', 'x-forwarded-proto': 'https' },
  {
    origin: 'https://localhost:8443',
    host: 'localhost:8443',
    'sec-fetch-site': 'same-origin',
    'x-forwarded-proto': 'https',
  },
])('accepts the browser origin at the public authority %#', async (headers) => {
  // Next sets request.url to the incoming scheme and its internal authority.
  const request = upload(
    undefined,
    undefined,
    headers.origin.startsWith('https:') ? 'https://localhost:3000/api/ai/material' : endpoint,
  );
  for (const [k, v] of Object.entries(headers)) request.headers.set(k, v);
  const result = await answer(POST(request), 200);
  expect(JSON.parse(result.body)).toMatchObject({
    scope: 'map',
    targetId: 'root',
    strategy: 'whole',
    segments: 1,
    maxCalls: 16,
    destination: { kind: 'mock', origin: null, model: 'mock' },
  });
  expect(sql).toHaveBeenCalledTimes(1);
});

it.each(['wrong binding', 'empty binding', 'missing cookie', 'expired session'])(
  'stops before reading the body on %s',
  async (problem) => {
    const request = upload();
    if (problem === 'expired session') sql.mockResolvedValueOnce([]);
    if (problem === 'missing cookie') request.headers.delete('cookie');
    if (problem === 'wrong binding') request.headers.set(SESSION_BINDING_HEADER, 'Qm9i');
    if (problem === 'empty binding') request.headers.set(SESSION_BINDING_HEADER, '');
    await refusal(request, 401, 'unauthenticated');
    expect(request.bodyUsed).toBe(false);
  },
);

it('returns a fixed no-store error if the session store fails', async () => {
  sql.mockRejectedValueOnce(Error('private-failure'));
  const request = upload();
  await refusal(request, 500, 'internal');
  expect(request.bodyUsed).toBe(false);
  expect(log).toHaveBeenCalledExactlyOnceWith({ event: 'ai.material.failed', errorName: 'Error' });
});

it('uses the authenticated session on each confirmed upload', async () => {
  const file = new File(['private-content'], 'private.md');
  const { body } = await answer(POST(upload(file)), 200);
  const plan: unknown = JSON.parse(body);
  const other = upload(file, plan);
  other.headers.set('cookie', SESSION_COOKIE + '=private-relogin');
  await refusal(other, 409, 'material-plan-stale');
  await refusal(
    upload(new File(['private-changed'], 'private.md'), plan),
    409,
    'material-plan-stale',
  );
  const result = await answer(POST(upload(file, plan)), 200);
  expect(result.type).toBe('text/event-stream');
  expect(parseFrames(result.body).map((f) => f.event)).toEqual([
    ...Array<string>(7).fill('op'),
    'done',
  ]);
});

it('returns the only terminal error from a confirmed mock refusal', async () => {
  const text = 'mock:refused';
  const { body } = await answer(POST(upload(text)), 200);
  const run = await answer(POST(upload(text, JSON.parse(body))), 200);
  expect(parseFrames(run.body)).toEqual([
    {
      event: 'error',
      data: JSON.stringify({
        code: 'refused',
        message: 'The AI provider refused the topic',
        source: 'platform',
      }),
    },
  ]);
});

it('rejects expired confirmation at five minutes before generation', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const { body } = await answer(POST(upload()), 200);
    vi.setSystemTime(Date.now() + 300000);
    await refusal(upload(undefined, JSON.parse(body)), 409, 'material-plan-stale');
    expect(log).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('distinguishes a malformed paste from unsupported file encoding and projected control overflow', async () => {
  await refusal(upload('private\0'), 400, 'invalid-material');
  await refusal(
    upload(new File([new Uint8Array([255])], 'private.txt')),
    422,
    'unsupported-material',
  );
  const body = new FormData();
  body.set('text', 'private');
  body.set('control', JSON.stringify({ ...control, title: 'x'.repeat(1048300) }));
  const reply = await answer(
    POST(new Request(endpoint, { method: 'POST', body, headers: auth })),
    413,
  );
  expect(JSON.parse(reply.body)).toEqual({ error: 'material-too-large', limit: 'control' });
});
