import { expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { convertDocument } from './conversion-supervisor';
import { readMaterialRequest } from './material-request';

const control = {
  phase: 'plan',
  scope: 'map',
  title: '资料',
  targetId: 'r',
  roots: [{ id: 'r', text: '', children: [] }],
};
const json = JSON.stringify(control);
const url = 'https://local.invalid/api/ai/material';

it('reads a browser upload with a Chinese filename as opaque bytes and records actual sizes', async () => {
  const form = new FormData();
  const bytes = Uint8Array.of(0, 255, 23);
  form.set('file', new File([bytes], '会议.DOC', { type: 'application/octet-stream' }));
  form.set('control', json);
  const request = new Request(url, { method: 'POST', body: form });
  const bodyBytes = (await request.clone().arrayBuffer()).byteLength;
  const result = await readMaterialRequest(request);
  expect(result.control).toStrictEqual(control);
  expect(result.controlBytes).toBe(Buffer.byteLength(json));
  expect(result.bodyBytes).toBe(bodyBytes);
  expect(result.source).toMatchObject({ kind: 'file', filename: '会议.DOC' });
  if (result.source.kind !== 'file') throw Error('missing file');
  expect([...result.source.bytes]).toEqual([0, 255, 23]);
  expect(request.body?.locked).toBe(false);
});

const bad = { status: 400, code: 'invalid-material', message: 'invalid-material' };
const large = { status: 413, code: 'material-too-large', message: 'material-too-large' };
const unsupported = {
  status: 415,
  code: 'unsupported-media-type',
  message: 'unsupported-media-type',
};
const key = 'boundary42';
const mime = 'multipart/form-data; boundary=' + key;
function part(name: string, value: string | Buffer, filename?: string) {
  const file = filename === undefined ? '' : '; filename="' + filename + '"';
  return Buffer.concat([
    Buffer.from(
      '--' + key + '\r\nContent-Disposition: form-data; name="' + name + '"' + file + '\r\n\r\n',
    ),
    Buffer.from(value),
    Buffer.from('\r\n'),
  ]);
}
function form(...parts: Buffer[]) {
  return Buffer.concat([...parts, Buffer.from('--' + key + '--\r\n')]);
}
const head = part('control', json);
const paste = part('text', '  中\n文\r\n');
const upload = part('file', Buffer.from([255, 0, 231]), 'private.txt');
function request(
  body: Buffer | string | ReadableStream<Uint8Array>,
  type = mime,
  extra: Record<string, string> = {},
  signal?: AbortSignal,
) {
  const init = {
    method: 'POST',
    body: Buffer.isBuffer(body) ? new Uint8Array(body) : body,
    headers: { 'content-type': type, ...extra },
    duplex: 'half',
    signal: signal ?? null,
  };
  return new Request(url, init);
}
function reject(input: Request, expected: object = bad) {
  return expect(readMaterialRequest(input).then(() => 'unexpected success')).rejects.toMatchObject(
    expected,
  );
}
function split(bytes: Buffer) {
  let i = 0;
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (i === bytes.length) controller.close();
        else controller.enqueue(bytes.subarray(i, ++i));
      },
    },
    { highWaterMark: 0 },
  );
}
it('admits quoted boundaries and opaque lookalikes split at every byte', async () => {
  const data = Buffer.concat([
    Buffer.of(255, 0),
    Buffer.from('\r\n--boundary42X\r\n--boundary42--x\r\n--bounda\r\n--boundary42-\r\n'),
  ]);
  const bytes = form(head, part('file', data, '会议.DOC'));
  const formData = await readMaterialRequest(
    request(split(bytes), 'Multipart/Form-Data ; boundary = "boundary42"'),
  );
  expect(formData.source).toStrictEqual({ kind: 'file', filename: '会议.DOC', bytes: data });
  expect(formData.bodyBytes).toBe(bytes.byteLength);
});

it('preserves literal line endings and paste BOM even in a text Blob', async () => {
  const body = new FormData();
  body.append('text', new Blob(['\uFEFF  literal\r\nline\nbreaks ']));
  body.append('control', new Blob([json], { type: 'application/json' }));
  const out = await readMaterialRequest(new Request(url, { method: 'POST', body }));
  expect(out.source).toEqual({ kind: 'paste', text: '\uFEFF  literal\r\nline\nbreaks ' });
});

it('accepts reordered parameters and a complete closing delimiter with no final CRLF', async () => {
  const raw = form(upload, head)
    .toString('latin1')
    .replace('name="file"; filename="private.txt"', 'filename="a;b.txt"; NAME=file');
  const out = await readMaterialRequest(request(split(Buffer.from(raw, 'latin1').subarray(0, -2))));
  expect(out.source).toStrictEqual({
    kind: 'file',
    filename: 'a;b.txt',
    bytes: Buffer.of(255, 0, 231),
  });
});

it.each([
  '',
  'application/json',
  'multipart/form-data',
  'multipart/form-data; boundary=""',
  mime + '; boundary=x',
  'multipart/form-data; boundary="bad;"',
  'multipart/form-data; boundary=' + 'a'.repeat(71),
])('rejects absent or ambiguous boundary %#', async (type) => {
  await reject(request(form(head, paste), type), unsupported);
});
it.each([
  Buffer.alloc(0),
  form(),
  form(head),
  form(paste),
  form(head, head, paste),
  form(paste, head, paste),
  form(upload, head, upload),
  form(head, paste, upload),
  form(upload, paste, head),
  form(head, part('unknown', 'private')),
  form(head, part('file', 'private')),
  form(head, part('file', 'private', '')),
  form(head, part('file', '', 'private.doc')),
  form(head, part('text', ' ')),
  form(head, part('text', 'private\0')),
  form(head, part('text', Buffer.of(255))),
  ...[
    '',
    ' ',
    json + '\0',
    '{private',
    'null',
    json.replace('资料', 'private').replace('"phase":', '"phase":"plan","ph\\u0061se":'),
    json.replace('"children":[]', '"id":"private","children":[]'),
    json.replace('map', 'node').replace('"targetId":"r"', '"targetId":"missing"'),
  ].map((content) => form(part('control', content), paste)),
  form(part('control', Buffer.of(252)), paste),
  form(head, paste).subarray(0, -3),
  Buffer.concat([form(head, paste), Buffer.from('private')]),
  ...[
    'name="text"; name="file"',
    'name="text"junk',
    'name="text"; name="text"',
    'name="text"\r\nContent-Disposition: form-data; name="file"',
    'name="text"\r\nMalformed',
    'name="text"\r\nContent-Transfer-Encoding: base64',
    'name="text"\nBad: value',
  ].map((header) => Buffer.from(form(head, paste).toString().replace('name="text"', header))),
  Buffer.from(form(head, paste).toString().replace('--boundary42', '--bad')),
])(
  'rejects malformed, repeated, unknown, mixed or missing parts without details %#',
  async (bytes) => {
    await reject(request(bytes));
  },
);

function observed(bytes: Buffer) {
  const cancel = vi.fn(() => Promise.reject(Error('private')));
  let sent = false;
  const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (sent) controller.error(Error('private'));
    else controller.enqueue(bytes);
    sent = true;
  });
  const stream = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
  return { stream, pull, cancel };
}

const mib = 1_048_576;
const size = (n: number | string) => ({ 'content-length': String(n) });
const limited = { ...large, limit: 'control' };

it('rejects excessive declared length before pulling a body', async () => {
  const { stream, pull } = observed(Buffer.of(1));
  await reject(request(stream, mime, size(22 * mib + 1)), large);
  expect(pull).not.toHaveBeenCalled();
});

it.each(['1', '-1', '1.5', '2e8', '200, 300'])(
  'rejects invalid or mismatched declared lengths %#',
  async (n) => {
    await reject(request(form(head, paste), mime, size(n)));
  },
);

it.each(['control', 'text', 'file'] as const)(
  'enforces the inclusive %s budget before decoding and stops on the first excess byte',
  async (name) => {
    const limit = name === 'file' ? 20 * mib : mib;
    const file = name === 'file' ? 'private.md' : undefined;
    const value =
      name === 'control'
        ? Buffer.concat([Buffer.from(json), Buffer.alloc(mib - Buffer.byteLength(json), 32)])
        : Buffer.alloc(limit, 65);
    const other = name === 'control' ? paste : head;
    const at = form(other, part(name, value, file));
    const result = await readMaterialRequest(request(at));
    expect(result.bodyBytes).toBe(at.length);
    expect(result.controlBytes).toBe(name === 'control' ? mib : Buffer.byteLength(json));
    const over = form(other, part(name, Buffer.concat([Buffer.of(255), value]), file));
    const { stream, pull, cancel } = observed(
      over.subarray(0, over.length - ('\r\n--' + key + '--\r\n').length),
    );
    await reject(request(stream), name === 'control' ? limited : large);
    expect(pull).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledOnce();
    expect(stream.locked).toBe(false);
  },
);

it('counts framing against 22 MiB with and without a declared length', async () => {
  const controlPart = part(
    'control',
    Buffer.concat([Buffer.from(json), Buffer.alloc(mib - Buffer.byteLength(json), 32)]),
  );
  const payload = part('file', Buffer.alloc(20 * mib), 'doc.pdf');
  const raw = form(controlPart, payload);
  const pos = raw.indexOf('\r\n\r\n');
  const pad = Buffer.from('\r\nX-Pad: ');
  const exact = Buffer.concat([
    raw.subarray(0, pos),
    pad,
    Buffer.alloc(22 * mib - raw.length - pad.length, 65),
    raw.subarray(pos),
  ]);
  const result = await readMaterialRequest(request(exact, mime, size(22 * mib)));
  expect(result.bodyBytes).toBe(22 * mib);
  await reject(request(Buffer.concat([exact, Buffer.of(1)])), large);
});

it('prioritises byte overflow before decoding earlier malformed parts', async () => {
  const raw = form(part('control', 'private'), part('text', Buffer.alloc(mib + 1)));
  await reject(request(raw), large);
});

it('does not trust stream failures or leak their content', async () => {
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      c.error(Object.assign(Error('private marker'), { status: 413, code: 'material-too-large' }));
    },
  });
  await reject(request(stream));
  expect(stream.locked).toBe(false);
});

it('cancels pending reads promptly, returns no prefix and never echoes the reason', async () => {
  const ctrl = new AbortController();
  const cancel = vi.fn(() => Promise.reject(Error('private')));
  let close: (() => void) | undefined;
  const stream = new ReadableStream<Uint8Array>(
    {
      start(c) {
        c.enqueue(form(head, paste));
        close = () => {
          c.close();
        };
      },
      pull() {
        ctrl.abort('private');
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  const result = readMaterialRequest(request(stream, mime, {}, ctrl.signal));
  const fallback = setTimeout(() => {
    if (!cancel.mock.calls.length) close?.();
  }, 300);
  try {
    await expect(result).rejects.toMatchObject({ name: 'AbortError', message: 'Aborted' });
    expect(cancel).toHaveBeenCalledWith(undefined);
    expect(stream.locked).toBe(false);
  } finally {
    clearTimeout(fallback);
  }
});

it('rejects a disconnected request and an already disturbed or locked body', async () => {
  const { stream, pull } = observed(head);
  await reject(request(stream, mime, {}, AbortSignal.abort('private')), {
    name: 'AbortError',
    message: 'Aborted',
  });
  expect(pull).not.toHaveBeenCalled();
  const used = request(form(head, paste));
  const reader = used.body?.getReader();
  await reject(used);
  await reader?.read();
  reader?.releaseLock();
  await reject(used);
  await reject(new Request(url, { method: 'POST', headers: { 'content-type': mime } }));
});

it('preserves a complete run and measures incoming control including surrounding whitespace', async () => {
  const run = {
    ...control,
    phase: 'run',
    plan: {
      destination: { kind: 'mock', model: 'offline', origin: null },
      source: { format: 'txt', bytes: 3, pages: 0, textBytes: 3, visuals: 0 },
      binding: 'opaque',
      segments: 1,
      maxCalls: 16,
      contextTokens: 4096,
      strategy: 'whole',
      scope: 'map',
      targetId: 'r',
    },
  };
  const raw = '  ' + JSON.stringify(run) + '\r\n';
  const bytes = form(part('control', raw), upload);
  const result = await readMaterialRequest(request(split(bytes)));
  expect(result.control).toStrictEqual(run);
  expect(result.controlBytes).toBe(Buffer.byteLength(raw));
  expect(result.bodyBytes).toBe(bytes.length);
  expect(result.source).toStrictEqual({
    kind: 'file',
    filename: 'private.txt',
    bytes: Buffer.of(255, 0, 231),
  });
});

it('validates deeply nested node targets at the request seam without recursion', async () => {
  const roots =
    '[' +
    '{"children":['.repeat(20000) +
    Array.from({ length: 20000 }, (_, i) => '],"id":"' + String(19999 - i) + '","text":""}').join(
      '',
    ) +
    ']';
  const raw =
    '{"phase":"plan","scope":"node","targetId":"19999","title":"map","roots":' + roots + '}';
  const result = await readMaterialRequest(request(form(part('control', raw), paste)));
  expect(result.control.targetId).toBe('19999');
  await reject(request(form(part('control', raw.replace('"id":"0"', '"id":"19999"')), paste)));
});

it('does not count an unfinished boundary prefix as framing after EOF', async () => {
  const bytes = part('text', Buffer.alloc(mib, 65));
  await reject(request(Buffer.concat([head, bytes, Buffer.from('--bound')])), large);
});

it.each([
  '\r\nContent-Disposition: form-data; name="text"; other="x"',
  '\r\nX-Missing: field',
  '\r\nContent-Disposition: form-data; name="text"\r\nX-Bad: \0',
])('rejects invalid field headers %#', async (line) => {
  const raw = '--' + key + line + '\r\n\r\nprivate\r\n--' + key + '--\r\n';
  await reject(request(Buffer.concat([head, Buffer.from(raw)])));
});

it('rejects a wrong chunk type without exposing content', async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue('private' as unknown as Uint8Array);
      c.close();
    },
  });
  await reject(request(stream));
});

it.each([
  ['control', mib + 1, limited],
  ['text', mib + 1, large],
  ['file', 20 * mib + 1, large],
  ['text', 3, bad],
] as const)(
  'checks declared lengths on %s without relying on them for admission %#',
  async (name, n, error) => {
    const bytes = form(head, name === 'file' ? upload : paste);
    const line = 'name="' + name + '"' + (name === 'file' ? '; filename="private.txt"' : '');
    const body = bytes.toString('latin1').replace(line, line + '\r\nContent-Length: ' + String(n));
    await reject(request(Buffer.from(body, 'latin1')), error);
  },
);

it('accepts a non-padding control exactly at one MiB with escaped punctuation', async () => {
  const room = mib - Buffer.byteLength(json);
  const raw = json.replace(
    '资料',
    '资料' + '\\"'.repeat(Math.floor(room / 2)) + 'x'.repeat(room % 2),
  );
  const result = await readMaterialRequest(request(form(part('control', raw), paste)));
  expect(result.controlBytes).toBe(mib);
  expect(result.control.title.length).toBe(2 + Math.ceil(room / 2));
});

it('rejects an unknown prototype field in control', async () => {
  const forbidden = Buffer.from(
    form(head, paste).toString().replace('"phase":', '"__proto__":{},"phase":'),
  );
  await reject(request(forbidden));
});

it('does not touch the body when the media type is missing', async () => {
  const { stream, pull } = observed(head);
  const input = request(stream);
  input.headers.delete('content-type');
  await reject(input, unsupported);
  expect(pull).not.toHaveBeenCalled();
  expect(stream.locked).toBe(false);
});

it('refuses competing conversions before pulling their body but still admits literal sources', async () => {
  const root = await mkdtemp(join(tmpdir(), 'material-request-'));
  const host = {
    root,
    spawn: vi.fn(),
    kill: vi.fn(),
    rm,
    statfs: () => Promise.resolve({ type: 0x01021994, blocks: 65536, bsize: 4096, bavail: 1 }),
  };
  const controller = new AbortController();
  const reading = vi.fn(
    () =>
      new Promise<never>(() => {
        /* Keep the first conversion busy until aborted. */
      }),
  );
  const job = convertDocument(
    { format: 'pdf', bytes: Buffer.of(1) },
    controller.signal,
    reading,
    host,
  );
  try {
    await vi.waitFor(() => {
      expect(reading).toHaveBeenCalledOnce();
    });
    for (const filename of ['会议.DOC', 'd.DocX', 'file.PDF']) {
      const headers = part('file', '', filename).subarray(0, -2);
      const { stream, pull, cancel } = observed(Buffer.concat([head, headers]));
      await reject(request(stream), {
        status: 503,
        code: 'conversion-busy',
        message: 'conversion-busy',
      });
      expect(pull).toHaveBeenCalledTimes(1);
      expect(cancel).toHaveBeenCalledOnce();
      expect(stream.locked).toBe(false);
    }
    for (const literal of [paste, upload, part('file', 'notes', 'a.MD')]) {
      const out = await readMaterialRequest(request(form(head, literal)));
      expect(out.control).toStrictEqual(control);
    }
    expect(host.spawn).not.toHaveBeenCalled();
  } finally {
    controller.abort();
    await expect(job).rejects.toMatchObject({ code: 'conversion-failed' });
    await rm(root, { recursive: true, force: true });
  }
});

it('refuses an unsupported disposition parameter before requesting more headers', async () => {
  const prefix = Buffer.from(
    '--' + key + '\r\nContent-Disposition: form-data; name="text"; strange=1; other=2\r\n',
  );
  const { stream, pull, cancel } = observed(prefix);
  await reject(request(stream));
  expect(pull).toHaveBeenCalledTimes(1);
  expect(cancel).toHaveBeenCalledOnce();
  expect(stream.locked).toBe(false);
});

it.each(['notes.m\\d', '目录\\笔记.DOC', 'a\\\\b.pdf', '位置\\a;b.txt'])(
  'keeps browser filename punctuation literal %#',
  async (filename) => {
    const body = new FormData();
    body.append('file', new File(['private'], filename));
    body.append('control', json);
    const result = await readMaterialRequest(new Request(url, { method: 'POST', body }));
    expect(result.source).toMatchObject({ kind: 'file', filename });
  },
);

it('preserves quoted filename separators and accepts additional Content-Type parameters', async () => {
  const body = form(head, part('file', 'notes', 'note\\"s;day.md'));
  const result = await readMaterialRequest(
    request(body, 'multipart/form-data; charset=utf-8; boundary="boundary42"'),
  );
  expect(result.source).toMatchObject({ kind: 'file', filename: 'note"s;day.md' });
});

it.each(['Content-Type: text/plain', 'Content-Length: 1'])(
  'rejects duplicate part headers for %s',
  async (header) => {
    const data = form(head, paste)
      .toString()
      .replace('name="text"', 'name="text"\r\n' + header + '\r\n' + header);
    await reject(request(data));
  },
);
