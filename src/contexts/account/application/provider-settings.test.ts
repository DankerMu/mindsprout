import { describe, expect, it } from 'vitest';
import { AccountError } from '../domain/account';
import {
  SecretCipherError,
  type ProviderSettings,
  type ProviderSettingsRepository,
  type SecretCipher,
} from '../domain/provider-settings';
import {
  clearProviderSettings,
  getProviderSettings,
  resolveProviderCredentials,
  resolveTestConfig,
  saveProviderSettings,
} from './provider-settings';

function expectNoMutation(
  settings: InMemoryProviderSettings,
  before: ProviderSettings | undefined,
) {
  expect(settings.record).toStrictEqual(before);
  expect(settings.saves).toEqual([]);
  expect(settings.clearCalls).toBe(0);
}

describe('resolveProviderCredentials', () => {
  it('returns none without a cipher when no configuration is stored', async () => {
    const settings = new InMemoryProviderSettings(undefined);

    await expect(resolveProviderCredentials(OWNER, { settings })).resolves.toBe('none');
    expect(settings.getCalls).toBe(1);
    expectNoMutation(settings, undefined);
  });

  it.each([
    ['keyed', KEYED_OPENAI],
    ['keyless', { ...OPENAI, encryptedKey: null }],
  ])('returns unavailable for a %s row without a cipher', async (_kind, stored) => {
    const settings = new InMemoryProviderSettings({ ...stored });

    await expect(resolveProviderCredentials(OWNER, { settings })).resolves.toBe('unavailable');
    expectNoMutation(settings, stored);
  });

  it('returns a keyless configuration without decrypting', async () => {
    const stored = { ...OPENAI, encryptedKey: null };
    const settings = new InMemoryProviderSettings(stored);
    const cipher = new FixtureCipher();

    const resolved = await resolveProviderCredentials(OWNER, { settings, cipher });

    expect(resolved).toStrictEqual(OPENAI);
    expect(resolved).not.toHaveProperty('apiKey');
    expect(resolved).not.toHaveProperty('encryptedKey');
    expectWithoutSecrets(resolved, [STORED_CIPHERTEXT]);
    expect(cipher.decryptions).toEqual([]);
    expect(cipher.encryptions).toEqual([]);
    expectNoMutation(settings, stored);
  });

  it('decrypts the exact ciphertext and user id afresh on every call', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();

    const first = await resolveProviderCredentials(OWNER, { settings, cipher });
    cipher.decryptResult = 'sk-test-fixture-only-second';
    const second = await resolveProviderCredentials(OWNER, { settings, cipher });

    expect(first).toStrictEqual({ ...OPENAI, apiKey: PLAINTEXT });
    expect(second).toStrictEqual({ ...OPENAI, apiKey: 'sk-test-fixture-only-second' });
    expect(cipher.decryptions).toStrictEqual([
      { stored: STORED_CIPHERTEXT, userId: OWNER },
      { stored: STORED_CIPHERTEXT, userId: OWNER },
    ]);
    expectWithoutSecrets([first, second], [STORED_CIPHERTEXT]);
    expect(cipher.encryptions).toEqual([]);
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it('returns unavailable only for a selected key SecretCipherError', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();
    cipher.decryptError = new SecretCipherError();

    await expect(resolveProviderCredentials(OWNER, { settings, cipher })).resolves.toBe(
      'unavailable',
    );
    expect(cipher.decryptions).toStrictEqual([{ stored: STORED_CIPHERTEXT, userId: OWNER }]);
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it('propagates an unexpected cipher error as the same object', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();
    const failure = new Error('fixture unexpected cipher failure');
    cipher.decryptError = failure;

    await expect(resolveProviderCredentials(OWNER, { settings, cipher })).rejects.toBe(failure);
    expect(cipher.decryptions).toStrictEqual([{ stored: STORED_CIPHERTEXT, userId: OWNER }]);
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it('propagates an unexpected repository error as the same object without decrypting', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();
    const failure = new Error('fixture unexpected repository failure');
    settings.getError = failure;

    await expect(resolveProviderCredentials(OWNER, { settings, cipher })).rejects.toBe(failure);
    expect(settings.getCalls).toBe(1);
    expect(cipher.decryptions).toEqual([]);
    expectNoMutation(settings, KEYED_OPENAI);
  });
});

const OWNER = 'user-fixture';
const PLAINTEXT = 'sk-test-fixture-only-密钥-🔐';
const STORED_CIPHERTEXT = 'aes-256-gcm$fixture$stored$ciphertext';
const OPENAI = {
  protocol: 'openai-compatible',
  baseUrl: 'http://localhost:11434/v1',
  model: 'qwen2.5',
} as const;
const ANTHROPIC = {
  protocol: 'anthropic',
  baseUrl: 'https://api.example.test',
  model: 'claude-fixture',
} as const;
const KEYED_OPENAI: ProviderSettings = { ...OPENAI, encryptedKey: STORED_CIPHERTEXT };
const KEYED_ANTHROPIC: ProviderSettings = { ...ANTHROPIC, encryptedKey: STORED_CIPHERTEXT };

class InMemoryProviderSettings implements ProviderSettingsRepository {
  readonly saves: ProviderSettings[] = [];
  clearCalls = 0;
  getCalls = 0;
  getError: Error | undefined;

  constructor(public record: ProviderSettings | undefined) {}

  get(): Promise<ProviderSettings | undefined> {
    this.getCalls += 1;
    if (this.getError !== undefined) return Promise.reject(this.getError);
    return Promise.resolve(this.record === undefined ? undefined : { ...this.record });
  }

  save(
    mutation: (current: ProviderSettings | undefined) => ProviderSettings,
  ): Promise<ProviderSettings> {
    const settings = mutation(this.record === undefined ? undefined : { ...this.record });
    const saved = { ...settings };
    this.saves.push({ ...saved });
    this.record = saved;
    return Promise.resolve({ ...saved });
  }

  clear(): Promise<void> {
    this.clearCalls += 1;
    this.record = undefined;
    return Promise.resolve();
  }
}

// ES2022 lacks Promise.withResolvers.
function deferred() {
  const box: { resolve?: () => void } = {};
  const promise = new Promise<void>((resolve) => {
    box.resolve = resolve;
  });
  return { promise, release: () => box.resolve?.() };
}

class DeferredProviderSettings extends InMemoryProviderSettings {
  private readonly entered = deferred();
  private readonly released = deferred();
  private saveCalls = 0;

  get saveStarted(): Promise<void> {
    return this.entered.promise;
  }

  releaseSave(): void {
    this.released.release();
  }

  override async save(
    mutation: (current: ProviderSettings | undefined) => ProviderSettings,
  ): Promise<ProviderSettings> {
    const defer = this.saveCalls === 0;
    this.saveCalls += 1;
    if (defer) {
      this.entered.release();
      await this.released.promise;
    }
    return super.save(mutation);
  }
}

class FixtureCipher implements SecretCipher {
  readonly encryptions: { plaintext: string; userId: string }[] = [];
  readonly decryptions: { stored: string; userId: string }[] = [];
  decryptResult = PLAINTEXT;
  decryptError: Error | undefined;

  encrypt(plaintext: string, userId: string): string {
    this.encryptions.push({ plaintext, userId });
    return `aes-256-gcm$fixture$${String(this.encryptions.length)}$ciphertext`;
  }

  decrypt(stored: string, userId: string): string {
    this.decryptions.push({ stored, userId });
    if (this.decryptError !== undefined) throw this.decryptError;
    return this.decryptResult;
  }
}

function expectWithoutSecrets(
  value: unknown,
  secrets: readonly string[],
  seen = new Set<object>(),
): void {
  if (typeof value === 'string') {
    for (const secret of secrets) expect(value.includes(secret)).toBe(false);
    return;
  }
  if (typeof value !== 'object' || value === null || seen.has(value)) return;
  seen.add(value);
  for (const key of Reflect.ownKeys(value)) {
    expectWithoutSecrets(key, secrets, seen);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && 'value' in descriptor) {
      expectWithoutSecrets(descriptor.value, secrets, seen);
    }
  }
}

async function expectRejectedWithoutMutation(
  input: unknown,
  stored: ProviderSettings | null = KEYED_ANTHROPIC,
) {
  const settings = new InMemoryProviderSettings(stored === null ? undefined : { ...stored });
  const cipher = new FixtureCipher();
  const before = structuredClone(settings.record);

  const error: unknown = await saveProviderSettings(OWNER, input, { settings, cipher }).catch(
    (caught: unknown) => caught,
  );

  expect(error).toBeInstanceOf(AccountError);
  expect(error).toMatchObject({ code: 'invalid-input', message: 'invalid-input' });
  expectWithoutSecrets(error, [PLAINTEXT, STORED_CIPHERTEXT]);
  expect(settings.record).toStrictEqual(before);
  expect(settings.saves).toEqual([]);
  expect(settings.clearCalls).toBe(0);
  expect(cipher.encryptions).toEqual([]);
}

describe('saveProviderSettings key selection', () => {
  it.each([{ apiKey: '' }, {}])(
    'saves an Ollama-style configuration when the key is $apiKey',
    async (key) => {
      const settings = new InMemoryProviderSettings(undefined);
      const cipher = new FixtureCipher();

      await saveProviderSettings(OWNER, { ...OPENAI, ...key }, { settings, cipher });

      expect(settings.record).toStrictEqual({ ...OPENAI, encryptedKey: null });
      expect(cipher.encryptions).toEqual([]);
    },
  );

  it.each([{ apiKey: '' }, {}])('rejects Anthropic without a key: $apiKey', async (key) => {
    await expectRejectedWithoutMutation({ ...ANTHROPIC, ...key }, null);
  });

  it('keeps a stored Anthropic key for the same endpoint with a blank key', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_ANTHROPIC });
    const cipher = new FixtureCipher();

    await saveProviderSettings(
      OWNER,
      { ...ANTHROPIC, model: 'claude-next', apiKey: '' },
      { settings, cipher },
    );

    expect(settings.record).toStrictEqual({ ...KEYED_ANTHROPIC, model: 'claude-next' });
    expect(cipher.encryptions).toEqual([]);
  });

  it('encrypts a non-empty replacement key and persists only ciphertext', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();

    await saveProviderSettings(OWNER, { ...OPENAI, apiKey: PLAINTEXT }, { settings, cipher });

    expect(cipher.encryptions).toStrictEqual([{ plaintext: PLAINTEXT, userId: OWNER }]);
    expect(settings.record).toStrictEqual({
      ...OPENAI,
      encryptedKey: 'aes-256-gcm$fixture$1$ciphertext',
    });
    expectWithoutSecrets(settings.saves, [PLAINTEXT]);
  });

  it.each([{ apiKey: '' }, {}])(
    'keeps the stored ciphertext for a model-only change: $apiKey',
    async (key) => {
      const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
      const cipher = new FixtureCipher();

      await saveProviderSettings(
        OWNER,
        { ...OPENAI, model: 'qwen3', ...key },
        { settings, cipher },
      );

      expect(settings.record).toStrictEqual({ ...KEYED_OPENAI, model: 'qwen3' });
      expect(cipher.encryptions).toEqual([]);
    },
  );

  it('drops the old key when the base URL changes without a key', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();

    await saveProviderSettings(
      OWNER,
      { ...OPENAI, baseUrl: 'http://localhost:11435/v1' },
      { settings, cipher },
    );

    expect(settings.record).toStrictEqual({
      ...OPENAI,
      baseUrl: 'http://localhost:11435/v1',
      encryptedKey: null,
    });
    expect(cipher.encryptions).toEqual([]);
  });

  it('drops the old key when only the protocol changes without a key', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_ANTHROPIC });
    const cipher = new FixtureCipher();

    await saveProviderSettings(
      OWNER,
      { ...ANTHROPIC, protocol: 'openai-compatible' },
      { settings, cipher },
    );

    expect(settings.record).toStrictEqual({
      ...ANTHROPIC,
      protocol: 'openai-compatible',
      encryptedKey: null,
    });
    expect(cipher.encryptions).toEqual([]);
  });

  it('leaves an Anthropic record and save calls untouched after a keyless endpoint change', async () => {
    await expectRejectedWithoutMutation({ ...ANTHROPIC, baseUrl: 'https://other.example.test' });
  });

  it('rejects a raw endpoint that differs from the stored URL only by trailing whitespace', async () => {
    await expectRejectedWithoutMutation({
      ...ANTHROPIC,
      baseUrl: 'https://api.example.test ',
      apiKey: '',
    });
  });

  it('saves exact UTF-16 bounds without normalising any field', async () => {
    const prefix = 'https://example.test/';
    const input = {
      ...OPENAI,
      baseUrl: `${prefix}${'😀'.repeat((2048 - prefix.length - 1) / 2)}a`,
      model: '😀'.repeat(100),
      apiKey: '🔑'.repeat(512),
    };
    const settings = new InMemoryProviderSettings(undefined);
    const cipher = new FixtureCipher();

    await saveProviderSettings(OWNER, input, { settings, cipher });

    expect(input.baseUrl).toHaveLength(2048);
    expect(settings.record).toStrictEqual({
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      model: input.model,
      encryptedKey: 'aes-256-gcm$fixture$1$ciphertext',
    });
    expect(settings.record).not.toHaveProperty('apiKey');
    expectWithoutSecrets(settings.saves, [input.apiKey]);
  });
});

describe('saveProviderSettings concurrent saves', () => {
  it('recomputes a model-only save after an endpoint change completes first', async () => {
    const settings = new DeferredProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();
    const pending = saveProviderSettings(
      OWNER,
      { ...OPENAI, model: 'qwen-model-only', apiKey: '' },
      { settings, cipher },
    );
    await settings.saveStarted;

    const endpointDrop = await saveProviderSettings(
      OWNER,
      {
        ...OPENAI,
        baseUrl: 'http://localhost:11435/v1',
        model: 'qwen-endpoint-drop',
        apiKey: '',
      },
      { settings, cipher },
    );
    settings.releaseSave();

    expect(endpointDrop).toStrictEqual({
      ...OPENAI,
      baseUrl: 'http://localhost:11435/v1',
      model: 'qwen-endpoint-drop',
      hasKey: false,
      contextTokens: null,
    });
    await expect(pending).resolves.toStrictEqual({
      ...OPENAI,
      model: 'qwen-model-only',
      hasKey: false,
      contextTokens: null,
    });
    expect(settings.record).toStrictEqual({
      ...OPENAI,
      model: 'qwen-model-only',
      encryptedKey: null,
    });
    expect(settings.saves).toStrictEqual([
      {
        ...OPENAI,
        baseUrl: 'http://localhost:11435/v1',
        model: 'qwen-endpoint-drop',
        encryptedKey: null,
      },
      { ...OPENAI, model: 'qwen-model-only', encryptedKey: null },
    ]);
    expect(cipher.encryptions).toEqual([]);
    expectWithoutSecrets([endpointDrop, settings.record, settings.saves], [STORED_CIPHERTEXT]);
  });

  it('rejects a pending keyless Anthropic save after a clear completes first', async () => {
    const settings = new DeferredProviderSettings({ ...KEYED_ANTHROPIC });
    const cipher = new FixtureCipher();
    const pending = saveProviderSettings(
      OWNER,
      { ...ANTHROPIC, model: 'claude-next', apiKey: '' },
      { settings, cipher },
    );
    const outcome = pending.catch((caught: unknown) => caught);
    await settings.saveStarted;

    await clearProviderSettings(settings);
    settings.releaseSave();

    const error = await outcome;
    expect(error).toBeInstanceOf(AccountError);
    expect(error).toMatchObject({ code: 'invalid-input', message: 'invalid-input' });
    expect(settings.record).toBeUndefined();
    expect(settings.saves).toEqual([]);
    expect(settings.clearCalls).toBe(1);
    expect(cipher.encryptions).toEqual([]);
    expect(await getProviderSettings(settings)).toBeNull();
  });

  it('retains a replacement ciphertext written while a blank-key save is pending', async () => {
    const settings = new DeferredProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();
    const pending = saveProviderSettings(
      OWNER,
      { ...OPENAI, model: 'qwen-retain', apiKey: '' },
      { settings, cipher },
    );
    await settings.saveStarted;

    const replacement = await saveProviderSettings(
      OWNER,
      { ...OPENAI, model: 'qwen-replacement', apiKey: PLAINTEXT },
      { settings, cipher },
    );
    settings.releaseSave();

    expect(replacement).toStrictEqual({
      ...OPENAI,
      model: 'qwen-replacement',
      hasKey: true,
      contextTokens: null,
    });
    await expect(pending).resolves.toStrictEqual({
      ...OPENAI,
      model: 'qwen-retain',
      hasKey: true,
      contextTokens: null,
    });
    const replacementCiphertext = 'aes-256-gcm$fixture$1$ciphertext';
    expect(settings.record).toStrictEqual({
      ...OPENAI,
      model: 'qwen-retain',
      encryptedKey: replacementCiphertext,
    });
    expect(settings.saves).toStrictEqual([
      { ...OPENAI, model: 'qwen-replacement', encryptedKey: replacementCiphertext },
      { ...OPENAI, model: 'qwen-retain', encryptedKey: replacementCiphertext },
    ]);
    expect(cipher.encryptions).toStrictEqual([{ plaintext: PLAINTEXT, userId: OWNER }]);
    expectWithoutSecrets(settings.saves, [PLAINTEXT, STORED_CIPHERTEXT]);
  });

  it('retains a keyed empty-start save when a blank-key model save was pending', async () => {
    const settings = new DeferredProviderSettings(undefined);
    const cipher = new FixtureCipher();
    const pending = saveProviderSettings(
      OWNER,
      { ...OPENAI, model: 'qwen-model-b', apiKey: '' },
      { settings, cipher },
    );
    await settings.saveStarted;

    const replacement = await saveProviderSettings(
      OWNER,
      { ...OPENAI, model: 'qwen-model-a', apiKey: PLAINTEXT },
      { settings, cipher },
    );
    settings.releaseSave();

    expect(replacement).toStrictEqual({
      ...OPENAI,
      model: 'qwen-model-a',
      hasKey: true,
      contextTokens: null,
    });
    await expect(pending).resolves.toStrictEqual({
      ...OPENAI,
      model: 'qwen-model-b',
      hasKey: true,
      contextTokens: null,
    });
    const replacementCiphertext = 'aes-256-gcm$fixture$1$ciphertext';
    expect(settings.record).toStrictEqual({
      ...OPENAI,
      model: 'qwen-model-b',
      encryptedKey: replacementCiphertext,
    });
    expect(settings.saves).toStrictEqual([
      { ...OPENAI, model: 'qwen-model-a', encryptedKey: replacementCiphertext },
      { ...OPENAI, model: 'qwen-model-b', encryptedKey: replacementCiphertext },
    ]);
    expect(cipher.encryptions).toStrictEqual([{ plaintext: PLAINTEXT, userId: OWNER }]);
    expectWithoutSecrets(settings.saves, [PLAINTEXT]);
  });
});

describe('saveProviderSettings validation rollback', () => {
  it.each([
    ['scheme-less base URL', { ...OPENAI, baseUrl: 'localhost:11434/v1' }],
    ['non-http scheme', { ...OPENAI, baseUrl: 'ftp://llm.example.test/v1' }],
    ['base URL trailing space', { ...OPENAI, baseUrl: 'https://x/v1 ' }],
    ['base URL leading space', { ...OPENAI, baseUrl: ' https://x/v1' }],
    ['base URL trailing newline', { ...OPENAI, baseUrl: 'https://x/v1\n' }],
    ['base URL query', { ...OPENAI, baseUrl: 'https://x/v1?a=1' }],
    ['base URL fragment', { ...OPENAI, baseUrl: 'https://x/v1#f' }],
    ['base URL embedded control', { ...OPENAI, baseUrl: 'https://x/v1/\u0000tail' }],
    ['blank model', { ...OPENAI, model: '   ' }],
    ['base URL over 2048', { ...OPENAI, baseUrl: `https://example.test/${'a'.repeat(2048)}` }],
    ['model over 200', { ...OPENAI, model: 'm'.repeat(201) }],
    ['key over 1024', { ...OPENAI, apiKey: 'k'.repeat(1025) }],
    ['unknown protocol', { ...OPENAI, protocol: 'ollama' }],
    ['unknown field', { ...OPENAI, apiKey: PLAINTEXT, extra: STORED_CIPHERTEXT }],
    ['missing protocol', { baseUrl: OPENAI.baseUrl, model: OPENAI.model }],
    ['missing base URL', { protocol: OPENAI.protocol, model: OPENAI.model }],
    ['missing model', { protocol: OPENAI.protocol, baseUrl: OPENAI.baseUrl }],
  ])('rejects %s without any mutation', async (_name, input) => {
    await expectRejectedWithoutMutation(input);
  });
});

describe('Provider settings public views', () => {
  it('returns null when no configuration is stored', async () => {
    const settings = new InMemoryProviderSettings(undefined);

    expect(await getProviderSettings(settings)).toBeNull();
  });

  it('returns only hasKey after saving and reading a keyed configuration', async () => {
    const settings = new InMemoryProviderSettings(undefined);
    const cipher = new FixtureCipher();

    const saved = await saveProviderSettings(
      OWNER,
      { ...OPENAI, apiKey: PLAINTEXT },
      { settings, cipher },
    );
    const read = await getProviderSettings(settings);
    const expected = { ...OPENAI, hasKey: true, contextTokens: null };

    expect(saved).toStrictEqual(expected);
    expect(read).toStrictEqual(expected);
    expectWithoutSecrets(
      [saved, read],
      [PLAINTEXT, STORED_CIPHERTEXT, 'aes-256-gcm$fixture$1$ciphertext'],
    );
    expect(saved).not.toHaveProperty('apiKey');
    expect(saved).not.toHaveProperty('encryptedKey');
  });

  it('returns only hasKey false after saving a keyless configuration', async () => {
    const settings = new InMemoryProviderSettings(undefined);
    const cipher = new FixtureCipher();

    const saved = await saveProviderSettings(OWNER, OPENAI, { settings, cipher });

    expect(saved).toStrictEqual({ ...OPENAI, hasKey: false, contextTokens: null });
    expectWithoutSecrets(saved, [PLAINTEXT, STORED_CIPHERTEXT]);
  });

  it('clears twice idempotently and reads null afterwards', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });

    await clearProviderSettings(settings);
    await clearProviderSettings(settings);

    expect(settings.clearCalls).toBe(2);
    expect(settings.record).toBeUndefined();
    expect(await getProviderSettings(settings)).toBeNull();
  });
});

describe('resolveTestConfig', () => {
  it.each([{ apiKey: '' }, {}])(
    'decrypts the stored key for the same endpoint with key $apiKey',
    async (key) => {
      const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
      const cipher = new FixtureCipher();
      const input = { ...OPENAI, model: '  qwen test fixture  ', ...key };

      const resolved = await resolveTestConfig(OWNER, input, { settings, cipher });

      expect(resolved).toStrictEqual({
        ...OPENAI,
        model: '  qwen test fixture  ',
        apiKey: PLAINTEXT,
      });
      expect(cipher.decryptions).toStrictEqual([{ stored: STORED_CIPHERTEXT, userId: OWNER }]);
      expectWithoutSecrets(resolved, [STORED_CIPHERTEXT]);
      expect(cipher.encryptions).toEqual([]);
      expectNoMutation(settings, KEYED_OPENAI);
    },
  );

  it.each([{ apiKey: '' }, {}])(
    'omits the key for a changed endpoint with key $apiKey without decrypting',
    async (key) => {
      const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
      const cipher = new FixtureCipher();
      const input = { ...OPENAI, baseUrl: 'http://localhost:11435/v1', ...key };

      const resolved = await resolveTestConfig(OWNER, input, { settings, cipher });

      expect(resolved).toStrictEqual({
        protocol: OPENAI.protocol,
        baseUrl: 'http://localhost:11435/v1',
        model: OPENAI.model,
      });
      expect(resolved).not.toHaveProperty('apiKey');
      expectWithoutSecrets(resolved, [STORED_CIPHERTEXT]);
      expect(cipher.decryptions).toEqual([]);
      expectNoMutation(settings, KEYED_OPENAI);
    },
  );

  it('returns a changed-endpoint replacement key verbatim without decrypting a failing old key', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();
    cipher.decryptError = new SecretCipherError();
    const apiKey = ' sk-test-fixture-only-replacement-e\u0301 ';
    const input = { ...OPENAI, baseUrl: 'https://other.example.test/v1', apiKey };

    const resolved = await resolveTestConfig(OWNER, input, { settings, cipher });

    expect(resolved).toStrictEqual({
      protocol: OPENAI.protocol,
      baseUrl: 'https://other.example.test/v1',
      model: OPENAI.model,
      apiKey,
    });
    expect(input.apiKey).toBe(apiKey);
    expect(cipher.decryptions).toEqual([]);
    expectWithoutSecrets(resolved, [STORED_CIPHERTEXT]);
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it('returns unavailable without a cipher only when the same-endpoint stored key is needed', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });

    await expect(resolveTestConfig(OWNER, OPENAI, { settings })).resolves.toBe('unavailable');
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it('resolves a changed OpenAI endpoint without a cipher and omits apiKey', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const input = { ...OPENAI, baseUrl: 'http://localhost:11435/v1', apiKey: '' };

    const resolved = await resolveTestConfig(OWNER, input, { settings });

    expect(resolved).toStrictEqual({
      protocol: OPENAI.protocol,
      baseUrl: 'http://localhost:11435/v1',
      model: OPENAI.model,
    });
    expect(resolved).not.toHaveProperty('apiKey');
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it('returns a supplied plaintext key without requiring a cipher', async () => {
    const settings = new InMemoryProviderSettings(undefined);
    const input = { ...ANTHROPIC, apiKey: PLAINTEXT };

    const resolved = await resolveTestConfig(OWNER, input, { settings });

    expect(resolved).toStrictEqual(input);
    expectNoMutation(settings, undefined);
  });

  it('returns unavailable when the selected stored key has a SecretCipherError', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();
    cipher.decryptError = new SecretCipherError();

    await expect(resolveTestConfig(OWNER, OPENAI, { settings, cipher })).resolves.toBe(
      'unavailable',
    );
    expect(cipher.decryptions).toStrictEqual([{ stored: STORED_CIPHERTEXT, userId: OWNER }]);
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it('propagates an unexpected cipher error as the same object', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();
    const failure = new Error('fixture unexpected test cipher failure');
    cipher.decryptError = failure;

    await expect(resolveTestConfig(OWNER, OPENAI, { settings, cipher })).rejects.toBe(failure);
    expect(cipher.decryptions).toStrictEqual([{ stored: STORED_CIPHERTEXT, userId: OWNER }]);
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it('propagates an unexpected repository error as the same object without decrypting', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();
    const failure = new Error('fixture unexpected test repository failure');
    settings.getError = failure;

    await expect(resolveTestConfig(OWNER, OPENAI, { settings, cipher })).rejects.toBe(failure);
    expect(cipher.decryptions).toEqual([]);
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it('rejects an unknown field before repository access, decryption or saving', async () => {
    const settings = new InMemoryProviderSettings({ ...KEYED_OPENAI });
    const cipher = new FixtureCipher();

    const error: unknown = await resolveTestConfig(
      OWNER,
      { ...OPENAI, apiKey: PLAINTEXT, unknown: STORED_CIPHERTEXT },
      { settings, cipher },
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AccountError);
    expect(error).toMatchObject({ code: 'invalid-input', message: 'invalid-input' });
    expectWithoutSecrets(error, [PLAINTEXT, STORED_CIPHERTEXT]);
    expect(settings.getCalls).toBe(0);
    expect(cipher.decryptions).toEqual([]);
    expectNoMutation(settings, KEYED_OPENAI);
  });

  it.each([
    ['changed endpoint', { ...ANTHROPIC, baseUrl: 'https://other.example.test', apiKey: '' }],
    ['raw trailing-space endpoint', { ...ANTHROPIC, baseUrl: `${ANTHROPIC.baseUrl} ` }],
  ])(
    'rejects Anthropic selecting no key for a %s without decrypting or saving',
    async (_name, input) => {
      const settings = new InMemoryProviderSettings({ ...KEYED_ANTHROPIC });
      const cipher = new FixtureCipher();

      const error: unknown = await resolveTestConfig(OWNER, input, { settings, cipher }).catch(
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(AccountError);
      expect(error).toMatchObject({ code: 'invalid-input', message: 'invalid-input' });
      expectWithoutSecrets(error, [STORED_CIPHERTEXT]);
      expect(cipher.decryptions).toEqual([]);
      expect(cipher.encryptions).toEqual([]);
      expectNoMutation(settings, KEYED_ANTHROPIC);
    },
  );
});
