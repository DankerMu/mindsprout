import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import type * as AiServices from '@/app/server/ai-services';
import { resolveTestConfig } from '@/contexts/account/application/provider-settings';
import { AccountError } from '@/contexts/account/domain/account';
import type { ProviderSettingsInput } from '@/contexts/account/domain/provider-settings';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  providerSettingsForUser: vi.fn(),
  get: vi.fn(),
  clear: vi.fn(),
  save: vi.fn(),
  resolveProviderCredentials: vi.fn(),
  resolveTestConfig: vi.fn(),
  connectionCheckFor: vi.fn(),
  realConnectionCheckFor: undefined as unknown as typeof AiServices.connectionCheckFor,
  check: vi.fn(),
  infoLog: vi.fn(),
  errorLog: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser: mocks.requireUser,
  providerSettingsForUser: mocks.providerSettingsForUser,
}));
vi.mock('@/app/server/ai-services', async (importOriginal) => {
  const actual = await importOriginal<typeof AiServices>();
  mocks.realConnectionCheckFor = actual.connectionCheckFor;
  return { ...actual, connectionCheckFor: mocks.connectionCheckFor };
});
vi.mock('@/shared/logger', () => ({
  logger: { info: mocks.infoLog, error: mocks.errorLog },
}));

import { POST } from './route';

const url = 'http://localhost/api/settings/provider/test';
const baseUrl = 'https://provider.example.test/v1';
const changedBaseUrl = 'https://changed.example.test/v1';
const keySentinel = 'sk-test-connection-route-sentinel';
const storedKeySentinel = 'sk-stored-connection-route-sentinel';
const endpointBodySentinel = 'private-endpoint-body-request-id';
const encryptionSecret = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const validInput: ProviderSettingsInput = {
  protocol: 'openai-compatible',
  baseUrl,
  model: 'qwen2.5',
  apiKey: keySentinel,
};

function stubPlatform(provider: string): void {
  vi.stubEnv('AI_PROVIDER', provider);
  vi.stubEnv('AI_MODEL', 'platform-model');
  vi.stubEnv('ANTHROPIC_API_KEY', 'platform-anthropic-fixture');
  vi.stubEnv('ANTHROPIC_BASE_URL', 'https://platform-anthropic.example.test');
  vi.stubEnv('OPENAI_API_KEY', 'platform-openai-fixture');
  vi.stubEnv('OPENAI_BASE_URL', 'https://platform-openai.example.test/v1');
}

function compose(available: boolean): void {
  mocks.providerSettingsForUser.mockReturnValue({
    available,
    get: mocks.get,
    clear: mocks.clear,
    save: mocks.save,
    resolveProviderCredentials: mocks.resolveProviderCredentials,
    resolveTestConfig: mocks.resolveTestConfig,
  });
}

function providerConfig(input: ProviderSettingsInput): AiServices.ProviderConfig {
  return {
    protocol: input.protocol,
    baseURL: input.baseUrl,
    model: input.model,
    ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
  };
}

function request(headers: HeadersInit, body?: BodyInit): Request {
  return new Request(url, {
    method: 'POST',
    headers,
    ...(body === undefined ? {} : { body }),
    ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
  });
}

function jsonPost(body?: BodyInit): Request {
  return request({ 'content-type': 'application/json' }, body);
}

function observeBody(input: Request): MockInstance[] {
  return [
    vi.spyOn(input, 'body', 'get'),
    vi.spyOn(input, 'json'),
    vi.spyOn(input, 'text'),
    vi.spyOn(input, 'formData'),
    vi.spyOn(input, 'arrayBuffer'),
  ];
}

function expectBodyUnread(input: Request, readers: MockInstance[]): void {
  expect(input.bodyUsed).toBe(false);
  for (const reader of readers) expect(reader).not.toHaveBeenCalled();
}

function expectNoMutation(): void {
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.clear).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.resolveProviderCredentials).not.toHaveBeenCalled();
}

function expectNoProviderWork(): void {
  expect(mocks.providerSettingsForUser).not.toHaveBeenCalled();
  expect(mocks.resolveTestConfig).not.toHaveBeenCalled();
  expect(mocks.connectionCheckFor).not.toHaveBeenCalled();
  expect(mocks.check).not.toHaveBeenCalled();
  expect(mocks.fetch).not.toHaveBeenCalled();
  expectNoMutation();
}

function useRealConnectionFactory(): void {
  mocks.connectionCheckFor.mockImplementation((config: AiServices.ProviderConfig) => {
    const realCheck = mocks.realConnectionCheckFor(config);
    mocks.check.mockImplementation((signal: AbortSignal) => realCheck(signal));
    return mocks.check;
  });
}

async function expectError(response: Response, status: number, error: string): Promise<string> {
  expect(response.status).toBe(status);
  const text = await response.text();
  expect(text).toBe(JSON.stringify({ error }));
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(mocks.infoLog).not.toHaveBeenCalled();
  expect(mocks.errorLog).not.toHaveBeenCalled();
  return text;
}

type FailureSource =
  'session' | 'body-read' | 'env' | 'composition' | 'resolver' | 'factory' | 'check';

function unexpectedFailure(source: FailureSource): Error {
  const detail = `private ${source} detail ${keySentinel} ${baseUrl} ${endpointBodySentinel}`;
  const cause = { cause: `private ${source} cause` };
  if (source === 'resolver') return Object.assign(new SyntaxError(detail), cause);
  if (source === 'composition' || source === 'factory' || source === 'check') {
    return Object.assign(new AccountError('invalid-input'), { message: detail, ...cause });
  }
  return Object.assign(new Error(detail), cause);
}

function injectFailure(source: FailureSource, input: Request, failure: Error): void {
  if (source === 'session') mocks.requireUser.mockRejectedValue(failure);
  if (source === 'body-read') {
    const body = input.body;
    if (body === null) throw new Error('expected a request body');
    vi.spyOn(body, 'getReader').mockImplementation(() => {
      throw failure;
    });
  }
  if (source === 'env') vi.stubEnv('AI_PROVIDER', `invalid ${failure.message}`);
  if (source === 'composition') {
    mocks.providerSettingsForUser.mockImplementation(() => {
      throw failure;
    });
  }
  if (source === 'resolver') mocks.resolveTestConfig.mockRejectedValue(failure);
  if (source === 'factory') {
    mocks.connectionCheckFor.mockImplementation(() => {
      throw failure;
    });
  }
  if (source === 'check') mocks.check.mockRejectedValue(failure);
}

function expectFailureCalls(source: FailureSource, input: Request): void {
  const composed = !['session', 'body-read', 'env'].includes(source);
  const resolved = ['resolver', 'factory', 'check'].includes(source);
  const factoryCalled = ['factory', 'check'].includes(source);
  expect(mocks.providerSettingsForUser).toHaveBeenCalledTimes(Number(composed));
  expect(mocks.resolveTestConfig).toHaveBeenCalledTimes(Number(resolved));
  expect(mocks.connectionCheckFor).toHaveBeenCalledTimes(Number(factoryCalled));
  expect(mocks.check).toHaveBeenCalledTimes(Number(source === 'check'));
  if (source === 'check') expect(mocks.check).toHaveBeenCalledExactlyOnceWith(input.signal);
}

beforeEach(() => {
  for (const name of [
    'AI_PROVIDER',
    'AI_MODEL',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_BASE_URL',
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'PROVIDER_KEY_ENCRYPTION_SECRET',
  ]) {
    vi.stubEnv(name, '');
  }
  vi.stubEnv('NODE_ENV', 'test');
  stubPlatform('openai-compatible');
  vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', encryptionSecret);
  vi.stubGlobal('fetch', mocks.fetch);
  mocks.requireUser.mockResolvedValue({ id: 'provider-owner' });
  mocks.resolveTestConfig.mockResolvedValue(validInput);
  mocks.check.mockResolvedValue({ result: 'ok' });
  mocks.connectionCheckFor.mockReturnValue(mocks.check);
  compose(true);
});

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('POST /api/settings/provider/test', () => {
  it('Connection test: a valid input returns the check result and logs its protocol', async () => {
    const inputRequest = jsonPost(JSON.stringify(validInput));

    const response = await POST(inputRequest);

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe('{"result":"ok"}');
    expect(mocks.resolveTestConfig).toHaveBeenCalledExactlyOnceWith(validInput);
    expect(mocks.connectionCheckFor).toHaveBeenCalledExactlyOnceWith(providerConfig(validInput));
    expect(mocks.check).toHaveBeenCalledExactlyOnceWith(inputRequest.signal);
    expect(mocks.infoLog).toHaveBeenCalledExactlyOnceWith({
      event: 'settings.provider.test',
      protocol: validInput.protocol,
      result: 'ok',
    });
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it.each([
    ['without', '', true],
    ['without', '', false],
    ['with', encryptionSecret, true],
    ['with', encryptionSecret, false],
  ] as const)(
    'uses the real no-network mock probe %s the encryption secret and input key present=%s',
    async (_secretLabel, secret, withInputKey) => {
      stubPlatform('mock');
      vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', secret);
      useRealConnectionFactory();
      const input: ProviderSettingsInput = withInputKey
        ? validInput
        : { protocol: 'anthropic', baseUrl, model: 'claude-fixture' };
      const inputRequest = jsonPost(JSON.stringify(input));

      const response = await POST(inputRequest);

      expect(response.status).toBe(200);
      expect(await response.text()).toBe('{"result":"ok"}');
      expect(mocks.connectionCheckFor).toHaveBeenCalledExactlyOnceWith(providerConfig(input));
      expect(mocks.check).toHaveBeenCalledExactlyOnceWith(inputRequest.signal);
      expect(mocks.providerSettingsForUser).not.toHaveBeenCalled();
      expect(mocks.resolveTestConfig).not.toHaveBeenCalled();
      expect(mocks.fetch).not.toHaveBeenCalled();
      expectNoMutation();
      expect(mocks.infoLog).toHaveBeenCalledExactlyOnceWith({
        event: 'settings.provider.test',
        protocol: input.protocol,
        result: 'ok',
      });
      expect(mocks.errorLog).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['successful endpoint', { result: 'ok' }],
    ['wrong key', { result: 'auth-failed' }],
    ['endpoint rejection', { result: 'http-error', status: 404 }],
    ['nothing listening', { result: 'unreachable' }],
    ['slow endpoint', { result: 'timeout' }],
  ] as const)('returns only the fixed result for a %s', async (_label, expected) => {
    mocks.check.mockResolvedValue(
      Object.assign({}, expected, {
        apiKey: keySentinel,
        baseURL: baseUrl,
        body: endpointBodySentinel,
        message: 'private endpoint message',
      }),
    );
    const inputRequest = jsonPost(JSON.stringify(validInput));

    const response = await POST(inputRequest);

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toBe(JSON.stringify(expected));
    expect(JSON.parse(text)).toStrictEqual(expected);
    expect(text).not.toContain(keySentinel);
    expect(text).not.toContain(baseUrl);
    expect(text).not.toContain(endpointBodySentinel);
    expect(mocks.resolveTestConfig).toHaveBeenCalledExactlyOnceWith(validInput);
    expect(mocks.connectionCheckFor).toHaveBeenCalledExactlyOnceWith(providerConfig(validInput));
    expect(mocks.check).toHaveBeenCalledExactlyOnceWith(inputRequest.signal);
    expect(mocks.infoLog).toHaveBeenCalledExactlyOnceWith({
      event: 'settings.provider.test',
      protocol: validInput.protocol,
      ...expected,
    });
    expect(JSON.stringify(mocks.infoLog.mock.calls)).not.toContain(keySentinel);
    expect(JSON.stringify(mocks.infoLog.mock.calls)).not.toContain(baseUrl);
    expect(JSON.stringify(mocks.infoLog.mock.calls)).not.toContain(endpointBodySentinel);
    expect(mocks.errorLog).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expectNoMutation();
  });

  it.each([
    [
      'same-endpoint stored key',
      { ...validInput, apiKey: '' },
      { ...validInput, apiKey: storedKeySentinel },
      { ...providerConfig(validInput), apiKey: storedKeySentinel },
    ],
    [
      'changed-endpoint key omission',
      { protocol: 'openai-compatible', baseUrl: changedBaseUrl, model: 'qwen2.5' },
      { protocol: 'openai-compatible', baseUrl: changedBaseUrl, model: 'qwen2.5' },
      { protocol: 'openai-compatible', baseURL: changedBaseUrl, model: 'qwen2.5' },
    ],
  ] as const)('translates one resolved config with %s', async (_label, input, resolved, config) => {
    mocks.resolveTestConfig.mockResolvedValue(resolved);
    const inputRequest = jsonPost(JSON.stringify(input));

    const response = await POST(inputRequest);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"result":"ok"}');
    expect(mocks.providerSettingsForUser).toHaveBeenCalledExactlyOnceWith('provider-owner');
    expect(mocks.resolveTestConfig).toHaveBeenCalledExactlyOnceWith(input);
    expect(mocks.connectionCheckFor).toHaveBeenCalledExactlyOnceWith(config);
    expect(mocks.check).toHaveBeenCalledExactlyOnceWith(inputRequest.signal);
    expect(mocks.save).not.toHaveBeenCalled();
    expectNoMutation();
  });

  it('returns provider-settings-unavailable when the selected stored key cannot be decrypted', async () => {
    mocks.resolveTestConfig.mockResolvedValue('unavailable');

    const response = await POST(jsonPost(JSON.stringify({ ...validInput, apiKey: '' })));

    await expectError(response, 503, 'provider-settings-unavailable');
    expect(mocks.resolveTestConfig).toHaveBeenCalledOnce();
    expect(mocks.connectionCheckFor).not.toHaveBeenCalled();
    expect(mocks.check).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expectNoMutation();
  });

  it('returns settings-unavailable before resolver unavailability without the secret', async () => {
    compose(false);
    mocks.resolveTestConfig.mockResolvedValue('unavailable');

    const response = await POST(jsonPost(JSON.stringify(validInput)));

    await expectError(response, 503, 'settings-unavailable');
    expect(mocks.resolveTestConfig).toHaveBeenCalledExactlyOnceWith(validInput);
    expect(mocks.connectionCheckFor).not.toHaveBeenCalled();
    expect(mocks.check).not.toHaveBeenCalled();
    expectNoMutation();
  });

  it('returns resolver-only Anthropic key-rule validation before no-secret availability', async () => {
    compose(false);
    const input: ProviderSettingsInput = {
      protocol: 'anthropic',
      baseUrl,
      model: 'claude-fixture',
    };
    mocks.resolveTestConfig.mockRejectedValue(new AccountError('invalid-input'));

    const response = await POST(jsonPost(JSON.stringify(input)));

    await expectError(response, 400, 'invalid-input');
    expect(mocks.resolveTestConfig).toHaveBeenCalledExactlyOnceWith(input);
    expect(mocks.connectionCheckFor).not.toHaveBeenCalled();
    expect(mocks.check).not.toHaveBeenCalled();
    expectNoMutation();
  });

  it('returns schema validation before composition and no-secret availability', async () => {
    compose(false);

    const response = await POST(jsonPost(JSON.stringify({ ...validInput, model: ' ' })));

    await expectError(response, 400, 'invalid-input');
    expect(mocks.requireUser).toHaveBeenCalledOnce();
    expectNoProviderWork();
  });

  it.each(['mock', 'openai-compatible'])(
    'accepts a context length on the %s platform and never gives it to the probe or log',
    async (provider) => {
      stubPlatform(provider);
      const settings = {
        get: () => Promise.resolve(undefined),
        save: () => Promise.reject(new Error('unexpected repository save')),
        clear: () => Promise.reject(new Error('unexpected repository clear')),
      };
      mocks.resolveTestConfig.mockImplementation((input: unknown) =>
        resolveTestConfig('provider-owner', input, { settings }),
      );
      const input = { ...validInput, contextTokens: 128000 };

      const response = await POST(jsonPost(JSON.stringify(input)));

      expect(response.status).toBe(200);
      expect(await response.text()).toBe('{"result":"ok"}');
      expect(mocks.resolveTestConfig).toHaveBeenCalledTimes(provider === 'mock' ? 0 : 1);
      expect(mocks.connectionCheckFor).toHaveBeenCalledExactlyOnceWith(providerConfig(validInput));
      expect(JSON.stringify(mocks.connectionCheckFor.mock.calls)).not.toContain('contextTokens');
      expect(JSON.stringify(mocks.infoLog.mock.calls)).not.toContain('contextTokens');
      expect(JSON.stringify(mocks.infoLog.mock.calls)).not.toContain('128000');
      expectNoMutation();
    },
  );

  it.each([
    ['a base URL with trailing space', { baseUrl: 'https://x/v1 ' }],
    ['a base URL with leading space', { baseUrl: ' https://x/v1' }],
    ['a base URL with trailing newline', { baseUrl: 'https://x/v1\n' }],
    ['a base URL with query', { baseUrl: 'https://x/v1?a=1' }],
    ['a base URL with fragment', { baseUrl: 'https://x/v1#f' }],
    ['a base URL with embedded control character', { baseUrl: 'https://x/v1/\u0000tail' }],
    ['a context length of 999', { contextTokens: 999 }],
    ['a context length of 10000001', { contextTokens: 10_000_001 }],
    ['a fractional context length', { contextTokens: 128000.5 }],
    ['a string context length', { contextTokens: '128000' }],
  ])('rejects %s before composition or upstream work', async (_name, override) => {
    compose(false);
    const input = { ...validInput, ...override };

    const response = await POST(jsonPost(JSON.stringify(input)));

    const text = await expectError(response, 400, 'invalid-input');
    expect(text).not.toContain(keySentinel);
    expect(mocks.requireUser).toHaveBeenCalledOnce();
    expectNoProviderWork();
  });

  it.each([
    ['signed-out form', 'application/x-www-form-urlencoded', 415, 'unsupported-media-type'],
    ['missing session', 'application/json', 401, 'unauthenticated'],
    ['binding mismatch', 'application/json', 401, 'unauthenticated'],
  ] as const)(
    'rejects %s before body overflow or provider work',
    async (reason, mediaType, status, error) => {
      const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
      mocks.requireUser.mockResolvedValue(denied);
      const input = request(
        { 'content-type': mediaType, 'content-length': '8193' },
        `{${keySentinel}`,
      );
      if (reason === 'binding mismatch') {
        input.headers.set('cookie', 'mindsprout_session=valid-token');
        input.headers.set('x-mindsprout-session-binding', 'b3RoZXItdXNlcm5hbWU');
      }
      const readers = observeBody(input);

      const response = await POST(input);

      await expectError(response, status, error);
      if (status === 401) {
        expect(mocks.requireUser).toHaveBeenCalledExactlyOnceWith(input);
        expect(response).toBe(denied);
      } else expect(mocks.requireUser).not.toHaveBeenCalled();
      expectNoProviderWork();
      expectBodyUnread(input, readers);
    },
  );

  it.each([
    ['declared', 8192, 400, 'invalid-input'],
    ['streamed', 8192, 400, 'invalid-input'],
    ['declared', 8193, 413, 'too-large'],
    ['streamed', 8193, 413, 'too-large'],
  ] as const)(
    'checks %s %i-byte bodies before provider work',
    async (transport, size, status, code) => {
      const json = '{}';
      const padding = ' '.repeat(size - json.length);
      const stream = () =>
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(json));
            controller.enqueue(new TextEncoder().encode(padding));
            controller.close();
          },
        });
      const input = jsonPost(transport === 'declared' ? json + padding : stream());
      if (transport === 'declared') input.headers.set('content-length', String(size));
      else expect(input.headers.get('content-length')).toBeNull();
      const readers = transport === 'declared' && size === 8193 ? observeBody(input) : [];

      await expectError(await POST(input), status, code);

      expect(mocks.requireUser).toHaveBeenCalledExactlyOnceWith(input);
      expectNoProviderWork();
      if (size === 8193 && transport === 'declared') expectBodyUnread(input, readers);
      else expect(input.bodyUsed).toBe(true);
    },
  );

  it.each([
    ['UTF-8', new Uint8Array([0xc3])],
    ['JSON', '{'],
    ['empty JSON body', undefined],
  ] as const)('rejects malformed %s with 400 before provider work', async (_label, body) => {
    const input = jsonPost(body);

    const response = await POST(input);

    await expectError(response, 400, 'invalid-input');
    expect(mocks.requireUser).toHaveBeenCalledExactlyOnceWith(input);
    expectNoProviderWork();
  });

  it.each([
    ['session', 'Error'],
    ['body-read', 'Error'],
    ['env', 'EnvConfigError'],
    ['composition', 'AccountError'],
    ['resolver', 'SyntaxError'],
    ['factory', 'AccountError'],
    ['check', 'AccountError'],
  ] as const)(
    'returns a safe internal failure for %s errors without sensitive diagnostics',
    async (source, errorName) => {
      const failure = unexpectedFailure(source);
      const input = jsonPost(JSON.stringify(validInput));
      injectFailure(source, input, failure);

      const response = await POST(input);

      expect(response.status).toBe(500);
      const text = await response.text();
      expect(text).toBe('{"error":"internal"}');
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(mocks.infoLog).not.toHaveBeenCalled();
      expect(mocks.errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'settings.provider.test.failed',
        errorName,
        ...(source === 'env' ? { envFields: ['AI_PROVIDER'] } : {}),
      });
      const logs = JSON.stringify(mocks.errorLog.mock.calls);
      for (const sensitive of [keySentinel, baseUrl, endpointBodySentinel, 'private', 'cause']) {
        expect(text).not.toContain(sensitive);
        expect(logs).not.toContain(sensitive);
      }
      expectNoMutation();
      expectFailureCalls(source, input);
    },
  );
});
