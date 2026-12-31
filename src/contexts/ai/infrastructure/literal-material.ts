import { isUtf8 } from 'node:buffer';
import { type MaterialReader, parseMaterialInput } from '../application/material-input';

const MIB = 1_048_576;
const BOM = Buffer.from('\uFEFF');

function rejectLiteral(status: 400 | 413 | 422) {
  const code = { 400: 'invalid-material', 413: 'material-too-large', 422: 'unsupported-material' }[
    status
  ];
  return Promise.reject(Object.assign(new Error(code), { status, code }));
}

function literal(text: string) {
  const input = parseMaterialInput({
    kind: 'whole',
    pages: 0,
    parts: [{ kind: 'text', id: 1, text }],
  });
  if (input?.kind !== 'whole') return rejectLiteral(400);
  return Promise.resolve(input);
}

function readTextFile(filename: string, bytes: Uint8Array) {
  if (bytes.byteLength === 0) return rejectLiteral(400);
  if (bytes.byteLength > 20 * MIB) return rejectLiteral(413);
  if (!/\.(?:md|txt)$/i.test(filename) || !isUtf8(bytes) || bytes.includes(0))
    return rejectLiteral(422);
  // Strict UTF-8 preserves byte counts. Exclude only the file BOM before allocating text.
  const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = raw.subarray(0, BOM.length).equals(BOM) ? BOM.length : 0;
  if (raw.length - start > 2 * MIB) return rejectLiteral(413);
  return literal(raw.toString('utf8', start));
}

export const readLiteralMaterial: MaterialReader = (source, signal) => {
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  if (source.kind === 'paste') {
    if (Buffer.byteLength(source.text) > MIB) return rejectLiteral(413);
    if (source.text.includes('\0')) return rejectLiteral(400);
    return literal(source.text);
  }
  return readTextFile(source.filename, source.bytes);
};
