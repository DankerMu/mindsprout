import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '@/shared/logger';

const { registerOTelMock } = vi.hoisted(() => ({ registerOTelMock: vi.fn() }));
vi.mock('@vercel/otel', () => ({ registerOTel: registerOTelMock }));

import { register } from './instrumentation';

const VALID_ENV = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'info',
  DATABASE_URL: 'postgres://app:app@localhost:5432/app_test',
  AI_PROVIDER: 'mock',
  AI_MODEL: undefined,
  ANTHROPIC_API_KEY: undefined,
  ANTHROPIC_BASE_URL: undefined,
  OPENAI_API_KEY: undefined,
  OPENAI_BASE_URL: undefined,
};

const MISSING_ANTHROPIC_KEY = {
  ...VALID_ENV,
  AI_PROVIDER: 'anthropic',
  AI_MODEL: 'test-model',
  ANTHROPIC_BASE_URL: 'https://sk-leaky-secret.example',
};

function stubEnv(runtime: string, env: Record<string, string | undefined>): void {
  vi.stubEnv('NEXT_RUNTIME', runtime);
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

beforeEach(() => {
  vi.spyOn(logger, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  registerOTelMock.mockReset();
  vi.unstubAllEnvs();
});

describe('instrumentation.register', () => {
  it('initialises OpenTelemetry first and synchronously under the service name', async () => {
    stubEnv('nodejs', VALID_ENV);

    const pending = register();

    expect(registerOTelMock).toHaveBeenCalledExactlyOnceWith({ serviceName: 'mindsprout' });
    await pending;
  });

  it('skips the environment check outside the Node.js runtime', async () => {
    stubEnv('edge', MISSING_ANTHROPIC_KEY);

    await expect(register()).resolves.toBeUndefined();

    expect(registerOTelMock).toHaveBeenCalledExactlyOnceWith({ serviceName: 'mindsprout' });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs nothing when the environment is valid', async () => {
    stubEnv('nodejs', VALID_ENV);

    await expect(register()).resolves.toBeUndefined();

    expect(logger.error).not.toHaveBeenCalled();
  });

  it('reports an invalid environment by variable name and keeps starting', async () => {
    stubEnv('nodejs', MISSING_ANTHROPIC_KEY);

    await expect(register()).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledExactlyOnceWith({
      event: 'env.invalid',
      errorName: 'EnvConfigError',
      envFields: ['ANTHROPIC_API_KEY'],
    });
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain('sk-leaky-secret');
    expect(registerOTelMock).toHaveBeenCalledOnce();
  });
});

describe('instrumentation.register when the logger cannot be built', () => {
  afterEach(() => {
    vi.doUnmock('@/shared/logger');
    vi.resetModules();
  });

  it('keeps starting with OpenTelemetry registered', async () => {
    stubEnv('nodejs', MISSING_ANTHROPIC_KEY);
    vi.resetModules();
    vi.doMock('@/shared/logger', () => {
      throw new Error('default level:verbose must be included in custom levels');
    });
    const fresh = await import('./instrumentation');

    await expect(fresh.register()).resolves.toBeUndefined();

    expect(registerOTelMock).toHaveBeenCalledExactlyOnceWith({ serviceName: 'mindsprout' });
    expect(logger.error).not.toHaveBeenCalled();
  });
});
