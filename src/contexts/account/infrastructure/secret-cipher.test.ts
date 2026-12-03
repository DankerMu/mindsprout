import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SecretCipherError, type SecretCipher } from '../domain/provider-settings';
import { AesGcmSecretCipher } from './secret-cipher';

vi.mock('node:crypto', { spy: true });
afterEach(() => vi.resetAllMocks());

const SECRET = Buffer.from(
  '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
  'hex',
);
const FIXED_IV = Buffer.from('000102030405060708090a0b', 'hex');
const OWNER = 'owner-fixture-用户-🔐';
const PLAINTEXT = 'sk-test-fixture-only-密钥-🔐';
const cipher: SecretCipher = new AesGcmSecretCipher(SECRET);

describe('AesGcmSecretCipher encryption', () => {
  it('matches an independent AES-256-GCM vector with owner AAD', () => {
    vi.mocked(randomBytes).mockImplementationOnce(() => FIXED_IV);

    const stored = new AesGcmSecretCipher(SECRET).encrypt('sk-test-fixture-only', 'owner-fixture');

    expect(stored).toBe(
      'aes-256-gcm$AAECAwQFBgcICQoL$emsc0BoedeMnUIdkWdGKDg==$NGn7b6CWtjbrKO//xJsdQOy4600=',
    );
  });

  it('stores exact IV and tag lengths as canonical padded standard base64', () => {
    const stored = cipher.encrypt(PLAINTEXT, OWNER);
    const fields = stored.split('$');

    expect(fields).toHaveLength(4);
    expect(fields[0]).toBe('aes-256-gcm');
    assert(fields[1] !== undefined && fields[2] !== undefined && fields[3] !== undefined);
    for (const field of fields.slice(1)) {
      expect(Buffer.from(field, 'base64').toString('base64')).toBe(field);
    }
    expect(Buffer.from(fields[1], 'base64')).toHaveLength(12);
    expect(Buffer.from(fields[2], 'base64')).toHaveLength(16);
    expect(Buffer.from(fields[3], 'base64')).toHaveLength(Buffer.byteLength(PLAINTEXT));
    expect(stored).not.toContain(PLAINTEXT);
    expect(randomBytes).toHaveBeenCalledExactlyOnceWith(12);
  });

  it('uses a fresh IV when encrypting the same plaintext twice', () => {
    const first = cipher.encrypt(PLAINTEXT, OWNER);
    const second = cipher.encrypt(PLAINTEXT, OWNER);

    expect(first).not.toBe(second);
    expect(first.split('$')[1]).not.toBe(second.split('$')[1]);
    expect(randomBytes).toHaveBeenCalledTimes(2);
    expect(randomBytes).toHaveBeenNthCalledWith(1, 12);
    expect(randomBytes).toHaveBeenNthCalledWith(2, 12);
  });

  it('round trips UTF-8 plaintext without exposing it in storage', () => {
    const stored = cipher.encrypt(PLAINTEXT, OWNER);

    expect(stored).not.toContain(PLAINTEXT);
    expect(cipher.decrypt(stored, OWNER)).toBe(PLAINTEXT);
  });

  it.each([0, 16, 31, 33])('requires a 32-byte secret, rejecting %s bytes', (bytes) => {
    expect(() => new AesGcmSecretCipher(new Uint8Array(bytes))).toThrow(RangeError);
  });
});

function replaceField(stored: string, index: number, value: string): string {
  const fields = stored.split('$');
  fields[index] = value;
  return fields.join('$');
}

function flipFirstByte(stored: string, index: number): string {
  const field = stored.split('$')[index];
  assert(field !== undefined);
  const bytes = Buffer.from(field, 'base64');
  const first = bytes[0];
  assert(first !== undefined);
  bytes[0] = first ^ 1;
  return replaceField(stored, index, bytes.toString('base64'));
}

function expectDecryptionFailure(
  stored: string,
  userId = OWNER,
  subject: SecretCipher = cipher,
): void {
  let error: unknown;
  try {
    subject.decrypt(stored, userId);
  } catch (caught) {
    error = caught;
  }

  expect(error).toBeInstanceOf(SecretCipherError);
  assert(error instanceof SecretCipherError);
  expect(error.name).toBe('SecretCipherError');
  expect(error.code).toBe('secret-cipher-failed');
  expect(error.message).toBe('secret-cipher-failed');
  expect(error).not.toHaveProperty('cause');
  expect(error.message).not.toContain(PLAINTEXT);
  expect(String(error.stack)).not.toContain(PLAINTEXT);
  expect(JSON.stringify(error)).not.toContain(PLAINTEXT);
}

describe('AesGcmSecretCipher decryption failures', () => {
  it('fails closed without a cause for a wrong secret', () => {
    const stored = cipher.encrypt(PLAINTEXT, OWNER);
    const wrongSecret = Buffer.from(SECRET);
    wrongSecret[0] = (wrongSecret[0] ?? 0) ^ 1;

    expectDecryptionFailure(stored, OWNER, new AesGcmSecretCipher(wrongSecret));
  });

  it('fails closed without a cause when ciphertext moves to another user', () => {
    const stored = cipher.encrypt(PLAINTEXT, OWNER);

    expectDecryptionFailure(stored, 'other-fixture-用户-🔐');
  });

  it('fails closed without a cause for a flipped authentication tag byte', () => {
    const stored = cipher.encrypt(PLAINTEXT, OWNER);

    expectDecryptionFailure(flipFirstByte(stored, 2));
  });

  it('fails closed without a cause for a flipped ciphertext byte', () => {
    const stored = cipher.encrypt(PLAINTEXT, OWNER);

    expectDecryptionFailure(flipFirstByte(stored, 3));
  });

  it('fails closed without a cause for the wrong algorithm prefix', () => {
    const stored = cipher.encrypt(PLAINTEXT, OWNER);

    expectDecryptionFailure(stored.replace(/^aes-256-gcm/, 'aes-128-gcm'));
  });

  it.each(['missing', 'extra', 'plaintext-in-extra-field', 'many'])(
    'fails closed without a cause for a wrong part count: %s',
    (variant) => {
      const stored = cipher.encrypt(PLAINTEXT, OWNER);
      const malformed = {
        missing: stored.slice(0, stored.lastIndexOf('$')),
        extra: `${stored}$extra`,
        'plaintext-in-extra-field': `${stored}$${PLAINTEXT}`,
        many: `${stored}${'$extra'.repeat(2000)}`,
      }[variant];
      assert(malformed !== undefined);

      expectDecryptionFailure(malformed);
    },
  );

  it.each([
    { name: 'unpadded tag', index: 2, value: 'emsc0BoedeMnUIdkWdGKDg' },
    { name: 'over-padded tag', index: 2, value: 'emsc0BoedeMnUIdkWdGKDg===' },
    { name: 'non-zero padding bits', index: 2, value: 'emsc0BoedeMnUIdkWdGKDh==' },
    { name: 'base64url ciphertext', index: 3, value: 'NGn7b6CWtjbrKO__xJsdQOy4600=' },
    { name: 'whitespace in IV', index: 1, value: 'AAECAwQFBgcICQoL\n' },
    { name: 'invalid base64 character', index: 3, value: 'NGn7b6CWtjbrKO//!xJsdQOy4600=' },
  ])('fails closed without a cause for non-canonical base64: $name', ({ index, value }) => {
    const stored = replaceField(
      'aes-256-gcm$AAECAwQFBgcICQoL$emsc0BoedeMnUIdkWdGKDg==$NGn7b6CWtjbrKO//xJsdQOy4600=',
      index,
      value,
    );

    expectDecryptionFailure(stored, 'owner-fixture');
  });

  it.each([
    '',
    'aes-256-gcm',
    `aes-256-gcm$${Buffer.alloc(11).toString('base64')}$${Buffer.alloc(16).toString('base64')}$AA==`,
    `aes-256-gcm$${Buffer.alloc(12).toString('base64')}$${Buffer.alloc(15).toString('base64')}$AA==`,
  ])('fails closed without a cause for malformed stored input %#', (stored) => {
    expectDecryptionFailure(stored);
  });
});
