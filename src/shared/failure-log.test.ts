import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from './env';
import { logFailure } from './failure-log';
import { logger } from './logger';

class StoreError extends Error {
  override readonly name = 'StoreError';
}

const SECRETS = ['sk-leaky-secret', 'body-secret', 'cookie-secret', 'leaky-host'];

function loggedEntry(): Record<string, unknown> {
  expect(logger.error).toHaveBeenCalledOnce();
  const [entry] = vi.mocked(logger.error).mock.calls[0] as unknown as [Record<string, unknown>];
  const json = JSON.stringify(entry);
  for (const secret of SECRETS) expect(json).not.toContain(secret);
  return entry;
}

function envFailure(source: Record<string, string>): unknown {
  try {
    loadEnv(source);
  } catch (error) {
    return error;
  }
  throw new Error('expected loadEnv to throw');
}

beforeEach(() => {
  vi.spyOn(logger, 'error').mockImplementation(() => undefined);
  vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('logFailure', () => {
  it('logs only the event and error name for an error carrying secrets', () => {
    const error = Object.assign(
      new Error('sk-leaky-secret body-secret', { cause: new Error('cookie-secret') }),
      { password: 'body-secret', apiKey: 'sk-leaky-secret', request: { url: 'leaky-host' } },
    );

    logFailure('account.register.failed', error);

    expect(loggedEntry()).toStrictEqual({
      event: 'account.register.failed',
      errorName: 'Error',
    });
  });

  it('logs the class name of a named error', () => {
    logFailure('account.login.failed', new StoreError('body-secret'));

    expect(loggedEntry()).toStrictEqual({
      event: 'account.login.failed',
      errorName: 'StoreError',
    });
  });

  it('adds the invalid variable names, not their values, for an invalid environment', () => {
    const error = envFailure({
      AI_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'sk-leaky-secret',
      ANTHROPIC_BASE_URL: 'leaky-host.example:8080/v1',
    });

    logFailure('env.invalid', error);

    expect(loggedEntry()).toStrictEqual({
      event: 'env.invalid',
      errorName: 'EnvConfigError',
      envFields: ['ANTHROPIC_BASE_URL', 'AI_MODEL'],
    });
  });

  it('ignores a look-alike that is not an environment error', () => {
    const error = Object.assign(new Error('x'), {
      name: 'EnvConfigError',
      fields: ['sk-leaky-secret'],
    });

    logFailure('map.put.failed', error);

    expect(loggedEntry()).toStrictEqual({ event: 'map.put.failed', errorName: 'EnvConfigError' });
  });

  it.each([
    ['sk-leaky-secret', 'string'],
    [{ password: 'body-secret' }, 'object'],
    [null, 'object'],
    [undefined, 'undefined'],
    [42, 'number'],
  ])('logs the type of a non-Error throw %j', (thrown, errorName) => {
    logFailure('ai.generate.failed', thrown);

    expect(loggedEntry()).toStrictEqual({ event: 'ai.generate.failed', errorName });
  });

  it('writes the same allow-listed entry at warn level for a recoverable failure', () => {
    logFailure('ai.chat.store.failed', new StoreError('body-secret sk-leaky-secret'), 'warn');

    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith({
      event: 'ai.chat.store.failed',
      errorName: 'StoreError',
    });
  });
});
