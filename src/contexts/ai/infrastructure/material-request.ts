import {
  materialControlSchema,
  materialTooLarge,
  multipartLimits,
} from '../application/material-control';
import { materialFileFormat, materialLimits } from '../application/material-input';
import { requireConversionSlot } from './conversion-supervisor';
import { isPaginatedFormat } from './material-reader';

const invalid = Object.assign(new Error('invalid-material'), {
  status: 400,
  code: 'invalid-material',
});
const media = Object.assign(new Error('unsupported-media-type'), {
  status: 415,
  code: 'unsupported-media-type',
});

function decode(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw invalid;
  }
}

// Retain at most one boundary parameter or two disposition parameters,
// regardless of how many assignments are in a line.
function acceptParameter(type: string, key: string) {
  if (type === 'multipart/form-data') return key === 'boundary';
  if (key !== 'name' && key !== 'filename') throw invalid;
  return true;
}

// Quoted parameters can contain semicolons and escaped quotes. Never split
// filenames on punctuation or accept a second spelling of the same parameter.
function parameters(value: string, type: 'form-data' | 'multipart/form-data') {
  const end = value.indexOf(';');
  if (end < 0 || value.slice(0, end).trim().toLowerCase() !== type) throw invalid;
  const params = new Map<string, string>();
  const pair =
    /;[ \t]*([!#$%&'*+.^_`|~a-z0-9-]+)[ \t]*=[ \t]*(?:"((?:[^"\\\r\n]|\\[^\r\n])*)"|([!#$%&'*+.^_`|~a-z0-9-]+))[ \t]*/iy;
  pair.lastIndex = end;
  while (pair.lastIndex < value.length) {
    const match = pair.exec(value);
    if (!match?.[1]) throw invalid;
    const key = match[1].toLowerCase();
    if (!acceptParameter(type, key)) continue;
    if (params.has(key)) throw invalid;
    // Browser FormData preserves literal backslashes in filenames. Unescaping
    // arbitrary characters here could change an unsupported extension into MD.
    const raw = match[2] ?? String(match[3]);
    params.set(key, key === 'filename' ? raw.replace(/\\"/gu, '"') : raw.replace(/\\(.)/gu, '$1'));
  }
  return params;
}

export function materialBoundary(headers: Headers) {
  try {
    const params = parameters(headers.get('content-type') ?? '', 'multipart/form-data');
    const key = params.get('boundary');
    if (!key || !/^[a-zA-Z0-9'()+_,./:=? -]{1,70}$/u.test(key) || key.endsWith(' ')) throw media;
    return key;
  } catch {
    throw media;
  }
}

const CRLF = Buffer.from('\r\n');
const limits = {
  control: multipartLimits.control,
  text: materialLimits.paste,
  file: materialLimits.file,
};
type Part = ({ name: 'file'; filename: string } | { name: 'text' | 'control' }) & {
  length: number | undefined;
};

function declaredLength(raw: string | null | undefined, limit: number, control = false) {
  if (raw == null) return;
  if (!/^\d+$/u.test(raw)) throw invalid;
  const bytes = Number(raw);
  if (bytes > limit) throw materialTooLarge(control);
  return bytes;
}

// Parse each completed header before asking the stream for another one. Only
// the disposition, type and declared length consume space after that line.
class PartHeaders {
  private disposition?: Map<string, string>;
  private length?: string;
  private typed = false;

  add(line: string) {
    const colon = line.indexOf(':');
    const key = line.slice(0, colon).toLowerCase();
    if (colon < 1 || !/^[a-z0-9-]+$/u.test(key) || /[^\t\P{Cc}]/u.test(line)) throw invalid;
    const value = line.slice(colon + 1).trim();
    if (!value || key === 'content-transfer-encoding') throw invalid;
    this.record(key, value);
  }

  private record(key: string, value: string) {
    if (key === 'content-disposition') {
      if (this.disposition) throw invalid;
      this.disposition = parameters(value, 'form-data');
    } else if (key === 'content-length') {
      if (this.length) throw invalid;
      this.length = value;
    } else if (key === 'content-type') {
      if (this.typed) throw invalid;
      this.typed = true;
    }
  }

  part(): Part {
    const name = this.disposition?.get('name');
    if (name !== 'control' && name !== 'file' && name !== 'text') throw invalid;
    const filename = this.disposition?.get('filename');
    const length = declaredLength(this.length, limits[name], name === 'control');
    if (name !== 'file') return { name, length };
    if (!filename) throw invalid;
    return { name, filename, length };
  }
}

// JSON.parse accepts repeated keys with the last value winning. After syntax
// validation, walk the tokens without recursion to reject ambiguous controls.
function parseControl(bytes: Buffer) {
  try {
    const json = decode(bytes);
    const value: unknown = JSON.parse(json);
    const fields: Set<string>[] = [];
    for (const [token] of json.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/gu)) {
      if (token === '{') fields.push(new Set());
      else if (token === '}') fields.pop();
      else if (token.endsWith(':')) {
        const key = JSON.parse(token.slice(0, -1)) as string;
        const keys = fields.at(-1);
        if (keys?.has(key)) throw invalid;
        keys?.add(key);
      }
    }
    return materialControlSchema.parse(value);
  } catch {
    throw invalid;
  }
}

class Section {
  private data = Buffer.alloc(1024);
  private used = 0;
  constructor(
    private limit: number,
    private control = false,
  ) {}
  append(bytes: Uint8Array) {
    const size = this.used + bytes.length;
    if (size > this.limit) throw materialTooLarge(this.control);
    if (size > this.data.length) {
      const grown = Buffer.alloc(Math.min(this.limit, Math.max(size, this.data.length * 2)));
      this.data.copy(grown);
      this.data = grown;
    }
    this.data.set(bytes, this.used);
    this.used = size;
  }
  headerLine() {
    const bytes = this.bytes();
    this.used = 0;
    if (!bytes.subarray(-2).equals(CRLF)) throw invalid;
    return decode(bytes.subarray(0, -2));
  }

  bytes() {
    return this.data.subarray(0, this.used);
  }
}

class Multipart {
  private next: Buffer;
  private last: Buffer;
  // The first delimiter omits the CRLF that introduces all subsequent delimiters.
  private opened = 2;
  private closed = false;
  private matched = 0;
  private closing = false;
  private headers = new PartHeaders();
  private part: Part | undefined;
  private section = new Section(multipartLimits.body);
  private control?: Buffer;
  private file?: { kind: 'file'; filename: string; bytes: Buffer };
  private text?: Buffer;
  private total = 0;

  constructor(key: string) {
    this.next = Buffer.from('\r\n--' + key + '\r\n');
    this.last = Buffer.from('\r\n--' + key + '--\r\n');
  }

  push(chunk: Uint8Array) {
    this.total += chunk.length;
    if (this.total > multipartLimits.body) throw materialTooLarge();
    for (let pos = 0; pos < chunk.length;) {
      if (this.closed) throw invalid;
      if (this.opened < this.next.length) {
        if (this.next[this.opened++] !== chunk[pos++]) throw invalid;
      } else if (!this.part) pos = this.header(chunk, pos);
      else pos = this.payload(chunk, pos);
    }
  }

  private header(chunk: Uint8Array, pos: number) {
    const lf = chunk.indexOf(10, pos);
    const end = lf < 0 ? chunk.length : lf + 1;
    this.section.append(chunk.subarray(pos, end));
    if (lf < 0) return end;
    const line = this.section.headerLine();
    if (line) {
      this.headers.add(line);
      return end;
    }
    this.beginPart(this.headers.part());
    return end;
  }

  private beginPart(part: Part) {
    const { name } = part;
    if (name === 'control' ? this.control : (this.file ?? this.text)) throw invalid;
    if (name === 'file' && isPaginatedFormat(materialFileFormat(part.filename)))
      requireConversionSlot();
    this.part = part;
    this.headers = new PartHeaders();
    this.section = new Section(limits[name], name === 'control');
  }

  private payload(chunk: Uint8Array, pos: number) {
    if (!this.matched) {
      const cr = chunk.indexOf(13, pos);
      const end = cr < 0 ? chunk.length : cr;
      this.section.append(chunk.subarray(pos, end));
      if (cr < 0) return end;
      pos = cr;
    }
    const byte = chunk[pos];
    // A matching prefix costs no extra part capacity until it proves to be data.
    if (this.matched === this.next.length - 2) this.closing = byte === 45;
    const pattern = this.closing ? this.last : this.next;
    if (byte === pattern[this.matched]) {
      if (++this.matched === pattern.length) this.endPart();
    } else {
      this.flushPrefix(pattern);
      this.matched = byte === 13 ? 1 : 0;
      if (!this.matched) this.section.append(chunk.subarray(pos, pos + 1));
    }
    return pos + 1;
  }

  private flushPrefix(pattern: Buffer) {
    this.section.append(pattern.subarray(0, this.matched));
  }

  private endPart() {
    const data = this.section.bytes();
    const part = this.part;
    if (!part || (part.length !== undefined && part.length !== data.byteLength)) throw invalid;
    if (part.name === 'file') this.file = { kind: 'file', filename: part.filename, bytes: data };
    else if (part.name === 'text') this.text = data;
    else this.control = data;
    this.closed = this.closing;
    this.matched = 0;
    this.part = undefined;
    this.section = new Section(multipartLimits.body);
  }

  private source() {
    if (this.file) {
      if (!this.file.bytes.length) throw invalid;
      return this.file;
    }
    if (!this.text) throw invalid;
    const text = decode(this.text);
    if (!text.trim() || text.includes('\0')) throw invalid;
    return { kind: 'paste' as const, text };
  }

  finish() {
    if (this.closing && this.matched === this.last.length - 2) this.endPart();
    else if (this.matched) this.flushPrefix(this.closing ? this.last : this.next);
    if (!this.closed || !this.control) throw invalid;
    const source = this.source();
    const control = parseControl(this.control);
    return { control, source, bodyBytes: this.total, controlBytes: this.control.length };
  }
}

function active(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
}

export async function readMaterialRequest(request: Request) {
  const { body, signal } = request;
  const form = new Multipart(materialBoundary(request.headers));
  const length = declaredLength(request.headers.get('content-length'), multipartLimits.body);
  if (!body || body.locked || request.bodyUsed) throw invalid;
  const reader = body.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    active(signal);
    for (;;) {
      const chunk = await reader.read().catch(() => {
        throw invalid;
      });
      active(signal);
      if (chunk.done) break;
      if (!(chunk.value instanceof Uint8Array)) throw invalid;
      form.push(chunk.value);
    }
    const result = form.finish();
    if (length !== undefined && length !== result.bodyBytes) throw invalid;
    return result;
  } catch (error) {
    cancel();
    active(signal);
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
