import { describe, expect, it } from 'vitest';
import { decodeCanonical } from './canonical-base64';

describe('decodeCanonical', () => {
  it.each([
    { value: '', hex: '', bytes: 0 },
    { value: 'Zg==', hex: '66', bytes: 1 },
    { value: 'Zm8=', hex: '666f', bytes: 2 },
    { value: 'Zm9v', hex: '666f6f', bytes: 3 },
    { value: '+/8=', hex: 'fbff', bytes: 2 },
    { value: 'AAECAwQFBgcICQoLDA0ODw==', hex: '000102030405060708090a0b0c0d0e0f', bytes: 16 },
    {
      value: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
      hex: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      bytes: 32,
    },
  ])('decodes canonical standard base64 $value to $bytes bytes', ({ value, hex, bytes }) => {
    const expected = Buffer.from(hex, 'hex');

    expect(decodeCanonical(value)).toEqual(expected);
    expect(decodeCanonical(value, bytes)).toEqual(expected);
    expect(decodeCanonical(value, bytes)).toHaveLength(bytes);
  });

  it('returns undefined for an absent value', () => {
    expect(decodeCanonical(undefined)).toBeUndefined();
  });

  it.each([
    'Zm_v',
    'Zm-v',
    '!!!!',
    'Zm9v\n',
    ' Zm9v',
    'Zm 9v',
    'Zg',
    'Zg=',
    'Zm8',
    'Zg===',
    'Zm8==',
    'Zm9v=',
    '=Zm9',
    'Z=m=',
    'Zm=8',
    '====',
    'Zg==Zg==',
  ])('rejects malformed alphabet or padding in %j', (value) => {
    expect(decodeCanonical(value)).toBeUndefined();
  });

  it.each(['Zh==', 'Zm9='])('rejects non-zero padding bits in %s', (value) => {
    expect(decodeCanonical(value)).toBeUndefined();
  });

  it.each([
    { value: 'Zg==', bytes: 2 },
    { value: 'Zg==', bytes: 4 },
    { value: 'Zm8=', bytes: 1 },
    { value: 'Zm9v', bytes: 2 },
  ])('rejects $value when exactly $bytes bytes are required', ({ value, bytes }) => {
    expect(decodeCanonical(value, bytes)).toBeUndefined();
  });
});
