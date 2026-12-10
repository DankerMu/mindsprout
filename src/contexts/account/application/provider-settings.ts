import { AccountError } from '../domain/account';
import {
  parseProviderSettingsInput,
  SecretCipherError,
  type ProviderSettings,
  type ProviderSettingsInput,
  type ProviderSettingsRepository,
  type ProviderSettingsView,
  type SecretCipher,
} from '../domain/provider-settings';

interface SaveProviderSettingsPorts {
  settings: ProviderSettingsRepository;
  cipher: SecretCipher;
}

interface ResolveProviderSettingsPorts {
  settings: ProviderSettingsRepository;
  cipher?: SecretCipher;
}

function decryptProviderKey(
  ciphertext: string,
  userId: string,
  cipher: SecretCipher | undefined,
): string | undefined {
  if (cipher === undefined) return undefined;
  try {
    return cipher.decrypt(ciphertext, userId);
  } catch (error) {
    if (error instanceof SecretCipherError) return undefined;
    throw error;
  }
}

export async function resolveProviderCredentials(
  userId: string,
  { settings, cipher }: ResolveProviderSettingsPorts,
): Promise<ProviderSettingsInput | 'none' | 'unavailable'> {
  const stored = await settings.get();
  if (stored === undefined) return 'none';
  if (cipher === undefined) return 'unavailable';

  const config = {
    protocol: stored.protocol,
    baseUrl: stored.baseUrl,
    model: stored.model,
    ...(stored.contextTokens === undefined ? {} : { contextTokens: stored.contextTokens }),
  };
  if (stored.encryptedKey === null) return config;

  const apiKey = decryptProviderKey(stored.encryptedKey, userId, cipher);
  return apiKey === undefined ? 'unavailable' : { ...config, apiKey };
}

export async function resolveTestConfig(
  userId: string,
  input: unknown,
  { settings, cipher }: ResolveProviderSettingsPorts,
): Promise<ProviderSettingsInput | 'unavailable'> {
  const parsed = parseProviderSettingsInput(input);
  const stored = await settings.get();
  const selectedKey = selectProviderKey(parsed, stored);
  if (parsed.protocol === 'anthropic' && selectedKey.kind === 'none') {
    throw new AccountError('invalid-input');
  }

  const config = {
    protocol: parsed.protocol,
    baseUrl: parsed.baseUrl,
    model: parsed.model,
  };
  if (selectedKey.kind === 'plaintext') return { ...config, apiKey: selectedKey.value };
  if (selectedKey.kind === 'none') return config;

  const apiKey = decryptProviderKey(selectedKey.value, userId, cipher);
  return apiKey === undefined ? 'unavailable' : { ...config, apiKey };
}

type ProviderKeySelection =
  { kind: 'plaintext'; value: string } | { kind: 'ciphertext'; value: string } | { kind: 'none' };

function selectProviderKey(
  input: ProviderSettingsInput,
  stored: ProviderSettings | undefined,
): ProviderKeySelection {
  if (input.apiKey !== undefined && input.apiKey.length > 0) {
    return { kind: 'plaintext', value: input.apiKey };
  }
  if (
    stored?.protocol === input.protocol &&
    stored.baseUrl === input.baseUrl &&
    stored.encryptedKey !== null
  ) {
    return { kind: 'ciphertext', value: stored.encryptedKey };
  }
  return { kind: 'none' };
}

function providerSettingsView(settings: ProviderSettings): ProviderSettingsView {
  return {
    protocol: settings.protocol,
    baseUrl: settings.baseUrl,
    model: settings.model,
    hasKey: settings.encryptedKey !== null,
    contextTokens: settings.contextTokens ?? null,
  };
}

export async function getProviderSettings(
  settings: ProviderSettingsRepository,
): Promise<ProviderSettingsView | null> {
  const stored = await settings.get();
  return stored === undefined ? null : providerSettingsView(stored);
}

export function clearProviderSettings(settings: ProviderSettingsRepository): Promise<void> {
  return settings.clear();
}

export async function saveProviderSettings(
  userId: string,
  input: unknown,
  { settings, cipher }: SaveProviderSettingsPorts,
): Promise<ProviderSettingsView> {
  const parsed = parseProviderSettingsInput(input);
  const saved = await settings.save((current) => {
    const selectedKey = selectProviderKey(parsed, current);
    if (parsed.protocol === 'anthropic' && selectedKey.kind === 'none') {
      throw new AccountError('invalid-input');
    }

    const encryptedKey =
      selectedKey.kind === 'plaintext'
        ? cipher.encrypt(selectedKey.value, userId)
        : selectedKey.kind === 'ciphertext'
          ? selectedKey.value
          : null;
    return {
      protocol: parsed.protocol,
      baseUrl: parsed.baseUrl,
      model: parsed.model,
      encryptedKey,
      // Each save replaces the stored context length; a save without one leaves none stored.
      ...(parsed.contextTokens == null ? {} : { contextTokens: parsed.contextTokens }),
    };
  });
  return providerSettingsView(saved);
}
