import { nanoid } from 'nanoid';
import type { GenerationLog } from '@/contexts/ai/application/generate';
import type { MaterialTask } from '@/contexts/ai/application/import-prompt';
import type { AiTask, ConnectionCheck, Provider } from '@/contexts/ai/application/provider';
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
import { materialConsent } from './material-consent';
import { providerSettingsForUser } from './account-services';

// The AI composition root (design D1): the only module that imports adapters and translates
// resolved user credentials into the same plain configuration used by the platform factories.
export interface AiService<Task = AiTask> {
  provider: Provider<Task>;
  providerId: NonNullable<Env['AI_PROVIDER']>;
  model: string;
  log: GenerationLog;
  // The model's context length in tokens: AI_CONTEXT_TOKENS for the platform and the mock; for a
  // user configuration, its stored value or DEFAULT_CONTEXT_TOKENS.
  contextTokens: number;
}

type MaterialService = AiService<AiTask | MaterialTask>;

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
): MaterialService {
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
let cachedMock: MaterialService | undefined;
function mockService(contextTokens: number): MaterialService {
  if (cachedMock?.contextTokens === contextTokens) return cachedMock;
  const provider = createMockProvider({ idFactory, delayMs: MOCK_DELAY_MS });
  cachedMock = { provider, providerId: 'mock', model: 'mock', log: logger, contextTokens };
  return cachedMock;
}

// Ordinary requests retain the first platform composition, including an unset
// provider. Material plans must re-resolve the effective endpoint and key each time.
let cachedPlatform: AiServiceForResult | undefined;

function platformConfig(env: Env, provider: 'anthropic' | 'openai-compatible'): ProviderConfig {
  const model = required(env.AI_MODEL, 'AI_MODEL');
  if (provider === 'anthropic')
    return {
      protocol: provider,
      model,
      apiKey: required(env.ANTHROPIC_API_KEY, 'ANTHROPIC_API_KEY'),
      ...(env.ANTHROPIC_BASE_URL === undefined ? {} : { baseURL: env.ANTHROPIC_BASE_URL }),
    };
  return {
    protocol: provider,
    model,
    apiKey: required(env.OPENAI_API_KEY, 'OPENAI_API_KEY'),
    baseURL: required(env.OPENAI_BASE_URL, 'OPENAI_BASE_URL'),
  };
}

interface MaterialSession {
  sessionToken: string;
}
type MaterialResolution =
  | Exclude<AiServiceForResult, { kind: 'service' }>
  | {
      kind: 'service';
      source: 'platform' | 'user';
      service: MaterialService;
      consent: ReturnType<typeof materialConsent>;
    };

export function aiServiceFor(userId: string, session: MaterialSession): Promise<MaterialResolution>;
export function aiServiceFor(userId: string): Promise<AiServiceForResult>;
export async function aiServiceFor(
  userId: string,
  session?: MaterialSession,
): Promise<AiServiceForResult | MaterialResolution> {
  function select(
    config: ProviderConfig | undefined,
    contextTokens: number,
    source: 'platform' | 'user',
  ) {
    // Pin the SDK default explicitly for material so disclosure and transport share one URL.
    if (session && config?.protocol === 'anthropic') config.baseURL ??= 'https://api.anthropic.com';
    const service = config
      ? providerFromConfig(config, contextTokens, source)
      : mockService(contextTokens);
    const selected = { kind: 'service', service, source } as const;
    if (!session) return selected;
    const selection = config
      ? {
          kind: source,
          model: config.model,
          protocol: config.protocol,
          endpoint: required(config.baseURL, 'baseURL'),
          apiKey: config.apiKey,
        }
      : { kind: 'mock' as const, model: service.model };
    return {
      ...selected,
      consent: materialConsent(userId, session.sessionToken, selection, contextTokens),
    };
  }

  const env = loadEnv(process.env);
  if (env.AI_PROVIDER === 'mock') return select(undefined, env.AI_CONTEXT_TOKENS, 'platform');
  const credentials = await providerSettingsForUser(userId).resolveProviderCredentials();
  if (credentials === 'unavailable') return { kind: 'provider-settings-unavailable' };
  if (credentials !== 'none')
    return select(
      {
        protocol: credentials.protocol,
        baseURL: credentials.baseUrl,
        model: credentials.model,
        ...(credentials.apiKey === undefined ? {} : { apiKey: credentials.apiKey }),
      },
      credentials.contextTokens ?? DEFAULT_CONTEXT_TOKENS,
      'user',
    );

  if (!session && cachedPlatform) return { ...cachedPlatform };
  const resolved =
    env.AI_PROVIDER === undefined
      ? ({ kind: 'ai-unavailable' } as const)
      : select(platformConfig(env, env.AI_PROVIDER), env.AI_CONTEXT_TOKENS, 'platform');
  if (!session) cachedPlatform = { ...resolved };
  return resolved;
}
