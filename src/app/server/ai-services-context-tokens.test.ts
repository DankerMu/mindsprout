import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiServiceForResult } from './ai-services';

// The context length each resolved service carries (ai-context-budget "The context length is
// configured with the model"), and the explicit providerFromConfig arguments that carry it. Vendor
// factories return opaque sentinels; the real mock provider is used, as it never calls a network.
const mocks = vi.hoisted(() => ({
  anthropicProvider: { streamEvents: () => [] },
  openAIProvider: { streamEvents: () => [] },
  createAnthropic: vi.fn(),
  createOpenAI: vi.fn(),
  resolveProviderCredentials: vi.fn(),
}));
vi.mock('@/contexts/ai/infrastructure/providers/anthropic', () => ({
  createAnthropicProvider: mocks.createAnthropic,
  createAnthropicConnectionCheck: vi.fn(),
}));
vi.mock('@/contexts/ai/infrastructure/providers/openai-compatible', () => ({
  createOpenAICompatibleProvider: mocks.createOpenAI,
  createOpenAICompatibleConnectionCheck: vi.fn(),
}));
vi.mock('@/app/server/account-services', () => ({
  providerSettingsForUser: () => ({ resolveProviderCredentials: mocks.resolveProviderCredentials }),
}));

const USER_ID = 'fixture-user-id';
const USER_URL = 'https://user-gateway.example.invalid/v1';
const USER_MODEL = 'fixture-user-model';
const USER_KEY = 'fixture-user-key';

// Every platform variable set, so the platform under test is complete whichever provider it is.
function stubPlatform(provider: string, contextTokens = ''): void {
  const env: Record<string, string> = {
    NODE_ENV: 'test',
    AI_PROVIDER: provider,
    AI_MODEL: 'fixture-model',
    ANTHROPIC_API_KEY: 'fixture-anthropic-key',
    ANTHROPIC_BASE_URL: '',
    OPENAI_API_KEY: 'fixture-openai-key',
    OPENAI_BASE_URL: 'https://openai-gateway.example.invalid/v1',
    PROVIDER_KEY_ENCRYPTION_SECRET: '',
    AI_CONTEXT_TOKENS: contextTokens,
  };
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

function contextTokensOf(result: AiServiceForResult, source: 'platform' | 'user'): number {
  if (result.kind !== 'service') throw new Error(`expected a service, got ${result.kind}`);
  expect(result.source).toBe(source);
  return result.service.contextTokens;
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.createAnthropic.mockReturnValue(mocks.anthropicProvider);
  mocks.createOpenAI.mockReturnValue(mocks.openAIProvider);
  mocks.resolveProviderCredentials.mockResolvedValue('none');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('aiServiceFor context length', () => {
  it.each(['mock', 'anthropic', 'openai-compatible'])(
    'gives the %s platform 500000 when AI_CONTEXT_TOKENS is unset',
    async (provider) => {
      stubPlatform(provider);
      const { aiServiceFor } = await import('./ai-services');
      expect(contextTokensOf(await aiServiceFor(USER_ID), 'platform')).toBe(500_000);
    },
  );

  it.each(['mock', 'anthropic', 'openai-compatible'])(
    'gives the %s platform the AI_CONTEXT_TOKENS value',
    async (provider) => {
      stubPlatform(provider, '200000');
      const { aiServiceFor } = await import('./ai-services');
      expect(contextTokensOf(await aiServiceFor(USER_ID), 'platform')).toBe(200_000);
    },
  );

  it('never serves the mock from a cache built for another value', async () => {
    stubPlatform('mock', '200000');
    const { aiServiceFor } = await import('./ai-services');
    const first = await aiServiceFor(USER_ID);
    expect(contextTokensOf(first, 'platform')).toBe(200_000);
    expect(await aiServiceFor(USER_ID)).toEqual(first);
    vi.stubEnv('AI_CONTEXT_TOKENS', '300000');
    expect(contextTokensOf(await aiServiceFor(USER_ID), 'platform')).toBe(300_000);
  });

  it.each([
    ['its stored context length', { contextTokens: 128_000 }, 128_000],
    ['500000 without a stored context length', {}, 500_000],
  ])('gives a user service %s whatever AI_CONTEXT_TOKENS is', async (_label, stored, expected) => {
    stubPlatform('anthropic', '200000');
    mocks.resolveProviderCredentials.mockResolvedValue({
      protocol: 'openai-compatible',
      baseUrl: USER_URL,
      model: USER_MODEL,
      apiKey: USER_KEY,
      ...stored,
    });
    const { aiServiceFor } = await import('./ai-services');
    expect(contextTokensOf(await aiServiceFor(USER_ID), 'user')).toBe(expected);
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
  });
});

describe('providerFromConfig', () => {
  it('fails loud for an Anthropic user configuration without a key, without echoing values', async () => {
    const { providerFromConfig } = await import('./ai-services');
    const build = () =>
      providerFromConfig({ protocol: 'anthropic', baseURL: USER_URL, model: USER_MODEL }, 500_000);
    expect(build).toThrow(/^ANTHROPIC_API_KEY is required for the configured AI provider$/);
    expect(mocks.createAnthropic).not.toHaveBeenCalled();
  });

  it('enables user transport for an Anthropic user configuration only', async () => {
    const { providerFromConfig } = await import('./ai-services');
    const config = { baseURL: USER_URL, model: USER_MODEL, apiKey: USER_KEY };
    providerFromConfig({ protocol: 'anthropic', ...config }, 500_000, 'user');
    providerFromConfig({ protocol: 'anthropic', ...config }, 500_000);
    expect(mocks.createAnthropic).toHaveBeenCalledTimes(2);
    expect(mocks.createAnthropic.mock.calls[0]?.[0]).toMatchObject({
      ...config,
      userEndpoint: true,
    });
    expect(mocks.createAnthropic.mock.calls[1]?.[0]).not.toHaveProperty('userEndpoint');
  });

  it.each(['anthropic', 'openai-compatible'] as const)(
    'carries the given context length on a %s service',
    async (protocol) => {
      const { providerFromConfig } = await import('./ai-services');
      const config = { protocol, baseURL: USER_URL, model: USER_MODEL, apiKey: USER_KEY };
      expect(providerFromConfig(config, 123_456).contextTokens).toBe(123_456);
    },
  );
});
