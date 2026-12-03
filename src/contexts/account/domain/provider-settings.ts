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
