import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { EnvConfigError, httpBaseUrlSchema, loadEnv } from './env';

const AI_KEYS = [
  'AI_PROVIDER',
  'AI_MODEL',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'PROVIDER_KEY_ENCRYPTION_SECRET',
] as const;

const OPENAI_COMPATIBLE = {
  AI_PROVIDER: 'openai-compatible',
  OPENAI_API_KEY: 'sk-test-openai-key',
  OPENAI_BASE_URL: 'https://api.openai.com/v1',
  AI_MODEL: 'test-model',
};

const ANTHROPIC = {
  AI_PROVIDER: 'anthropic',
  ANTHROPIC_API_KEY: 'sk-test-anthropic-key',
  AI_MODEL: 'test-model',
};

function loadError(source: Record<string, string | undefined>): string {
  try {
    loadEnv(source);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected loadEnv to throw');
}

function without(source: Record<string, string>, key: string): Record<string, string> {
  return Object.fromEntries(Object.entries(source).filter(([name]) => name !== key));
}

describe('loadEnv', () => {
  it('applies defaults when optional values are absent', () => {
    const env = loadEnv({});

    expect(env.NODE_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.DATABASE_URL).toBeUndefined();
    expectTypeOf(env.AI_DAILY_QUOTA).toEqualTypeOf<number>();
    expect(env.AI_DAILY_QUOTA).toBe(200);
  });

  it('accepts a valid database url and explicit log level', () => {
    const env = loadEnv({
      DATABASE_URL: 'postgres://app:app@localhost:5432/app_dev',
      LOG_LEVEL: 'debug',
    });

    expect(env.DATABASE_URL).toBe('postgres://app:app@localhost:5432/app_dev');
    expect(env.LOG_LEVEL).toBe('debug');
  });

  it('fails loud on an unexpected value instead of defaulting', () => {
    expect(() => loadEnv({ LOG_LEVEL: 'loud' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({ DATABASE_URL: 'not-a-url' })).toThrow(/DATABASE_URL/);
  });
});

describe('Daily AI quota', () => {
  it.each([
    ['', 200],
    ['1', 1],
    ['250', 250],
  ] as const)('loads "%s" as %i', (value, expected) => {
    expect(loadEnv({ AI_DAILY_QUOTA: value }).AI_DAILY_QUOTA).toBe(expected);
  });
});

describe('AI not configured', () => {
  it('loads an environment without AI variables', () => {
    expect(loadEnv({}).AI_PROVIDER).toBeUndefined();
  });

  it('treats an empty AI_PROVIDER as unset', () => {
    expect(loadEnv({ AI_PROVIDER: '' }).AI_PROVIDER).toBeUndefined();
  });

  it('treats every empty optional AI variable as unset', () => {
    const env = loadEnv(Object.fromEntries(AI_KEYS.map((key) => [key, ''])));

    for (const key of AI_KEYS) expect(env[key]).toBeUndefined();
  });
});

describe('Shared HTTP base URL', () => {
  it.each(['http://localhost:11434/v1', 'https://api.example.com/v1'])(
    'accepts %s without changing it',
    (value) => {
      expect(httpBaseUrlSchema.parse(value)).toBe(value);
    },
  );

  it.each(['localhost:11434/v1', 'ftp://example.com/v1'])('rejects %s', (value) => {
    expect(httpBaseUrlSchema.safeParse(value).success).toBe(false);
  });

  it('preserves URL text through the schema and environment loading', () => {
    const value = 'HTTPS://Example.COM:443/a/../v1?x=1#fragment';

    expect(httpBaseUrlSchema.parse(value)).toBe(value);
    expect(loadEnv({ ...ANTHROPIC, ANTHROPIC_BASE_URL: value }).ANTHROPIC_BASE_URL).toBe(value);
  });
});

describe('Example environment loads', () => {
  const example = parseEnv(readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'));

  it('declares optional AI variables empty, the daily quota at its default and no OLLAMA_BASE_URL', () => {
    for (const key of AI_KEYS) expect(example[key]).toBe('');
    expect(example.AI_DAILY_QUOTA).toBe('200');
    expect(example).not.toHaveProperty('OLLAMA_BASE_URL');
  });

  it('loads a verbatim copy with AI unconfigured and the encryption secret unset', () => {
    const env = loadEnv(example);

    expect(env.AI_PROVIDER).toBeUndefined();
    expect(env.PROVIDER_KEY_ENCRYPTION_SECRET).toBeUndefined();
    expect(env.AI_DAILY_QUOTA).toBe(200);
  });

  it('fails naming the key when only AI_PROVIDER=anthropic is filled in', () => {
    expect(() => loadEnv({ ...example, AI_PROVIDER: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
  });
});

describe('Provider key encryption secret', () => {
  it('loads canonical padded standard base64 of 32 bytes', () => {
    const value = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';

    expect(loadEnv({ PROVIDER_KEY_ENCRYPTION_SECRET: value }).PROVIDER_KEY_ENCRYPTION_SECRET).toBe(
      value,
    );
  });

  it('treats an empty value as unset', () => {
    expect(
      loadEnv({ PROVIDER_KEY_ENCRYPTION_SECRET: '' }).PROVIDER_KEY_ENCRYPTION_SECRET,
    ).toBeUndefined();
  });
});

describe('Malformed encryption secret', () => {
  function loadSecretError(value: string): EnvConfigError {
    try {
      loadEnv({ PROVIDER_KEY_ENCRYPTION_SECRET: value });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvConfigError);
      return error as EnvConfigError;
    }
    throw new Error('expected loadEnv to throw');
  }

  it.each([
    { case: '16 decoded bytes', value: 'AAECAwQFBgcICQoLDA0ODw==' },
    { case: 'missing padding', value: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8' },
    { case: 'non-canonical pad bits', value: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh9=' },
    { case: 'non-base64 input', value: 'not*base64*secret*value!' },
  ])('rejects $case without leaking the value', ({ value }) => {
    const error = loadSecretError(value);

    expect(error.fields).toContain('PROVIDER_KEY_ENCRYPTION_SECRET');
    expect(error.message).toContain('PROVIDER_KEY_ENCRYPTION_SECRET');
    expect(error.message).not.toContain(value);
    expect(error.fields.join('\n')).not.toContain(value);
  });
});

describe('Partially configured provider fails at load', () => {
  const required = ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'AI_MODEL'];

  it.each(required)('openai-compatible names a missing %s', (key) => {
    expect(loadError(without(OPENAI_COMPATIBLE, key))).toContain(`${key}: required`);
  });

  it.each(required)('openai-compatible names an empty %s', (key) => {
    expect(loadError({ ...OPENAI_COMPATIBLE, [key]: '' })).toContain(`${key}: required`);
  });

  it('openai-compatible names every missing variable together', () => {
    const message = loadError({ AI_PROVIDER: 'openai-compatible' });

    for (const key of required) expect(message).toContain(`${key}: required`);
  });

  it.each(['ANTHROPIC_API_KEY', 'AI_MODEL'])('anthropic names a missing %s', (key) => {
    expect(loadError(without(ANTHROPIC, key))).toContain(`${key}: required`);
  });

  it('loads a full openai-compatible configuration without Anthropic variables', () => {
    const env = loadEnv(OPENAI_COMPATIBLE);

    expect(env.AI_PROVIDER).toBe('openai-compatible');
    expect(env.OPENAI_API_KEY).toBe('sk-test-openai-key');
    expect(env.OPENAI_BASE_URL).toBe('https://api.openai.com/v1');
    expect(env.AI_MODEL).toBe('test-model');
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('loads a legacy .env copied from the previous example', () => {
    const env = loadEnv({
      NODE_ENV: 'development',
      LOG_LEVEL: 'info',
      DATABASE_URL: 'postgres://mindsprout_app:app@localhost:5432/app_dev',
      MIGRATION_DATABASE_URL: 'postgres://app:app@localhost:5432/app_dev',
      OTEL_EXPORTER_OTLP_ENDPOINT: '',
      ANTHROPIC_API_KEY: '',
      OPENAI_API_KEY: '',
      OPENAI_BASE_URL: 'https://api.openai.com/v1',
      OLLAMA_BASE_URL: 'http://localhost:11434/v1',
      PROVIDER_KEY_ENCRYPTION_SECRET: '',
    });

    expect(env.AI_PROVIDER).toBeUndefined();
  });

  it('rejects a base url without an http(s) scheme', () => {
    expect(loadError({ OPENAI_BASE_URL: 'localhost:11434/v1' })).toContain('OPENAI_BASE_URL');
  });
});

describe('Claude provider configuration', () => {
  it('loads with a key and a model, leaving the base url unset', () => {
    const env = loadEnv(ANTHROPIC);

    expect(env.AI_PROVIDER).toBe('anthropic');
    expect(env.ANTHROPIC_API_KEY).toBe('sk-test-anthropic-key');
    expect(env.AI_MODEL).toBe('test-model');
    expect(env.ANTHROPIC_BASE_URL).toBeUndefined();
  });

  it('treats an empty base url as unset', () => {
    expect(loadEnv({ ...ANTHROPIC, ANTHROPIC_BASE_URL: '' }).ANTHROPIC_BASE_URL).toBeUndefined();
  });

  it('keeps a set base url', () => {
    const env = loadEnv({ ...ANTHROPIC, ANTHROPIC_BASE_URL: 'https://www.dmxapi.cn' });

    expect(env.ANTHROPIC_BASE_URL).toBe('https://www.dmxapi.cn');
  });
});

describe('Mock refused in production', () => {
  it('throws naming AI_PROVIDER in production', () => {
    expect(loadError({ AI_PROVIDER: 'mock', NODE_ENV: 'production' })).toContain('AI_PROVIDER');
  });

  it('loads in development', () => {
    expect(loadEnv({ AI_PROVIDER: 'mock', NODE_ENV: 'development' }).AI_PROVIDER).toBe('mock');
  });
});

describe('load errors never echo input values', () => {
  it('omits an invalid AI_PROVIDER value', () => {
    const message = loadError({ AI_PROVIDER: 'leaky-provider-value' });

    expect(message).toContain('AI_PROVIDER');
    expect(message).not.toContain('leaky-provider-value');
  });

  it('omits an invalid base url', () => {
    const message = loadError({ ANTHROPIC_BASE_URL: 'leaky-host.example:8080/v1' });

    expect(message).toContain('ANTHROPIC_BASE_URL');
    expect(message).not.toContain('leaky-host.example');
  });

  it('omits the key when the model is missing', () => {
    const message = loadError({ AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk-leaky-secret' });

    expect(message).toContain('AI_MODEL');
    expect(message).not.toContain('sk-leaky-secret');
  });
});

describe('EnvConfigError', () => {
  function loadFailure(source: Record<string, string | undefined>): unknown {
    try {
      loadEnv(source);
    } catch (error) {
      return error;
    }
    throw new Error('expected loadEnv to throw');
  }

  it.each(['0', '-1', '1.5', 'ten', '1.0000000000000001'])(
    'rejects invalid daily quota %s without exposing its value',
    (value) => {
      const error = loadFailure({ AI_DAILY_QUOTA: value });
      expect(error).toBeInstanceOf(EnvConfigError);
      expect((error as EnvConfigError).fields).toEqual(['AI_DAILY_QUOTA']);
      expect((error as EnvConfigError).message).toContain('AI_DAILY_QUOTA');
      expect((error as EnvConfigError).message).not.toContain(value);
      expect(JSON.stringify(error)).not.toContain(value);
    },
  );

  it.each([
    { label: 'LF', value: '1\n', escaped: '1\\n' },
    { label: 'CR', value: '1\r', escaped: '1\\r' },
    { label: 'U+2028', value: '1\u2028', escaped: '1\\u2028' },
    { label: 'U+2029', value: '1\u2029', escaped: '1\\u2029' },
  ])('rejects daily quota ending in $label without exposing its value', ({ value, escaped }) => {
    const error = loadFailure({ AI_DAILY_QUOTA: value });
    expect(error).toBeInstanceOf(EnvConfigError);

    const configError = error as EnvConfigError;
    const serialized = JSON.stringify(configError);
    expect(configError.fields).toEqual(['AI_DAILY_QUOTA']);
    expect(configError.message).toBe(
      'Invalid environment configuration — AI_DAILY_QUOTA: must be a positive integer',
    );
    expect(configError.message).not.toContain(value);
    expect(configError.message).not.toContain(escaped);
    expect(serialized).not.toContain(value);
    expect(serialized).not.toContain(escaped);
  });

  it('names the invalid fields in issue order, once each, with the message unchanged', () => {
    const error = loadFailure({
      AI_PROVIDER: 'openai-compatible',
      OPENAI_API_KEY: 'sk-leaky-secret',
      OPENAI_BASE_URL: 'leaky-host.example:8080/v1',
      ANTHROPIC_BASE_URL: 'leaky-host.example:8080/v1',
    });

    expect(error).toBeInstanceOf(EnvConfigError);
    expect(error).toBeInstanceOf(Error);
    expect((error as EnvConfigError).name).toBe('EnvConfigError');
    expect((error as EnvConfigError).fields).toEqual([
      'ANTHROPIC_BASE_URL',
      'OPENAI_BASE_URL',
      'AI_MODEL',
    ]);
    expect((error as EnvConfigError).message).toBe(
      'Invalid environment configuration — ANTHROPIC_BASE_URL: Invalid URL; ' +
        'OPENAI_BASE_URL: Invalid URL; AI_MODEL: required when AI_PROVIDER=openai-compatible',
    );
  });

  it('lists a field once when several issues name it', () => {
    const error = new EnvConfigError([
      { path: ['AI_PROVIDER'], message: 'first' },
      { path: ['AI_MODEL'], message: 'second' },
      { path: ['AI_PROVIDER'], message: 'third' },
    ]);

    expect(error.fields).toEqual(['AI_PROVIDER', 'AI_MODEL']);
    expect(error.message).toBe(
      'Invalid environment configuration — AI_PROVIDER: first; AI_MODEL: second; AI_PROVIDER: third',
    );
  });

  it('carries no input value in its fields', () => {
    const error = loadFailure({ AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk-leaky-secret' });

    expect((error as EnvConfigError).fields).toEqual(['AI_MODEL']);
    expect(JSON.stringify(error)).not.toContain('sk-leaky-secret');
  });
});
