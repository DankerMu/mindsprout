import { ChildProcess } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { documentText, line, page, png, report } from '../../../../tests/support/pdf-layout';
import type { MaterialReader } from '../application/material-input';
import { readMaterial } from './material-reader';

const read: MaterialReader = readMaterial;
const signal = new AbortController().signal;

it.each(['paste', 'md', 'txt'] as const)(
  'reads %s twice with distinct raw and extracted byte counts',
  async (format) => {
    const text = '春 🌲';
    const padded = Buffer.from('x\uFEFF春 🌲!');
    const bytes = padded.subarray(1, -1);
    const source =
      format === 'paste'
        ? { kind: 'paste' as const, text }
        : { kind: 'file' as const, filename: 'private.part.' + format.toUpperCase(), bytes };
    const first = await read(source, signal);
    expect(first.input).toStrictEqual({
      kind: 'whole',
      pages: 0,
      parts: [{ id: 1, kind: 'text', text }],
    });
    expect(first.source).toStrictEqual({
      format,
      bytes: format === 'paste' ? 8 : 11,
      textBytes: 8,
      pages: 0,
      visuals: 0,
    });
    expect(Buffer.from(first.original)).toEqual(format === 'paste' ? Buffer.from(text) : bytes);
    await expect(read(source, signal)).resolves.toStrictEqual(first);
  },
);

const invalid = { status: 400, code: 'invalid-material', message: 'invalid-material' };
const unsupported = { status: 422, code: 'unsupported-material', message: 'unsupported-material' };
const large = { status: 413, code: 'material-too-large', message: 'material-too-large' };
const aborted = { name: 'AbortError', message: 'Aborted' };
const file = (filename: string, bytes: Uint8Array = Buffer.from('private')) => ({
  kind: 'file' as const,
  filename,
  bytes,
});
const paste = { kind: 'paste', text: 'private' } as const;

it.each([
  undefined,
  null,
  {},
  [file('one.md'), file('two.md')],
  { ...file('private.md'), text: 'private' },
  { ...paste, bytes: Buffer.from('more') },
  { ...paste, filename: 'private' },
  { kind: 'file', filename: 'private.txt', bytes: ['private'] },
  { kind: 'other', text: 'private' },
  { ...file('private.md'), extra: true },
  file('empty.bin', Buffer.alloc(0)),
  file('empty.pdf', Buffer.alloc(0)),
  {
    get kind(): never {
      throw new Error('private');
    },
  },
])('refuses non-single source %# without leaking data', async (value) => {
  await expect(read(value as Parameters<MaterialReader>[0], signal)).rejects.toMatchObject(invalid);
});
it('takes one snapshot of a typed upload before yielding to the caller', async () => {
  const source = file('note.mD');
  const result = read(source, signal);
  source.bytes.fill(0);
  source.filename = 'other.txt';
  const first = await result;
  expect(first.source.format).toBe('md');
  expect(Buffer.from(first.original).toString()).toBe('private');
  expect(first.input.parts).toEqual([{ id: 1, kind: 'text', text: 'private' }]);
});
it('rejects cancellation after a synchronous literal read and before returning it', async () => {
  const controller = new AbortController();
  const result = read(paste, controller.signal);
  controller.abort('private');
  await expect(result).rejects.toMatchObject(aborted);
});

const streamed = (data: ReadableStream<Uint8Array>, kind: 'paste' | 'file') =>
  kind === 'paste' ? { kind, text: data } : { kind, filename: 'private.md', bytes: data };
function stream(...chunks: Uint8Array[]) {
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks.shift();
        if (chunk) controller.enqueue(chunk);
        else controller.close();
      },
    },
    { highWaterMark: 0 },
  );
}

it.each(['paste', 'file'] as const)(
  'combines a split BOM and Unicode in %s without changing binding bytes',
  async (kind) => {
    const input = Buffer.from('\uFEFF春');
    const body = stream(input.subarray(0, 1), input.subarray(1, 4), input.subarray(4));
    const result = await read(streamed(body, kind), signal);
    expect(result.source).toStrictEqual({
      format: kind === 'paste' ? 'paste' : 'md',
      bytes: 6,
      pages: 0,
      visuals: 0,
      textBytes: kind === 'paste' ? 6 : 3,
    });
    expect(Buffer.from(result.original)).toEqual(input);
    expect(result.input.parts).toEqual([
      { id: 1, kind: 'text', text: kind === 'paste' ? '\uFEFF春' : '春' },
    ]);
    expect(body.locked).toBe(false);
  },
);

it.each(['paste', 'file'] as const)(
  'stops %s on the first excess byte without waiting for cancellation',
  async (kind) => {
    let pulls = 0;
    let cancelled = false;
    const max = kind === 'paste' ? 1_048_576 : 20_971_520;
    const data = Buffer.alloc(max, 255);
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (++pulls > 2) throw Error('continued reading');
          controller.enqueue(pulls === 1 ? data : Buffer.of(1));
        },
        cancel() {
          cancelled = true;
          return new Promise<void>(() => undefined);
        },
      },
      { highWaterMark: 0 },
    );
    await expect(read(streamed(body, kind), signal)).rejects.toMatchObject(large);
    expect({ pulls, cancelled, locked: body.locked }).toEqual({
      pulls: 2,
      cancelled: true,
      locked: false,
    });
  },
);

it('can abort a pending source without retaining a prefix or the private reason', async () => {
  const controller = new AbortController();
  let cancelled = false;
  let started = false;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(Buffer.from('private'));
    },
    pull() {
      started = true;
      return new Promise<void>(() => undefined);
    },
    cancel() {
      cancelled = true;
      return Promise.reject(Error('private'));
    },
  });
  const result = read(streamed(body, 'file'), controller.signal);
  void result.catch(() => undefined);
  await vi.waitFor(() => {
    expect(started).toBe(true);
  });
  controller.abort('private');
  await expect(result).rejects.toMatchObject(aborted);
  expect(cancelled).toBe(true);
  expect(body.locked).toBe(false);
});

it('discards earlier bytes and hides stream errors, including forged error fields', async () => {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(Buffer.from('private'));
    },
    pull() {
      throw Object.assign(Error('private'), { status: 503, code: 'conversion-busy' });
    },
  });
  await expect(read(streamed(body, 'file'), signal)).rejects.toMatchObject(invalid);
  expect(body.locked).toBe(false);
});

it('rejects a detached or locked source without leaking a runtime error', async () => {
  const view = new Uint8Array(3);
  structuredClone(view.buffer, { transfer: [view.buffer] });
  await expect(read(file('private.md', view), signal)).rejects.toMatchObject(invalid);
  const body = stream(Buffer.from('private'));
  const lock = body.getReader();
  await expect(read(streamed(body, 'paste'), signal)).rejects.toMatchObject(invalid);
  lock.releaseLock();
});

it('accepts a paste at exactly one MiB and preserves a multibyte split across the growth boundary', async () => {
  const bytes = Buffer.from('🌲'.repeat(262_144));
  const body = stream(bytes.subarray(0, 4095), bytes.subarray(4095, 4500), bytes.subarray(4500));
  const result = await read(streamed(body, 'paste'), signal);
  expect(result.source.bytes).toBe(1_048_576);
  expect(result.source.textBytes).toBe(1_048_576);
});

it.each([Buffer.from('private\0'), Buffer.of(0xe4, 0xb8)])(
  'distinguishes broken pasted and uploaded text %#',
  async (bytes) => {
    await expect(read(streamed(stream(bytes), 'file'), signal)).rejects.toMatchObject(unsupported);
    await expect(read(streamed(stream(bytes), 'paste'), signal)).rejects.toMatchObject(invalid);
  },
);

describe('paginated file admission', () => {
  const pdf = readFileSync('tests/support/intake/18.pdf');
  const image = png();
  const cells =
    line(0, 10, ['区']) + line(70, 10, ['数']) + line(0, 50, ['西']) + line(70, 50, ['23']);
  function launch(_path: string, [op, n]: string[], { cwd }: { cwd: string }) {
    const child = new ChildProcess();
    queueMicrotask(() => child.emit('close', 0));
    if (op === 'doc' || op === 'docx') writeFileSync(join(cwd, 'source.pdf'), pdf);
    else {
      const diagnostic = op === 'text' || op === 'info' ? op : 'visual';
      writeFileSync(join(cwd, diagnostic + '.errors'), '');
      if (op === 'info') writeFileSync(join(cwd, 'info'), report(2));
      if (op === 'text') writeFileSync(join(cwd, 'text.xml'), documentText(page(cells) + page()));
      if (op === 'images')
        writeFileSync(join(cwd, 'images'), 'page   num  type \n-----\n2 0 image\n');
      if (op === 'page') writeFileSync(join(cwd, 'page-' + String(n) + '.png'), image);
    }
    return child;
  }
  const host = {
    root: '',
    spawn: vi.fn(launch),
    rm,
    kill: vi.fn(),
    statfs: () => Promise.resolve({ type: 0x01021994, blocks: 65536, bsize: 4096, bavail: 1 }),
  };
  beforeEach(async () => {
    host.root = await mkdtemp(join(tmpdir(), 'intake-'));
  });
  afterEach(async () => {
    host.spawn.mockReset();
    await rm(host.root, { recursive: true });
  });
  const viaPort: MaterialReader = (value, signal) => readMaterial(value, signal, host);
  it.each(['doc', 'docx', 'pdf'] as const)(
    'stages the opaque %s bytes and reports stable table and scan identities',
    async (format) => {
      const input =
        format === 'pdf'
          ? pdf
          : readFileSync('tests/support/intake/' + (format === 'doc' ? '14.doc' : '16.docx'));
      const data = Buffer.concat([Buffer.of(0), input, Buffer.of(255)]).subarray(1, -1);
      async function once() {
        let staged: Buffer | undefined;
        host.spawn.mockImplementationOnce((path, args, options) => {
          staged = readFileSync(join(options.cwd, 'source.' + format));
          return launch(path, args, options);
        });
        const result = await viaPort(
          {
            kind: 'file',
            filename: 'private.md.' + format.toUpperCase(),
            bytes: stream(data.subarray(0, 100), data.subarray(100)),
          },
          signal,
        );
        expect(staged?.equals(input)).toBe(true);
        expect(Buffer.from(result.original).equals(input)).toBe(true);
        return result;
      }
      const first = await once();
      expect(first.source).toStrictEqual({
        format,
        bytes: input.length,
        textBytes: 14,
        pages: 2,
        visuals: 2,
      });
      expect(first.input.parts).toMatchObject([
        { id: 1, page: 1, kind: 'table', text: '区\t数\n西\t23' },
        { id: 2, page: 1, kind: 'image' },
        { id: 3, page: 2, kind: 'image' },
      ]);
      await expect(once()).resolves.toStrictEqual(first);
    },
  );
  it.each(['paste', 'file', 'pdf'] as const)(
    'rejects a previously consumed %s after the first reader unlocks',
    async (kind) => {
      const cancel = vi.fn(() => Promise.reject(Error('private')));
      const bytes = new ReadableStream<Uint8Array>(
        {
          start(controller) {
            controller.enqueue(Buffer.from('private prefix'));
            controller.enqueue(kind === 'pdf' ? pdf : Buffer.from('valid suffix'));
          },
          pull(controller) {
            controller.close();
          },
          cancel,
        },
        { highWaterMark: 0 },
      );
      const reader = bytes.getReader();
      expect((await reader.read()).done).toBe(false);
      reader.releaseLock();
      const source =
        kind === 'pdf'
          ? { kind: 'file' as const, filename: 'private.pdf', bytes }
          : streamed(bytes, kind);
      await expect(viaPort(source, signal).then(() => 'partial result')).rejects.toMatchObject(
        invalid,
      );
      expect(cancel).toHaveBeenCalledWith(undefined);
      expect(bytes.locked).toBe(false);
      expect(host.spawn).not.toHaveBeenCalled();
    },
  );
  it('stops a mismatched document at format verification and checks the raw file limit first', async () => {
    const bytes = Buffer.alloc(20_971_520, 255);
    host.spawn.mockImplementationOnce(() => {
      const child = new ChildProcess();
      queueMicrotask(() => child.emit('close', 45));
      return child;
    });
    await expect(
      viaPort({ kind: 'file', filename: 'private.pdf', bytes: stream(bytes) }, signal),
    ).rejects.toMatchObject(unsupported);
    expect(host.spawn).toHaveBeenCalledOnce();
  });
  it('discards every part after a corrupt last render and keeps the diagnostic private', async () => {
    host.spawn.mockImplementation((path, args, options) => {
      const child = launch(path, args, options);
      if (args[1] === '2') writeFileSync(join(options.cwd, 'visual.errors'), 'private');
      return child;
    });
    await expect(viaPort(file('private.pdf', pdf), signal)).rejects.toMatchObject({
      status: 422,
      code: 'conversion-failed',
      message: 'conversion-failed',
    });
    expect(host.spawn.mock.calls.at(-1)?.[1]).toEqual(['page', '2']);
  });
  it('refuses contention before pulling a second body and propagates cancellation', async () => {
    const controller = new AbortController();
    const child = new ChildProcess();
    host.spawn.mockReturnValueOnce(child);
    const first = viaPort(file('private.pdf', pdf), controller.signal);
    void first.catch(() => undefined);
    await vi.waitFor(() => {
      expect(host.spawn).toHaveBeenCalledOnce();
    });
    const pull = vi.fn(() => {
      throw Error('private');
    });
    const bytes = new ReadableStream<Uint8Array>({ pull }, { highWaterMark: 0 });
    try {
      await expect(
        viaPort({ kind: 'file', filename: 'second.doc', bytes }, signal),
      ).rejects.toMatchObject({ status: 503, code: 'conversion-busy' });
      expect(pull).not.toHaveBeenCalled();
    } finally {
      controller.abort('private');
      child.emit('close', 1);
    }
    await expect(first).rejects.toMatchObject(aborted);
  });
});

it('checks typed and streamed limits before decoding or rejecting a format', async () => {
  await expect(
    read({ kind: 'paste', text: '🌲'.repeat(262_144) + 'x' }, signal),
  ).rejects.toMatchObject(large);
  await expect(read(file('bad.bin', new Uint8Array(20_971_521)), signal)).rejects.toMatchObject(
    large,
  );
  await expect(read(file('note.md.docx.txt.exe'), signal)).rejects.toMatchObject(unsupported);
  await expect(read(file('unknown'), signal)).rejects.toMatchObject(unsupported);
  await expect(read(file('blank.TxT', Buffer.from('   ')), signal)).rejects.toMatchObject(invalid);
  await expect(read({ ...paste, text: '\uD800' }, signal)).rejects.toMatchObject(invalid);
  await expect(
    read(streamed(stream('private' as unknown as Uint8Array), 'file'), signal),
  ).rejects.toMatchObject(invalid);
});

it('cancels a disconnected stream without pulling bytes or passing the private reason', async () => {
  const cancel = vi.fn(() => Promise.reject(new Error('private')));
  const pull = vi.fn();
  const body = new ReadableStream<Uint8Array>({ cancel, pull }, { highWaterMark: 0 });
  await expect(read(streamed(body, 'paste'), AbortSignal.abort('private'))).rejects.toMatchObject(
    aborted,
  );
  expect(pull).not.toHaveBeenCalled();
  expect(cancel).toHaveBeenCalledWith(undefined);
  await expect(read(paste, AbortSignal.abort('private'))).rejects.toMatchObject(aborted);
});
