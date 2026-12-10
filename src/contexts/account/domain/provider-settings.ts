import { z } from 'zod';
import { httpBaseUrlSchema } from '@/shared/env';
import { AccountError } from './account';

const providerProtocolSchema = z.enum(['anthropic', 'openai-compatible']);
type ProviderProtocol = z.infer<typeof providerProtocolSchema>;

export function isValidProviderBaseUrl(value: string): boolean {
  return (
    value.length <= 2048 &&
    value.trim() === value &&
    !/[\p{Cc}?#]/u.test(value) &&
    httpBaseUrlSchema.safeParse(value).success
  );
}

const providerSettingsInputSchema = z.strictObject({
  protocol: providerProtocolSchema,
  baseUrl: z.string().refine(isValidProviderBaseUrl),
  model: z
    .string()
    .refine((value) => value.length >= 1 && value.length <= 200 && value.trim().length > 0),
  apiKey: z
    .string()
    .refine((value) => value.length <= 1024)
    .optional(),
  contextTokens: z.number().int().min(1000).max(10_000_000).nullable().optional(),
});
export type ProviderSettingsInput = z.infer<typeof providerSettingsInputSchema>;

export interface ProviderSettings {
  protocol: ProviderProtocol;
  baseUrl: string;
  model: string;
  encryptedKey: string | null;
  contextTokens?: number;
}

export interface ProviderSettingsView {
  protocol: ProviderProtocol;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  contextTokens: number | null;
}

export interface ProviderSettingsRepository {
  get(): Promise<ProviderSettings | undefined>;
  /**
   * Atomically reads, synchronously mutates, and upserts the current record.
   * Saves and clears for one user are serialized; a Postgres implementation locks
   * the current row in the same transaction. Throwing aborts without a write.
   * Resolves with the actual saved record.
   */
  save(
    mutation: (current: ProviderSettings | undefined) => ProviderSettings,
  ): Promise<ProviderSettings>;
  clear(): Promise<void>;
}

export function parseProviderSettingsInput(input: unknown): ProviderSettingsInput {
  const result = providerSettingsInputSchema.safeParse(input);
  if (!result.success) throw new AccountError('invalid-input');
  return result.data;
}

export class SecretCipherError extends Error {
  override readonly name = 'SecretCipherError';
  readonly code = 'secret-cipher-failed';

  constructor() {
    super('secret-cipher-failed');
  }
}

export interface SecretCipher {
  encrypt(plaintext: string, userId: string): string;
  // Throws SecretCipherError without a cause for every invalid or unauthentic stored value.
  decrypt(stored: string, userId: string): string;
}
