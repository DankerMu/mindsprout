import { describe, expect, it } from 'vitest';
import { AccountError } from './account';
import { parseProviderSettingsInput, SecretCipherError } from './provider-settings';

const VALID = {
  protocol: 'openai-compatible',
  baseUrl: 'http://localhost:11434/v1',
  model: 'qwen2.5',
} as const;
const BASE_URL_PREFIX = 'https://example.test/';
const BASE_URL_2048 = BASE_URL_PREFIX + '😀'.repeat((2048 - BASE_URL_PREFIX.length - 1) / 2) + 'a';

function expectInvalidInput(input: unknown): void {
  let error: unknown;
  try {
    parseProviderSettingsInput(input);
  } catch (caught) {
    error = caught;
  }

  expect(error).toBeInstanceOf(AccountError);
  expect(error).toMatchObject({ name: 'AccountError', code: 'invalid-input' });
  expect(error).toMatchObject({ message: 'invalid-input' });
}

describe('Provider settings input validation', () => {
  it('preserves a legal raw URL and plaintext model/key without trimming or normalisation', () => {
    const input = {
      protocol: 'openai-compatible',
      baseUrl: 'HTTPS://Example.COM:443/a/../v1',
      model: '  qwen2.5  ',
      apiKey: ' sk-test-fixture-only-e\u0301 ',
    } as const;

    expect(parseProviderSettingsInput(input)).toStrictEqual(input);
  });

  it.each([
    ['trailing space', 'https://x/v1 '],
    ['leading space', ' https://x/v1'],
    ['trailing newline', 'https://x/v1\n'],
    ['query', 'https://x/v1?a=1'],
    ['fragment', 'https://x/v1#f'],
    ['embedded NUL control character', 'https://x/v1/\u0000tail'],
  ])('rejects a base URL with %s as invalid-input', (_name, baseUrl) => {
    expectInvalidInput({ ...VALID, baseUrl });
  });

  it('accepts both protocols and the exact field bounds in UTF-16 code units', () => {
    const atBounds = {
      ...VALID,
      protocol: 'anthropic',
      baseUrl: BASE_URL_2048,
      model: '😀'.repeat(100),
      apiKey: '😀'.repeat(512),
    };

    expect(parseProviderSettingsInput(atBounds)).toStrictEqual(atBounds);
    expect(atBounds.baseUrl).toHaveLength(2048);
    expect(atBounds.model).toHaveLength(200);
    expect(atBounds.apiKey).toHaveLength(1024);
    expect(parseProviderSettingsInput({ ...VALID, model: 'm', apiKey: '' })).toStrictEqual({
      ...VALID,
      model: 'm',
      apiKey: '',
    });
  });

  it.each([1000, 10_000_000, null])('accepts a context length of %j', (contextTokens) => {
    expect(parseProviderSettingsInput({ ...VALID, contextTokens })).toStrictEqual({
      ...VALID,
      contextTokens,
    });
  });

  it.each([999, 10_000_001, 128000.5, '128000'])('rejects a context length of %j', (value) => {
    expectInvalidInput({ ...VALID, contextTokens: value });
  });

  it.each([
    ['scheme-less base URL', { ...VALID, baseUrl: 'localhost:11434/v1' }],
    ['non-http scheme', { ...VALID, baseUrl: 'ftp://llm.example.test/v1' }],
    ['base URL over 2048', { ...VALID, baseUrl: `${BASE_URL_2048}a` }],
    ['empty model', { ...VALID, model: '' }],
    ['blank model', { ...VALID, model: '   ' }],
    ['model over 200 code units', { ...VALID, model: `${'😀'.repeat(100)}m` }],
    ['key over 1024 code units', { ...VALID, apiKey: `${'😀'.repeat(512)}k` }],
    ['unknown protocol', { ...VALID, protocol: 'ollama' }],
    ['unknown field', { ...VALID, vendor: 'fixture' }],
    ['missing protocol', { baseUrl: VALID.baseUrl, model: VALID.model }],
    ['missing base URL', { protocol: VALID.protocol, model: VALID.model }],
    ['missing model', { protocol: VALID.protocol, baseUrl: VALID.baseUrl }],
    ['null key', { ...VALID, apiKey: null }],
    ['array input', []],
    ['null input', null],
  ])('rejects %s as invalid-input', (_name, input) => {
    expectInvalidInput(input);
  });
});

describe('SecretCipherError', () => {
  it('has one safe fixed discriminant and no cause', () => {
    const error = new SecretCipherError();

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('SecretCipherError');
    expect(error.code).toBe('secret-cipher-failed');
    expect(error.message).toBe('secret-cipher-failed');
    expect(error).not.toHaveProperty('cause');
  });
});
