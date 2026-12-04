import { AccountError } from '../domain/account';
import {
  parseProviderSettingsInput,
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
    };
  });
  return providerSettingsView(saved);
}
