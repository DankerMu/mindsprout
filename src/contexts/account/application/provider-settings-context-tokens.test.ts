import { describe, expect, it } from 'vitest';
import type {
  ProviderSettings,
  ProviderSettingsRepository,
  SecretCipher,
} from '../domain/provider-settings';
import {
  getProviderSettings,
  resolveProviderCredentials,
  resolveTestConfig,
  saveProviderSettings,
} from './provider-settings';

// The stored context length through save, view and resolution (provider-settings "Context length
// defaults to 500 000", "Save without a context length clears it"; ai-context-budget).
const USER = 'context-length-user';
const CONFIG = {
  protocol: 'openai-compatible',
  baseUrl: 'http://localhost:11434/v1',
  model: 'qwen2.5',
} as const;
const KEY = 'sk-test-context-length-fixture';
const cipher: SecretCipher = {
  encrypt: (plaintext) => `sealed:${plaintext}`,
  decrypt: (stored) => stored.slice('sealed:'.length),
};

function repositoryWith(initial?: ProviderSettings) {
  let record = initial;
  const repository: ProviderSettingsRepository = {
    get: () => Promise.resolve(record),
    save: (mutation) => {
      record = mutation(record);
      return Promise.resolve(record);
    },
    clear: () => {
      record = undefined;
      return Promise.resolve();
    },
  };
  return { repository, stored: () => record };
}

describe('provider settings context length', () => {
  it.each([1000, 128000, 10_000_000])('saves %i and reads it back', async (contextTokens) => {
    const { repository, stored } = repositoryWith();

    const saved = await saveProviderSettings(
      USER,
      { ...CONFIG, contextTokens },
      { settings: repository, cipher },
    );

    const view = { ...CONFIG, hasKey: false, contextTokens };
    expect(saved).toStrictEqual(view);
    await expect(getProviderSettings(repository)).resolves.toStrictEqual(view);
    expect(stored()).toStrictEqual({ ...CONFIG, encryptedKey: null, contextTokens });
  });

  it.each([
    ['without a context length', {}],
    ['with a null context length', { contextTokens: null }],
  ])('clears a stored context length on a save %s', async (_label, extra) => {
    const { repository, stored } = repositoryWith({
      ...CONFIG,
      encryptedKey: null,
      contextTokens: 128000,
    });

    const saved = await saveProviderSettings(
      USER,
      { ...CONFIG, ...extra },
      { settings: repository, cipher },
    );

    expect(saved).toStrictEqual({ ...CONFIG, hasKey: false, contextTokens: null });
    await expect(getProviderSettings(repository)).resolves.toStrictEqual(saved);
    expect(stored()).toStrictEqual({ ...CONFIG, encryptedKey: null });
    expect(stored()).not.toHaveProperty('contextTokens');
  });

  it.each([
    ['keyless', null, {}],
    ['keyed', `sealed:${KEY}`, { apiKey: KEY }],
  ])(
    'resolves %s credentials with the stored context length',
    async (_label, encryptedKey, key) => {
      const { repository } = repositoryWith({ ...CONFIG, encryptedKey, contextTokens: 128000 });

      await expect(
        resolveProviderCredentials(USER, { settings: repository, cipher }),
      ).resolves.toStrictEqual({ ...CONFIG, ...key, contextTokens: 128000 });
    },
  );

  it('resolves credentials without a context length when none is stored', async () => {
    const { repository } = repositoryWith({ ...CONFIG, encryptedKey: null });

    const resolved = await resolveProviderCredentials(USER, { settings: repository, cipher });

    expect(resolved).toStrictEqual(CONFIG);
    expect(resolved).not.toHaveProperty('contextTokens');
  });

  it('accepts a context length on a connection test but never passes it to the probe', async () => {
    const { repository, stored } = repositoryWith({
      ...CONFIG,
      encryptedKey: `sealed:${KEY}`,
      contextTokens: 128000,
    });

    const resolved = await resolveTestConfig(
      USER,
      { ...CONFIG, apiKey: '', contextTokens: 64000 },
      { settings: repository, cipher },
    );

    expect(resolved).toStrictEqual({ ...CONFIG, apiKey: KEY });
    expect(resolved).not.toHaveProperty('contextTokens');
    expect(stored()).toMatchObject({ contextTokens: 128000 });
  });
});
