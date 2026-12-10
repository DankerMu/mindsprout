import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TreeOp } from '@/contexts/ai/acl/map';
import { GenerationError, generate } from '@/contexts/ai/application/generate';
import { generateTask } from '@/contexts/ai/application/generate-prompt';
import type { AiEvent } from '@/contexts/ai/application/provider';
import { ProviderTransportError } from '@/contexts/ai/domain/errors';
import type * as MockAdapter from '@/contexts/ai/infrastructure/providers/mock';
import { opsOf } from '../../../tests/support/provider-transport';
import type { AiServiceForResult } from './ai-services';

// Collaborators, never the SUT: generation and probe factories return opaque sentinels; the mock
// generation factory is a passthrough spy so the mapping rows and the real pacing row share one file.
const mocks = vi.hoisted(() => ({
  anthropicProvider: { streamEvents: () => [] },
  openAIProvider: { streamEvents: () => [] },
  anthropicCheck: vi.fn(),
  openAICheck: vi.fn(),
  mockCheck: vi.fn(),
  createAnthropic: vi.fn(),
  createOpenAI: vi.fn(),
  createMock: vi.fn(),
  createAnthropicCheck: vi.fn(),
  createOpenAICheck: vi.fn(),
  createMockCheck: vi.fn(),
  fetch: vi.fn(),
  infoLog: vi.fn(),
  providerSettingsForUser: vi.fn(),
  resolveProviderCredentials: vi.fn(),
}));
vi.mock('@/contexts/ai/infrastructure/providers/anthropic', () => ({
  createAnthropicProvider: mocks.createAnthropic,
  createAnthropicConnectionCheck: mocks.createAnthropicCheck,
}));
vi.mock('@/contexts/ai/infrastructure/providers/openai-compatible', () => ({
  createOpenAICompatibleProvider: mocks.createOpenAI,
  createOpenAICompatibleConnectionCheck: mocks.createOpenAICheck,
}));
vi.mock('@/contexts/ai/infrastructure/providers/mock', async (importOriginal) => {
  const actual = await importOriginal<typeof MockAdapter>();
  mocks.createMock.mockImplementation(actual.createMockProvider);
  return {
    ...actual,
    createMockProvider: mocks.createMock,
    createMockConnectionCheck: mocks.createMockCheck,
  };
});
vi.mock('@/app/server/account-services', () => ({
  providerSettingsForUser: mocks.providerSettingsForUser,
}));
vi.mock('@/shared/logger', () => ({ logger: { info: mocks.infoLog } }));

// Distinct sentinels, none credential-shaped, so a misrouted value is identifiable.
const ANTHROPIC_KEY = 'fixture-anthropic-key';
const ANTHROPIC_URL = 'https://anthropic-gateway.example.invalid';
const OPENAI_KEY = 'fixture-openai-key';
const OPENAI_URL = 'https://openai-gateway.example.invalid/v1';
const MODEL = 'fixture-model';
const USER_ID = 'fixture-user-id';
const USER_KEY = 'fixture-user-key';
const USER_URL = 'https://user-gateway.example.invalid/v1';
const USER_MODEL = 'fixture-user-model';
const USER_TOPIC = 'fixture private user topic';
const AI_VARIABLES = [
  'AI_PROVIDER',
  'AI_MODEL',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
] as const;

// Every AI variable populated, so each row proves which ones its adapter does not receive.
function fullEnv(provider: string): Record<string, string> {
  return {
    NODE_ENV: 'test',
    AI_PROVIDER: provider,
    AI_MODEL: MODEL,
    ANTHROPIC_API_KEY: ANTHROPIC_KEY,
    ANTHROPIC_BASE_URL: ANTHROPIC_URL,
    OPENAI_API_KEY: OPENAI_KEY,
    OPENAI_BASE_URL: OPENAI_URL,
  };
}

function stubPlatform(provider: string): void {
  for (const [name, value] of Object.entries(fullEnv(provider))) vi.stubEnv(name, value);
}

async function drain(events: AsyncIterable<AiEvent>): Promise<{ ops: TreeOp[]; error: unknown }> {
  const out: TreeOp[] = [];
  try {
    for await (const op of opsOf(events)) out.push(op);
    return { ops: out, error: undefined };
  } catch (error) {
    return { ops: out, error };
  }
}

// Dynamic imports isolate the lazy module cache after vi.resetModules(); `logger` comes from the
// same registry so identity is meaningful.
async function load() {
  const { aiServiceFor, connectionCheckFor, providerFromConfig } = await import('./ai-services');
  const { logger } = await import('@/shared/logger');
  return { aiServiceFor, connectionCheckFor, providerFromConfig, logger };
}

describe('composition exports', () => {
  it('exposes only per-user resolution, provider construction and connection checks', async () => {
    // Dynamic loading is intentional: this checks the isolated module's public runtime surface.
    const composition = await import('./ai-services');
    expect(Object.keys(composition).sort()).toEqual([
      'aiServiceFor',
      'connectionCheckFor',
      'providerFromConfig',
    ]);
  });
});

function expectService(result: AiServiceForResult, source: 'platform' | 'user' = 'platform') {
  if (result.kind !== 'service') throw new Error(`expected a service, got ${result.kind}`);
  expect(result.source).toBe(source);
  return result.service;
}

function onlyCall(spy: typeof mocks.createAnthropic): Record<string, unknown> {
  expect(spy).toHaveBeenCalledOnce();
  const [options] = spy.mock.calls[0] as [Record<string, unknown>];
  return options;
}

function expectNoSelectionSideEffects(): void {
  expect(mocks.createAnthropic).not.toHaveBeenCalled();
  expect(mocks.createOpenAI).not.toHaveBeenCalled();
  expect(mocks.createMock).not.toHaveBeenCalled();
  expect(mocks.providerSettingsForUser).not.toHaveBeenCalled();
  expect(mocks.resolveProviderCredentials).not.toHaveBeenCalled();
  expect(mocks.infoLog).not.toHaveBeenCalled();
  expect(mocks.fetch).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.createAnthropic.mockReturnValue(mocks.anthropicProvider);
  mocks.createOpenAI.mockReturnValue(mocks.openAIProvider);
  mocks.createAnthropicCheck.mockReturnValue(mocks.anthropicCheck);
  mocks.createOpenAICheck.mockReturnValue(mocks.openAICheck);
  mocks.createMockCheck.mockReturnValue(mocks.mockCheck);
  mocks.providerSettingsForUser.mockReturnValue({
    resolveProviderCredentials: mocks.resolveProviderCredentials,
  });
  mocks.resolveProviderCredentials.mockResolvedValue('none');
  // Empty means unset (env.ts), so a host shell's real AI variables never reach the SUT.
  for (const name of AI_VARIABLES) vi.stubEnv(name, '');
  vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', '');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubGlobal('fetch', mocks.fetch);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('aiServiceFor platform mapping', () => {
  it('maps anthropic with a base URL to the Claude adapter and the shared logger', async () => {
    stubPlatform('anthropic');
    const { aiServiceFor, logger } = await load();
    const service = expectService(await aiServiceFor(USER_ID));
    const options = onlyCall(mocks.createAnthropic);
    expect(Object.keys(options).sort()).toEqual(['apiKey', 'baseURL', 'idFactory', 'model']);
    const { idFactory, ...rest } = options;
    expect(idFactory).toBeTypeOf('function');
    expect(rest).toEqual({ apiKey: ANTHROPIC_KEY, model: MODEL, baseURL: ANTHROPIC_URL });
    expect(mocks.createOpenAI).not.toHaveBeenCalled();
    expect(mocks.createMock).not.toHaveBeenCalled();
    expect(service.provider).toBe(mocks.anthropicProvider);
    expect(service.providerId).toBe('anthropic');
    expect(service.model).toBe(MODEL);
    expect(service.log).toBe(logger);
  });

  it('omits the baseURL key for anthropic without a base URL, keeping the SDK default host', async () => {
    stubPlatform('anthropic');
    vi.stubEnv('ANTHROPIC_BASE_URL', '');
    const { aiServiceFor } = await load();
    const service = expectService(await aiServiceFor(USER_ID));
    const options = onlyCall(mocks.createAnthropic);
    expect(Object.keys(options).sort()).toEqual(['apiKey', 'idFactory', 'model']);
    expect(options).not.toHaveProperty('baseURL');
    expect(options).toMatchObject({ apiKey: ANTHROPIC_KEY, model: MODEL });
    expect(service.provider).toBe(mocks.anthropicProvider);
  });

  it('maps openai-compatible to its adapter with only its own key, never the Claude key', async () => {
    stubPlatform('openai-compatible');
    const { aiServiceFor, logger } = await load();
    const service = expectService(await aiServiceFor(USER_ID));
    const options = onlyCall(mocks.createOpenAI);
    expect(Object.keys(options).sort()).toEqual(['apiKey', 'baseURL', 'idFactory', 'model']);
    const { idFactory, ...rest } = options;
    expect(idFactory).toBeTypeOf('function');
    expect(rest).toEqual({ apiKey: OPENAI_KEY, baseURL: OPENAI_URL, model: MODEL });
    expect(Object.values(options)).not.toContain(ANTHROPIC_KEY);
    expect(Object.values(options)).not.toContain(ANTHROPIC_URL);
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createMock).not.toHaveBeenCalled();
    expect(service).toEqual({
      provider: mocks.openAIProvider,
      providerId: 'openai-compatible',
      model: MODEL,
      log: logger,
    });
  });

  it('maps mock to the 150 ms paced mock with the constant mock model', async () => {
    stubPlatform('mock');
    const { aiServiceFor, logger } = await load();
    const service = expectService(await aiServiceFor(USER_ID));
    const options = onlyCall(mocks.createMock);
    expect(Object.keys(options).sort()).toEqual(['delayMs', 'idFactory']);
    const { idFactory, ...rest } = options;
    expect(idFactory).toBeTypeOf('function');
    expect(rest).toEqual({ delayMs: 150 });
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createOpenAI).not.toHaveBeenCalled();
    expect(service.provider).toBe(mocks.createMock.mock.results[0]?.value);
    expect(service.providerId).toBe('mock');
    expect(service.model).toBe('mock');
    expect(service.log).toBe(logger);
    expect(mocks.providerSettingsForUser).not.toHaveBeenCalled();
  });

  it('reports an unset provider without calling any factory', async () => {
    stubPlatform('');
    const { aiServiceFor } = await load();
    await expect(aiServiceFor(USER_ID)).resolves.toEqual({ kind: 'ai-unavailable' });
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createOpenAI).not.toHaveBeenCalled();
    expect(mocks.createMock).not.toHaveBeenCalled();
  });

  it.each(['anthropic', 'openai-compatible', 'mock'])(
    'gives the %s adapter an idFactory issuing distinct non-empty ids',
    async (provider) => {
      stubPlatform(provider);
      const { aiServiceFor } = await load();
      expectService(await aiServiceFor(USER_ID));
      const spies = [mocks.createAnthropic, mocks.createOpenAI, mocks.createMock];
      const spy = spies.find((candidate) => candidate.mock.calls.length > 0);
      const { idFactory } = onlyCall(spy ?? mocks.createAnthropic) as { idFactory: () => string };
      const ids = Array.from({ length: 50 }, () => idFactory());
      expect(new Set(ids).size).toBe(50);
      for (const id of ids) {
        expect(typeof id).toBe('string');
        expect(id.length).toBeGreaterThan(0);
      }
    },
  );
});

describe('aiServiceFor environment validation', () => {
  it('names ANTHROPIC_API_KEY, and no env value, for anthropic without a key', async () => {
    stubPlatform('anthropic');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const { aiServiceFor } = await load();
    let message = '';
    try {
      await aiServiceFor(USER_ID);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('ANTHROPIC_API_KEY');
    for (const value of [MODEL, ANTHROPIC_URL, OPENAI_KEY]) expect(message).not.toContain(value);
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
  });

  it('names OPENAI_API_KEY, and no env value, for openai-compatible without a key', async () => {
    stubPlatform('openai-compatible');
    vi.stubEnv('OPENAI_API_KEY', '');
    const { aiServiceFor } = await load();
    let message = '';
    try {
      await aiServiceFor(USER_ID);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('OPENAI_API_KEY');
    for (const value of [MODEL, ANTHROPIC_KEY, ANTHROPIC_URL, OPENAI_URL]) {
      expect(message).not.toContain(value);
    }
    expect(mocks.createOpenAI).not.toHaveBeenCalled();
  });

  it('names OPENAI_BASE_URL, and no env value, for openai-compatible without a base URL', async () => {
    stubPlatform('openai-compatible');
    vi.stubEnv('OPENAI_BASE_URL', '');
    const { aiServiceFor } = await load();
    let message = '';
    try {
      await aiServiceFor(USER_ID);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('OPENAI_BASE_URL');
    for (const value of [MODEL, ANTHROPIC_URL, ANTHROPIC_KEY, OPENAI_KEY]) {
      expect(message).not.toContain(value);
    }
    expect(mocks.createOpenAI).not.toHaveBeenCalled();
  });
});

describe('aiServiceFor platform caching', () => {
  it('composes the mock once and returns the same service on later calls', async () => {
    stubPlatform('mock');
    const { aiServiceFor } = await load();
    expect(mocks.createMock).not.toHaveBeenCalled();
    const first = expectService(await aiServiceFor(USER_ID));
    expect(first.providerId).toBe('mock');
    expect(expectService(await aiServiceFor(USER_ID))).toBe(first);
    expect(mocks.createMock).toHaveBeenCalledOnce();
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createOpenAI).not.toHaveBeenCalled();
    expect(mocks.providerSettingsForUser).not.toHaveBeenCalled();
  });

  it('caches an unset platform until the module reloads', async () => {
    const { aiServiceFor } = await load();
    await expect(aiServiceFor(USER_ID)).resolves.toEqual({ kind: 'ai-unavailable' });
    stubPlatform('anthropic');
    await expect(aiServiceFor(USER_ID)).resolves.toEqual({ kind: 'ai-unavailable' });
    expect(mocks.createMock).not.toHaveBeenCalled();
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createOpenAI).not.toHaveBeenCalled();
    expect(mocks.resolveProviderCredentials).toHaveBeenCalledTimes(2);
  });

  it('never caches an invalid env, so a fixed env composes on the next call', async () => {
    vi.stubEnv('AI_PROVIDER', 'anthropic');
    vi.stubEnv('AI_MODEL', MODEL);
    const { aiServiceFor } = await load();
    await expect(aiServiceFor(USER_ID)).rejects.toThrow(
      /^Invalid environment configuration — ANTHROPIC_API_KEY/,
    );
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    vi.stubEnv('ANTHROPIC_API_KEY', ANTHROPIC_KEY);
    const service = expectService(await aiServiceFor(USER_ID));
    expect(service.providerId).toBe('anthropic');
    expect(onlyCall(mocks.createAnthropic)).toMatchObject({ apiKey: ANTHROPIC_KEY, model: MODEL });
  });
});

describe('mock pacing through the composition', () => {
  it('settles no op at 149 ms and the first op at 150 ms', async () => {
    vi.useFakeTimers();
    stubPlatform('mock');
    const { aiServiceFor } = await load();
    const service = expectService(await aiServiceFor(USER_ID));
    const ops: TreeOp[] = [];
    const drained = (async () => {
      const task = generateTask('fixture topic', 'root');
      const events = service.provider.streamEvents(task, new AbortController().signal);
      for await (const op of opsOf(events)) ops.push(op);
    })();
    await vi.advanceTimersByTimeAsync(149);
    expect(ops).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ op: 'add_children', parentId: 'root' });
    await vi.advanceTimersByTimeAsync(150 * 5);
    await drained;
    expect(ops).toHaveLength(5);
  });
});

describe('connectionCheckFor', () => {
  it.each([
    { protocol: 'anthropic', model: USER_MODEL },
    { protocol: 'openai-compatible', model: USER_MODEL },
  ] as const)('mock returns the mock probe for an incomplete $protocol config', async (config) => {
    stubPlatform('mock');
    const { connectionCheckFor } = await load();
    expect(connectionCheckFor(config)).toBe(mocks.mockCheck);
    expect(mocks.createMockCheck.mock.calls).toStrictEqual([[]]);
    expect(mocks.createAnthropicCheck).not.toHaveBeenCalled();
    expect(mocks.createOpenAICheck).not.toHaveBeenCalled();
    expectNoSelectionSideEffects();
  });

  it.each([
    {
      platform: 'openai-compatible',
      config: { protocol: 'anthropic', apiKey: USER_KEY, baseURL: USER_URL, model: USER_MODEL },
      expected: { apiKey: USER_KEY, baseURL: USER_URL, model: USER_MODEL },
    },
    {
      platform: 'anthropic',
      config: { protocol: 'anthropic', apiKey: USER_KEY, model: USER_MODEL },
      expected: { apiKey: USER_KEY, model: USER_MODEL },
    },
    {
      platform: 'anthropic',
      config: { protocol: 'openai-compatible', apiKey: USER_KEY, baseURL: USER_URL, model: MODEL },
      expected: { apiKey: USER_KEY, baseURL: USER_URL, model: MODEL },
    },
    {
      platform: 'openai-compatible',
      config: { protocol: 'openai-compatible', baseURL: USER_URL, model: USER_MODEL },
      expected: { baseURL: USER_URL, model: USER_MODEL },
    },
  ] as const)(
    'selects $config.protocol with exact options on the $platform platform',
    async ({ platform, config, expected }) => {
      stubPlatform(platform);
      const { connectionCheckFor } = await load();
      const anthropic = config.protocol === 'anthropic';
      const factory = anthropic ? mocks.createAnthropicCheck : mocks.createOpenAICheck;
      const otherFactory = anthropic ? mocks.createOpenAICheck : mocks.createAnthropicCheck;
      const expectedCheck = anthropic ? mocks.anthropicCheck : mocks.openAICheck;
      expect(connectionCheckFor(config)).toBe(expectedCheck);
      expect(onlyCall(factory)).toStrictEqual(expected);
      expect(otherFactory).not.toHaveBeenCalled();
      expect(mocks.createMockCheck).not.toHaveBeenCalled();
      expectNoSelectionSideEffects();
    },
  );

  it.each([
    { config: { protocol: 'anthropic', model: USER_MODEL }, field: 'ANTHROPIC_API_KEY' },
    { config: { protocol: 'openai-compatible', model: USER_MODEL }, field: 'OPENAI_BASE_URL' },
  ] as const)(
    'throws $field synchronously before any factory or side effect',
    async ({ config, field }) => {
      stubPlatform(config.protocol);
      const { connectionCheckFor } = await load();
      expect(() => connectionCheckFor(config)).toThrow(field);
      expect(mocks.createAnthropicCheck).not.toHaveBeenCalled();
      expect(mocks.createOpenAICheck).not.toHaveBeenCalled();
      expect(mocks.createMockCheck).not.toHaveBeenCalled();
      expectNoSelectionSideEffects();
    },
  );
});

describe('providerFromConfig', () => {
  it('fails loud for an Anthropic user configuration without a key, without echoing values', async () => {
    const { providerFromConfig } = await load();
    let message = '';
    try {
      providerFromConfig({ protocol: 'anthropic', baseURL: USER_URL, model: USER_MODEL });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('ANTHROPIC_API_KEY');
    expect(message).not.toContain(USER_URL);
    expect(message).not.toContain(USER_MODEL);
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
  });
  it('enables user transport for an Anthropic user configuration only', async () => {
    const { providerFromConfig } = await load();
    providerFromConfig(
      { protocol: 'anthropic', baseURL: USER_URL, model: USER_MODEL, apiKey: USER_KEY },
      'user',
    );
    expect(onlyCall(mocks.createAnthropic)).toMatchObject({
      apiKey: USER_KEY,
      baseURL: USER_URL,
      model: USER_MODEL,
      userEndpoint: true,
    });
  });
});

describe('aiServiceFor', () => {
  it('user configuration wins over a differently configured platform', async () => {
    stubPlatform('anthropic');
    mocks.resolveProviderCredentials.mockResolvedValue({
      protocol: 'openai-compatible',
      baseUrl: USER_URL,
      model: USER_MODEL,
      apiKey: USER_KEY,
    });
    const { aiServiceFor, logger } = await load();
    const result = await aiServiceFor(USER_ID);
    expect(result).toEqual({
      kind: 'service',
      source: 'user',
      service: {
        provider: mocks.openAIProvider,
        providerId: 'openai-compatible',
        model: USER_MODEL,
        log: logger,
      },
    });
    const options = onlyCall(mocks.createOpenAI);
    expect(Object.keys(options).sort()).toEqual([
      'apiKey',
      'baseURL',
      'idFactory',
      'model',
      'userEndpoint',
    ]);
    const { idFactory, ...rest } = options;
    expect(idFactory).toBeTypeOf('function');
    expect(rest).toEqual({
      apiKey: USER_KEY,
      baseURL: USER_URL,
      model: USER_MODEL,
      userEndpoint: true,
    });
    expect(mocks.providerSettingsForUser).toHaveBeenCalledOnce();
    expect(mocks.providerSettingsForUser).toHaveBeenCalledWith(USER_ID);
    expect(mocks.resolveProviderCredentials).toHaveBeenCalledOnce();
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createMock).not.toHaveBeenCalled();
  });

  it('omits the adapter apiKey for a keyless OpenAI-compatible user configuration', async () => {
    stubPlatform('anthropic');
    mocks.resolveProviderCredentials.mockResolvedValue({
      protocol: 'openai-compatible',
      baseUrl: USER_URL,
      model: USER_MODEL,
    });
    const { aiServiceFor } = await load();
    const result = await aiServiceFor(USER_ID);
    expect(result).toMatchObject({ kind: 'service', source: 'user' });
    const options = onlyCall(mocks.createOpenAI);
    expect(Object.keys(options).sort()).toEqual(['baseURL', 'idFactory', 'model', 'userEndpoint']);
    expect(options).not.toHaveProperty('apiKey');
    expect(options).toMatchObject({ baseURL: USER_URL, model: USER_MODEL, userEndpoint: true });
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
  });

  it('mock overrides user configuration with the same cached service and no account read', async () => {
    stubPlatform('mock');
    mocks.resolveProviderCredentials.mockResolvedValue({
      protocol: 'openai-compatible',
      baseUrl: USER_URL,
      model: USER_MODEL,
      apiKey: USER_KEY,
    });
    const { aiServiceFor } = await load();
    const first = await aiServiceFor(USER_ID);
    const second = await aiServiceFor(USER_ID);
    if (first.kind !== 'service') throw new Error('expected the mock service');
    expect(first.source).toBe('platform');
    expect(first.service.providerId).toBe('mock');
    expect(second).toEqual({ kind: 'service', service: first.service, source: 'platform' });
    expect(mocks.createMock).toHaveBeenCalledOnce();
    expect(mocks.providerSettingsForUser).not.toHaveBeenCalled();
    expect(mocks.resolveProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createOpenAI).not.toHaveBeenCalled();
  });

  it.each(['anthropic', ''] as const)(
    'mock overrides a warm %s platform cache without consulting it',
    async (warm) => {
      stubPlatform(warm);
      const { aiServiceFor } = await load();
      const warmed = await aiServiceFor(USER_ID);
      if (warm === 'anthropic') expect(expectService(warmed).providerId).toBe('anthropic');
      else expect(warmed).toEqual({ kind: 'ai-unavailable' });
      mocks.createAnthropic.mockClear();
      mocks.createOpenAI.mockClear();
      mocks.providerSettingsForUser.mockClear();
      mocks.resolveProviderCredentials.mockClear();

      stubPlatform('mock');
      const first = expectService(await aiServiceFor(USER_ID));
      const second = expectService(await aiServiceFor(USER_ID));
      expect(first.providerId).toBe('mock');
      expect(second).toBe(first);
      expect(mocks.createMock).toHaveBeenCalledOnce();
      expect(mocks.providerSettingsForUser).not.toHaveBeenCalled();
      expect(mocks.resolveProviderCredentials).not.toHaveBeenCalled();
      expect(mocks.createAnthropic).not.toHaveBeenCalled();
      expect(mocks.createOpenAI).not.toHaveBeenCalled();
    },
  );

  it('never falls back to the platform when the selected user provider fails', async () => {
    stubPlatform('anthropic');
    mocks.resolveProviderCredentials.mockResolvedValue({
      protocol: 'openai-compatible',
      baseUrl: USER_URL,
      model: USER_MODEL,
      apiKey: USER_KEY,
    });
    const provider = {
      streamEvents: vi.fn(() => {
        throw new ProviderTransportError('fixture user endpoint failure');
      }),
    };
    mocks.createOpenAI.mockReturnValue(provider);
    const { aiServiceFor } = await load();
    const result = await aiServiceFor(USER_ID);
    if (result.kind !== 'service') throw new Error('expected the user service');
    const output = await drain(
      generate(
        result.service.provider,
        generateTask(USER_TOPIC, 'root'),
        new AbortController().signal,
        {
          providerId: result.service.providerId,
          model: result.service.model,
          log: result.service.log,
          source: result.source,
        },
      ),
    );
    expect(output.error).toBeInstanceOf(GenerationError);
    expect(output.error).toMatchObject({ code: 'provider-error' });
    expect(provider.streamEvents).toHaveBeenCalledTimes(2);
    expect(mocks.createOpenAI).toHaveBeenCalledOnce();
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
  });

  it.each(['an undecryptable key', 'a secret removed after saving, even for a keyless row'])(
    'returns provider-settings-unavailable for %s without a platform fallback',
    async () => {
      stubPlatform('anthropic');
      mocks.resolveProviderCredentials.mockResolvedValue('unavailable');
      const { aiServiceFor } = await load();
      await expect(aiServiceFor(USER_ID)).resolves.toEqual({
        kind: 'provider-settings-unavailable',
      });
      expect(mocks.resolveProviderCredentials).toHaveBeenCalledOnce();
      expect(mocks.createAnthropic).not.toHaveBeenCalled();
      expect(mocks.createOpenAI).not.toHaveBeenCalled();
      expect(mocks.createMock).not.toHaveBeenCalled();
    },
  );

  it('secret unset and nothing stored returns the same cached platform service', async () => {
    stubPlatform('openai-compatible');
    const { aiServiceFor } = await load();
    const first = await aiServiceFor(USER_ID);
    const second = await aiServiceFor(USER_ID);
    if (first.kind !== 'service') throw new Error('expected the platform service');
    expect(first.source).toBe('platform');
    expect(second).toEqual({ kind: 'service', service: first.service, source: 'platform' });
    expect(onlyCall(mocks.createOpenAI)).toMatchObject({
      apiKey: OPENAI_KEY,
      baseURL: OPENAI_URL,
      model: MODEL,
    });
    expect(mocks.providerSettingsForUser).toHaveBeenCalledTimes(2);
    expect(mocks.resolveProviderCredentials).toHaveBeenCalledTimes(2);
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createMock).not.toHaveBeenCalled();
  });

  it('no configuration anywhere returns ai-unavailable without any provider factory', async () => {
    const { aiServiceFor } = await load();
    await expect(aiServiceFor(USER_ID)).resolves.toEqual({ kind: 'ai-unavailable' });
    expect(mocks.resolveProviderCredentials).toHaveBeenCalledOnce();
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createOpenAI).not.toHaveBeenCalled();
    expect(mocks.createMock).not.toHaveBeenCalled();
  });

  it('builds fresh user services per call and never caches their configuration', async () => {
    mocks.resolveProviderCredentials.mockResolvedValue({
      protocol: 'openai-compatible',
      baseUrl: USER_URL,
      model: USER_MODEL,
      apiKey: USER_KEY,
    });
    mocks.createOpenAI.mockImplementation(() => ({ ...mocks.openAIProvider }));
    const { aiServiceFor } = await load();
    const first = await aiServiceFor(USER_ID);
    const second = await aiServiceFor(USER_ID);
    if (first.kind !== 'service' || second.kind !== 'service') {
      throw new Error('expected two user services');
    }
    expect(first.source).toBe('user');
    expect(second.source).toBe('user');
    expect(first.service).not.toBe(second.service);
    expect(first.service.provider).not.toBe(second.service.provider);
    expect(mocks.providerSettingsForUser).toHaveBeenCalledTimes(2);
    expect(mocks.resolveProviderCredentials).toHaveBeenCalledTimes(2);
    expect(mocks.createOpenAI).toHaveBeenCalledTimes(2);
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
    expect(mocks.createMock).not.toHaveBeenCalled();
  });

  it('logs a user generation by source, protocol and model only', async () => {
    vi.useFakeTimers({ now: 0 });
    mocks.resolveProviderCredentials.mockResolvedValue({
      protocol: 'openai-compatible',
      baseUrl: USER_URL,
      model: USER_MODEL,
      apiKey: USER_KEY,
    });
    mocks.createOpenAI.mockReturnValue({
      streamEvents: async function* () {
        await Promise.resolve();
        yield {
          type: 'op',
          op: {
            op: 'add_children',
            parentId: 'root',
            children: [{ id: 'child', text: 'safe output' }],
          },
        } satisfies AiEvent;
      },
    });
    const { aiServiceFor } = await load();
    const result = await aiServiceFor(USER_ID);
    if (result.kind !== 'service') throw new Error('expected the user service');
    const output = await drain(
      generate(
        result.service.provider,
        generateTask(USER_TOPIC, 'root'),
        new AbortController().signal,
        {
          providerId: result.service.providerId,
          model: result.service.model,
          log: result.service.log,
          source: result.source,
        },
      ),
    );
    expect(output.error).toBeUndefined();
    expect(output.ops).toHaveLength(1);
    expect(mocks.infoLog).toHaveBeenCalledOnce();
    const fields = mocks.infoLog.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(fields).toStrictEqual({
      event: 'ai.generate',
      mode: 'generate',
      source: 'user',
      provider: 'openai-compatible',
      model: USER_MODEL,
      attempts: 1,
      ops: 1,
      durationMs: 0,
      outcome: 'done',
    });
    expect(Object.keys(fields)).toHaveLength(9);
    const serialized = JSON.stringify(fields);
    for (const secret of [USER_KEY, USER_URL, USER_TOPIC]) {
      expect(serialized).not.toContain(secret);
    }
  });
});
