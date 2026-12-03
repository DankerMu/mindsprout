import { describe, expect, it } from 'vitest';
import { SecretCipherError } from './provider-settings';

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
