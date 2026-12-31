import { Readable } from 'node:stream';
import {
  type MaterialReader,
  materialFileFormat,
  materialLimits,
  materialSource,
} from '../application/material-input';
import { readPaginatedMaterial } from './pdf-material';
import { conversionErrors, requireConversionSlot } from './conversion-supervisor';
import { readLiteralMaterial } from './literal-material';

const { blank, overflow, unsupported } = conversionErrors;

function active(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
}

async function collect(stream: ReadableStream<Uint8Array>, limit: number, signal: AbortSignal) {
  const reader = stream.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  let data = Buffer.alloc(0);
  let used = 0;
  try {
    // Releasing a reader lock does not restore the consumed prefix. Node accepts
    // Web Streams here even though its declarations only list Node streams.
    if (Readable.isDisturbed(stream as unknown as NodeJS.ReadableStream)) throw blank;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return data.subarray(0, used);
      if (!(chunk.value instanceof Uint8Array)) throw blank;
      const size = used + chunk.value.byteLength;
      if (size > limit) throw overflow;
      // Copy views immediately. Retaining each chunk can pin much larger backing buffers.
      if (size > data.length) {
        const grown = Buffer.alloc(Math.min(limit, Math.max(size, data.length * 2, 4096)));
        data.copy(grown);
        data = grown;
      }
      data.set(chunk.value, used);
      used = size;
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

async function snapshot(
  value: string | Uint8Array | ReadableStream<Uint8Array>,
  limit: number,
  signal: AbortSignal,
) {
  if (value instanceof ReadableStream) return collect(value, limit, signal);
  if (typeof value === 'string') {
    if (Buffer.byteLength(value) > limit) throw overflow;
    return new TextEncoder().encode(value);
  }
  if (value.byteLength > limit) throw overflow;
  return new Uint8Array(value);
}

function parseSource(value: unknown) {
  try {
    const source = materialSource.parse(value);
    return source.kind === 'paste'
      ? ({ kind: source.kind, data: source.text, format: 'paste' } as const)
      : ({
          kind: source.kind,
          data: source.bytes,
          format: materialFileFormat(source.filename),
          filename: source.filename,
        } as const);
  } catch {
    throw blank;
  }
}

type Format = Awaited<ReturnType<MaterialReader>>['source']['format'];
export function isPaginatedFormat(format: Format | undefined) {
  return format === 'doc' || format === 'docx' || format === 'pdf';
}

async function admit(value: unknown, signal: AbortSignal) {
  const source = parseSource(value);
  const { format, data } = source;
  try {
    active(signal);
    if (isPaginatedFormat(format)) requireConversionSlot();
  } catch (error) {
    if (data instanceof ReadableStream) void data.cancel().catch(() => undefined);
    throw error;
  }
  try {
    const original = await snapshot(data, materialLimits[source.kind], signal);
    if (!original.length) throw blank;
    if (source.kind === 'file')
      return {
        source: { kind: source.kind, filename: source.filename, bytes: original },
        original,
        format,
      } as const;
    // Preserve any leading BOM in pasted text. File BOM rules belong to the literal reader.
    const text =
      typeof data === 'string'
        ? data
        : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(original);
    return { source: { kind: 'paste', text }, original, format: 'paste' } as const;
  } catch (error) {
    active(signal);
    throw error === overflow ? overflow : blank;
  }
}

export async function readMaterial(
  value: Parameters<MaterialReader>[0],
  signal: AbortSignal,
  host?: Parameters<typeof readPaginatedMaterial>[2],
): ReturnType<MaterialReader> {
  const { source, original, format } = await admit(value, signal);
  active(signal);
  if (!format) throw unsupported;
  const result = isPaginatedFormat(format)
    ? readPaginatedMaterial({ format, bytes: original }, signal, host)
    : readLiteralMaterial(source, signal);
  const input = await result.finally(() => {
    active(signal);
  });
  let visuals = 0,
    textBytes = 0;
  for (const part of input.parts) {
    if (part.kind === 'image') visuals++;
    else textBytes += Buffer.byteLength(part.text);
  }
  return {
    input,
    original,
    source: { format, bytes: original.length, pages: input.pages, visuals, textBytes },
  };
}
