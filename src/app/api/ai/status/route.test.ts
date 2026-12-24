import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_BINDING_HEADER, SESSION_COOKIE, sessionBinding } from '@/shared/session-binding';

// Keep session validation, provider resolution and credential decoding real. Only
// the database, logging and provider ports are replaced at the system boundaries.
const ports = vi.hoisted(() => ({
  session: vi.fn(),
  transaction: vi.fn(),
  provider: vi.fn(),
  stream: vi.fn(),
  probe: vi.fn(),
  fetch: vi.fn(),
  error: vi.fn(),
}));
vi.mock('postgres', () => ({
  default: () =>
    Object.assign(ports.session, {
      begin: (run: (query: typeof ports.transaction) => Promise<unknown>) => run(ports.transaction),
    }),
}));
vi.mock('@/shared/logger', () => ({ logger: { error: ports.error } }));
vi.mock('@/contexts/ai/infrastructure/providers/anthropic', () => ({
  createAnthropicProvider: ports.provider,
  createAnthropicConnectionCheck: ports.probe,
}));
vi.mock('@/contexts/ai/infrastructure/providers/openai-compatible', () => ({
  createOpenAICompatibleProvider: ports.provider,
  createOpenAICompatibleConnectionCheck: ports.probe,
}));
vi.mock('@/contexts/ai/infrastructure/providers/mock', () => ({
  createMockProvider: ports.provider,
  createMockConnectionCheck: ports.probe,
}));

const USER = { id: 'user-id', username: 'Alice', is_admin: false, created_at: new Date(0) };
const STORED = {
  protocol: 'openai-compatible',
  base_url: 'https://user.example.invalid/v1',
  model: 'user-model',
  context_tokens: null,
  encrypted_key: null,
};

beforeEach(() => {
  // Each environment has its own cached account resources and platform service.
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv('DATABASE_URL', 'postgres://localhost/unused');
  for (const key of [
    'AI_PROVIDER',
    'AI_MODEL',
    'AI_CONTEXT_TOKENS',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_BASE_URL',
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
  ])
    vi.stubEnv(key, '');
  vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', Buffer.alloc(32, 1).toString('base64'));
  vi.stubGlobal('fetch', ports.fetch);
  ports.provider.mockReturnValue({ streamEvents: ports.stream });
  ports.session.mockResolvedValue([USER]);
  ports.transaction.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(ports.stream).not.toHaveBeenCalled();
  expect(ports.probe).not.toHaveBeenCalled();
  expect(ports.fetch).not.toHaveBeenCalled();
});

async function status(headers: Record<string, string>, code: number, body: object) {
  const { GET } = await import('./route');
  const response = await GET(new Request('http://localhost/api/ai/status', { headers }));
  expect(response.status).toBe(code);
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(response.headers.get('cache-control')).toBe('no-store');
  await expect(response.json()).resolves.toStrictEqual(body);
  if (code !== 500) expect(ports.error).not.toHaveBeenCalled();
}

const signedIn = { cookie: SESSION_COOKIE + '=session-fixture' };

describe('GET /api/ai/status', () => {
  it.each([
    ['missing session', {}],
    ['unknown session', signedIn],
    ['stale binding', { ...signedIn, [SESSION_BINDING_HEADER]: sessionBinding('alice') }],
    ['empty binding', { ...signedIn, [SESSION_BINDING_HEADER]: '' }],
  ] as const)('rejects %s before resolving a provider', async (reason, headers) => {
    if (reason === 'unknown session') ports.session.mockResolvedValue([]);
    await status(headers, 401, { error: 'unauthenticated' });
    expect(ports.transaction).not.toHaveBeenCalled();
    expect(ports.provider).not.toHaveBeenCalled();
  });

  it('reports false with neither user nor platform configuration', async () => {
    await status(signedIn, 200, { available: false });
    expect(ports.transaction).toHaveBeenLastCalledWith(expect.anything(), USER.id);
    expect(ports.provider).not.toHaveBeenCalled();
  });

  it('reports the platform provider for an exact session binding', async () => {
    vi.stubEnv('AI_PROVIDER', 'anthropic');
    vi.stubEnv('AI_MODEL', 'platform-model');
    vi.stubEnv('ANTHROPIC_API_KEY', 'platform-fixture');
    await status({ ...signedIn, [SESSION_BINDING_HEADER]: sessionBinding('Alice') }, 200, {
      available: true,
    });
    expect(ports.provider).toHaveBeenCalledOnce();
  });

  it('reports the mock without reading user settings', async () => {
    vi.stubEnv('AI_PROVIDER', 'mock');
    await status(signedIn, 200, { available: true });
    expect(ports.transaction).not.toHaveBeenCalled();
    expect(ports.provider).toHaveBeenCalledOnce();
  });

  it('reports the signed-in user configuration alone without probing its endpoint', async () => {
    ports.transaction.mockResolvedValueOnce([]).mockResolvedValueOnce([STORED]);
    await status(signedIn, 200, { available: true });
    expect(ports.transaction).toHaveBeenLastCalledWith(expect.anything(), USER.id);
    expect(ports.provider).toHaveBeenCalledWith(
      expect.objectContaining({ baseURL: STORED.base_url }),
    );
    // A second request sees settings cleared since the first response.
    await status(signedIn, 200, { available: false });
  });

  it.each(['unreadable key', 'removed secret'])('reports true for %s', async (reason) => {
    if (reason === 'removed secret') vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', '');
    // Even a keyless saved setting requires the configured cipher.
    const stored =
      reason === 'removed secret' ? STORED : { ...STORED, encrypted_key: 'invalid-ciphertext' };
    ports.transaction.mockResolvedValueOnce([]).mockResolvedValueOnce([stored]);
    await status(signedIn, 200, { available: true });
    expect(ports.provider).not.toHaveBeenCalled();
  });

  it.each(['session', 'settings'])('keeps %s failures private', async (stage) => {
    const failure = new Error('private diagnostic');
    if (stage === 'session') ports.session.mockRejectedValue(failure);
    else ports.transaction.mockRejectedValue(failure);
    await status(signedIn, 500, { error: 'internal' });
    expect(ports.error).toHaveBeenCalledExactlyOnceWith({
      event: 'ai.status.failed',
      errorName: 'Error',
    });
    expect(ports.provider).not.toHaveBeenCalled();
  });
});
