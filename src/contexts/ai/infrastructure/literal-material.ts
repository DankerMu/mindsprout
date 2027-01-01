import { isUtf8 } from 'node:buffer';
import {
  materialFileFormat,
  materialLimits,
  parseMaterialInput,
} from '../application/material-input';
import { conversionErrors } from './conversion-supervisor';

const MIB = 1_048_576;
const BOM = Buffer.from('\uFEFF');

function literal(text: string) {
  const input = parseMaterialInput({
    kind: 'whole',
    pages: 0,
    parts: [{ kind: 'text', id: 1, text }],
  });
  if (input?.kind !== 'whole') return Promise.reject(conversionErrors.blank);
  return Promise.resolve(input);
}

function readTextFile(filename: string, bytes: Uint8Array) {
  if (bytes.byteLength === 0) return Promise.reject(conversionErrors.blank);
  if (bytes.byteLength > materialLimits.file) return Promise.reject(conversionErrors.overflow);
  const format = materialFileFormat(filename);
  if ((format !== 'md' && format !== 'txt') || !isUtf8(bytes) || bytes.includes(0))
    return Promise.reject(conversionErrors.unsupported);
  // Strict UTF-8 preserves byte counts. Exclude only the file BOM before allocating text.
  const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = raw.subarray(0, BOM.length).equals(BOM) ? BOM.length : 0;
  if (raw.length - start > 2 * MIB) return Promise.reject(conversionErrors.overflow);
  return literal(raw.toString('utf8', start));
}

export function readLiteralMaterial(
  source: { kind: 'paste'; text: string } | { kind: 'file'; filename: string; bytes: Uint8Array },
  signal: AbortSignal,
) {
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  if (source.kind === 'paste') {
    if (Buffer.byteLength(source.text) > materialLimits.paste)
      return Promise.reject(conversionErrors.overflow);
    if (source.text.includes('\0')) return Promise.reject(conversionErrors.blank);
    return literal(source.text);
  }
  return readTextFile(source.filename, source.bytes);
}
