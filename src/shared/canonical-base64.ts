import { Buffer } from 'node:buffer';

export function decodeCanonical(value: string | undefined, bytes?: number): Buffer | undefined {
  if (
    value === undefined ||
    value.length % 4 !== 0 ||
    (bytes !== undefined && value.length !== 4 * Math.ceil(bytes / 3)) ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  ) {
    return undefined;
  }
  const decoded = Buffer.from(value, 'base64');
  // Decoding alone is permissive; round-tripping also rejects non-zero padding bits.
  return (bytes === undefined || decoded.length === bytes) && decoded.toString('base64') === value
    ? decoded
    : undefined;
}
