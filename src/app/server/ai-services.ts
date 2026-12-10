import { nanoid } from 'nanoid';
import type { GenerationLog } from '@/contexts/ai/application/generate';
import type { ConnectionCheck, Provider } from '@/contexts/ai/application/provider';
import {
  createAnthropicConnectionCheck,
  createAnthropicProvider,
} from '@/contexts/ai/infrastructure/providers/anthropic';
import {
  createMockConnectionCheck,
  createMockProvider,
} from '@/contexts/ai/infrastructure/providers/mock';
import {
  createOpenAICompatibleConnectionCheck,
  createOpenAICompatibleProvider,
} from '@/contexts/ai/infrastructure/providers/openai-compatible';
import { DEFAULT_CONTEXT_TOKENS, type Env, loadEnv } from '@/shared/env';
import { logger } from '@/shared/logger';
import { providerSettingsForUser } from './account-services';

// The AI composition root (design D1): the only module that imports adapters and translates
// resolved user credentials into the same plain configuration used by the platform factories.
export interface AiService {
  provider: Provider;
  providerId: NonNullable<Env['AI_PROVIDER']>;
  model: string;
  log: GenerationLog;
  // The model's context length in tokens: AI_CONTEXT_TOKENS for the platform and the mock; for a
  // user configuration, its stored value or DEFAULT_CONTEXT_TOKENS.
  contextTokens: number;
}

export interface ProviderConfig {
  protocol: 'anthropic' | 'openai-compatible';
  baseURL?: string;
  apiKey?: string;
  model: string;
}

export type AiServiceForResult =
  | { kind: 'service'; service: AiService; source: 'platform' | 'user' }
  | { kind: 'ai-unavailable' }
  | { kind: 'provider-settings-unavailable' };

// Per-op mock pacing (design D11): slow enough for the progressive-appearance e2e to observe.
const MOCK_DELAY_MS = 150;

// The editor's node-id generator, so server ids look like client ids.
const idFactory = () => nanoid();

// The message names the variable, never a value. User resolution applies the same fail-loud rule.
function required(value: string | undefined, name: string): string {
  if (value === undefined) throw new Error(`${name} is required for the configured AI provider`);
  return value;
}

// The context length is an argument, not part of ProviderConfig: the connection probe shares that
// configuration and never needs it.
export function providerFromConfig(
  config: ProviderConfig,
  contextTokens: number,
  source: 'platform' | 'user' = 'platform',
): AiService {
  const { model } = config;
  if (config.protocol === 'anthropic') {
    const provider = createAnthropicProvider({
      apiKey: required(config.apiKey, 'ANTHROPIC_API_KEY'),
      model,
      idFactory,
      // Unset means the SDK default host; exact optional properties forbid passing `undefined`.
      ...(config.baseURL === undefined ? {} : { baseURL: config.baseURL }),
      ...(source === 'user' ? { userEndpoint: true } : {}),
    });
    return { provider, providerId: 'anthropic', model, log: logger, contextTokens };
  }
  const provider = createOpenAICompatibleProvider({
    baseURL: required(config.baseURL, 'OPENAI_BASE_URL'),
    model,
    idFactory,
    ...(config.apiKey === undefined ? {} : { apiKey: config.apiKey }),
    ...(source === 'user' ? { userEndpoint: true } : {}),
  });
  return { provider, providerId: 'openai-compatible', model, log: logger, contextTokens };
}

export function connectionCheckFor(config: ProviderConfig): ConnectionCheck {
  // The platform mock overrides even an incomplete user config and must not construct a vendor probe.
  if (loadEnv(process.env).AI_PROVIDER === 'mock') return createMockConnectionCheck();

  const { model } = config;
  if (config.protocol === 'anthropic') {
    return createAnthropicConnectionCheck({
      apiKey: required(config.apiKey, 'ANTHROPIC_API_KEY'),
      model,
      ...(config.baseURL === undefined ? {} : { baseURL: config.baseURL }),
    });
  }
  return createOpenAICompatibleConnectionCheck({
    baseURL: required(config.baseURL, 'OPENAI_BASE_URL'),
    model,
    ...(config.apiKey === undefined ? {} : { apiKey: config.apiKey }),
  });
}

// No vendor model is called, so `model` is a constant even when the owner's `.env` sets AI_MODEL.
// This cache is independent of the platform cache, which may already hold another provider. It is
// keyed on the context length, so a changed AI_CONTEXT_TOKENS composes a new mock, never a stale one.
let cachedMock: AiService | undefined;
function mockService(contextTokens: number): AiService {
  if (cachedMock?.contextTokens === contextTokens) return cachedMock;
  const provider = createMockProvider({ idFactory, delayMs: MOCK_DELAY_MS });
  cachedMock = { provider, providerId: 'mock', model: 'mock', log: logger, contextTokens };
  return cachedMock;
}

// Boxed so an unset provider (`undefined`) is cached too. Only the no-user-configuration branch
// calls this helper, with the env already parsed by `aiServiceFor`. A throw is never cached. Like
// the provider, the context length is fixed by the first composition until the module reloads.
let cachedPlatform: { service: AiService | undefined } | undefined;
function platformService(
  env: Env,
  provider: Exclude<Env['AI_PROVIDER'], 'mock'>,
): AiService | undefined {
  if (cachedPlatform) return cachedPlatform.service;
  let service: AiService | undefined;
  switch (provider) {
    case undefined:
      service = undefined;
      break;
    case 'anthropic':
      service = providerFromConfig(
        {
          protocol: 'anthropic',
          model: required(env.AI_MODEL, 'AI_MODEL'),
          ...(env.ANTHROPIC_API_KEY === undefined ? {} : { apiKey: env.ANTHROPIC_API_KEY }),
          ...(env.ANTHROPIC_BASE_URL === undefined ? {} : { baseURL: env.ANTHROPIC_BASE_URL }),
        },
        env.AI_CONTEXT_TOKENS,
      );
      break;
    case 'openai-compatible':
      service = providerFromConfig(
        {
          protocol: 'openai-compatible',
          model: required(env.AI_MODEL, 'AI_MODEL'),
          apiKey: required(env.OPENAI_API_KEY, 'OPENAI_API_KEY'),
          ...(env.OPENAI_BASE_URL === undefined ? {} : { baseURL: env.OPENAI_BASE_URL }),
        },
        env.AI_CONTEXT_TOKENS,
      );
      break;
  }
  cachedPlatform = { service };
  return service;
}

export async function aiServiceFor(userId: string): Promise<AiServiceForResult> {
  // Inspect the platform without constructing it. In particular, verification's mock never reads
  // account resources, while non-mock user resolution precedes every platform factory call.
  const env = loadEnv(process.env);
  if (env.AI_PROVIDER === 'mock') {
    return { kind: 'service', service: mockService(env.AI_CONTEXT_TOKENS), source: 'platform' };
  }

  const credentials = await providerSettingsForUser(userId).resolveProviderCredentials();
  if (credentials === 'unavailable') return { kind: 'provider-settings-unavailable' };
  if (credentials !== 'none') {
    const service = providerFromConfig(
      {
        protocol: credentials.protocol,
        baseURL: credentials.baseUrl,
        model: credentials.model,
        ...(credentials.apiKey === undefined ? {} : { apiKey: credentials.apiKey }),
      },
      // A user configuration never reads AI_CONTEXT_TOKENS (ai-context-budget spec).
      credentials.contextTokens ?? DEFAULT_CONTEXT_TOKENS,
      'user',
    );
    // User services and their plaintext configuration are deliberately not cached.
    return { kind: 'service', service, source: 'user' };
  }

  const service = platformService(env, env.AI_PROVIDER);
  return service === undefined
    ? { kind: 'ai-unavailable' }
    : { kind: 'service', service, source: 'platform' };
}
