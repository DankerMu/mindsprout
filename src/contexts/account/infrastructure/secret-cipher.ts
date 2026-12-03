import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { decodeCanonical } from '@/shared/canonical-base64';
import { SecretCipherError, type SecretCipher } from '../domain/provider-settings';

const PREFIX = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

function parse(stored: string): { iv: Buffer; tag: Buffer; ciphertext: Buffer } | undefined {
  if (!stored.startsWith(`${PREFIX}$`)) return undefined;
  const ivStart = PREFIX.length + 1;
  const tagSeparator = stored.indexOf('$', ivStart);
  if (tagSeparator === -1) return undefined;
  const ciphertextSeparator = stored.indexOf('$', tagSeparator + 1);
  if (ciphertextSeparator === -1 || stored.includes('$', ciphertextSeparator + 1)) {
    return undefined;
  }

  const iv = decodeCanonical(stored.slice(ivStart, tagSeparator), IV_BYTES);
  const tag = decodeCanonical(stored.slice(tagSeparator + 1, ciphertextSeparator), TAG_BYTES);
  const ciphertext = decodeCanonical(stored.slice(ciphertextSeparator + 1));
  return iv && tag && ciphertext ? { iv, tag, ciphertext } : undefined;
}

export class AesGcmSecretCipher implements SecretCipher {
  constructor(private readonly secret: Uint8Array) {
    if (secret.byteLength !== 32) throw new RangeError('AES-256-GCM secret must be 32 bytes');
  }

  encrypt(plaintext: string, userId: string): string {
    const iv = randomBytes(IV_BYTES);
    const plaintextBytes = Buffer.from(plaintext, 'utf8');
    const cipher = createCipheriv('aes-256-gcm', this.secret, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(userId, 'utf8'), { plaintextLength: plaintextBytes.byteLength });
    const ciphertext = Buffer.concat([cipher.update(plaintextBytes), cipher.final()]);
    return [
      PREFIX,
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      ciphertext.toString('base64'),
    ].join('$');
  }

  decrypt(stored: string, userId: string): string {
    const parsed = parse(stored);
    if (!parsed) throw new SecretCipherError();
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.secret, parsed.iv, {
        authTagLength: TAG_BYTES,
      });
      decipher.setAAD(Buffer.from(userId, 'utf8'), {
        plaintextLength: parsed.ciphertext.byteLength,
      });
      decipher.setAuthTag(parsed.tag);
      return Buffer.concat([decipher.update(parsed.ciphertext), decipher.final()]).toString('utf8');
    } catch {
      throw new SecretCipherError();
    }
  }
}
