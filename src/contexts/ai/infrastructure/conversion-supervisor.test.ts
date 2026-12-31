import { ChildProcess } from 'node:child_process';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { documentText, line, page, png, report } from '../../../../tests/support/pdf-layout';
import { readPaginatedMaterial } from './pdf-material';
import { conversionErrors, convertDocument } from './conversion-supervisor';
import { readPdfPages } from './pdf-pages';

const pdf = { format: 'pdf', bytes: Buffer.from('marker') } as const;
const failed = { status: 422, code: 'conversion-failed' };
const busy = { status: 503, code: 'conversion-busy' };
const large = { status: 413, code: 'material-too-large' };
const mount = { type: 0x01021994, blocks: 65536, bsize: 4096, bavail: 1 };
const signal = new AbortController().signal;
let root: string;

function exit(code = 0) {
  const child = new ChildProcess();
  queueMicrotask(() => {
    if (code === -2) child.emit('error', new Error('marker'));
    child.emit('close', code);
  });
  return child;
}

const spawn = vi.fn((_path: string, [op]: string[], { cwd }: { cwd: string }) => {
  if (op === 'docx') {
    mkdirSync(join(cwd, 'profile'));
    writeFileSync(join(cwd, 'source.pdf'), intermediate);
  } else {
    const file = op === 'page' ? 'page-100.png' : op === 'text' ? 'text.xml' : 'info';
    if (op === 'page') writeFileSync(join(cwd, 'visual.errors'), '');
    if (op === 'text' || op === 'info') writeFileSync(join(cwd, op + '.errors'), '');
    writeFileSync(join(cwd, file), 'result');
  }
  return exit();
});
const host = {
  get root() {
    return root;
  },
  spawn,
  rm,
  statfs: () => Promise.resolve(mount),
  kill: vi.fn(),
};
const read = (caller = signal) => convertDocument(pdf, caller, (run) => run('info'), host);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'supervisor-'));
});
afterEach(async () => {
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await rm(root, { recursive: true });
});

it('uses fresh private profiles, a fixed launcher and generated output names', async () => {
  const word = { ...pdf, format: 'docx' } as const;
  for (const task of ['text', 100] as const) {
    const result = await convertDocument(
      word,
      signal,
      (run) => {
        const cwd = spawn.mock.calls.at(-1)?.[2].cwd ?? '';
        expect(cwd).toMatch(/mindsprout-convert-[a-zA-Z0-9]{6}$/);
        expect(statSync(cwd).mode & 0o777).toBe(0o700);
        expect(readdirSync(cwd).sort()).toEqual(['profile', 'source.docx', 'source.pdf']);
        return run(task);
      },
      host,
    );
    expect(result.toString()).toBe('result');
    expect(await readdir(root)).toEqual([]);
  }
  const cwd = spawn.mock.calls[0]?.[2].cwd;
  expect(cwd).not.toBe(spawn.mock.calls[2]?.[2].cwd);
  expect(spawn).toHaveBeenCalledWith('/opt/material/launch', ['docx'], {
    cwd,
    detached: true,
    env: {},
    stdio: 'ignore',
  });
  expect(spawn.mock.calls.at(-1)?.[1]).toEqual(['page', '100']);
});

it('sweeps only abandoned workspaces before reuse and fails closed on refused cleanup', async () => {
  mkdirSync(join(root, 'mindsprout-convert-f0rmEr'));
  mkdirSync(join(root, 'mindsprout-other'));
  const remove = vi.spyOn(host, 'rm').mockRejectedValue(new Error('marker'));
  await expect(read()).rejects.toMatchObject(failed);
  expect(spawn).not.toHaveBeenCalled();
  remove.mockRestore();
  await read();
  expect(await readdir(root)).toEqual(['mindsprout-other']);
});

it('holds the slot across reloads and failed cleanup without reading the next source', async () => {
  const remove = vi.spyOn(host, 'rm');
  let refuse!: (reason: Error) => void;
  remove.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        refuse = reject;
      }),
  );
  const first = read();
  await vi.waitFor(() => {
    expect(remove).toHaveBeenCalledOnce();
  });
  vi.resetModules();
  const second = (await import('./conversion-supervisor')).convertDocument;
  const bytes = vi.fn(() => pdf.bytes);
  const source = {
    format: 'pdf' as const,
    get bytes() {
      return bytes();
    },
  };
  await expect(second(source, signal, (run) => run('info'), host)).rejects.toMatchObject(busy);
  expect(bytes).not.toHaveBeenCalled();
  refuse(new Error('marker'));
  await expect(first).rejects.toMatchObject(failed);
  remove.mockRejectedValueOnce(new Error('refused'));
  await expect(read()).rejects.toMatchObject(failed);
  expect(spawn).toHaveBeenCalledTimes(1);
  await read();
  expect(await readdir(root)).toEqual([]);
});

it('refuses early abort, escaped filenames and excess bytes before launch', async () => {
  await expect(read(AbortSignal.abort('marker'))).rejects.toMatchObject(failed);
  const bad = { ...pdf, format: '../source' as 'pdf' };
  await expect(convertDocument(bad, signal, (run) => run(1), host)).rejects.toMatchObject(failed);
  const big = { ...pdf, bytes: new Uint8Array(268435457) };
  await expect(convertDocument(big, signal, (run) => run(1), host)).rejects.toMatchObject(large);
  expect(spawn).not.toHaveBeenCalled();
  expect(await readdir(root)).toEqual([]);
});

it.each([0, 1.5, 101, '../marker' as 'text'])('rejects unsafe output %s', async (task) => {
  await expect(convertDocument(pdf, signal, (run) => run(task), host)).rejects.toMatchObject(
    failed,
  );
  expect(spawn).not.toHaveBeenCalled();
});

it('rejects output links without following them', async () => {
  spawn.mockImplementationOnce((_path, _argv, { cwd }) => {
    symlinkSync(join(cwd, 'source.pdf'), join(cwd, 'info'));
    return exit();
  });
  await expect(read()).rejects.toMatchObject(failed);
  expect(await readdir(root)).toEqual([]);
});

it.each(['disconnect', 'timeout'])(
  'kills the group on %s and awaits delayed close',
  async (reason) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const caller = new AbortController();
    const child = new ChildProcess();
    Object.defineProperty(child, 'pid', { value: 907 });
    const started = new Promise<void>((resolve) => {
      spawn.mockImplementationOnce(() => {
        resolve();
        return child;
      });
    });
    vi.spyOn(host, 'statfs').mockImplementationOnce(() => {
      vi.advanceTimersByTime(12000);
      return Promise.resolve(mount);
    });
    const first = read(caller.signal);
    await started;
    if (reason === 'disconnect') caller.abort('marker');
    else {
      vi.advanceTimersByTime(47999);
      expect(host.kill).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
    }
    expect(host.kill).toHaveBeenCalledWith(-907, 'SIGKILL');
    await expect(read()).rejects.toMatchObject(busy);
    child.emit('close', 0);
    await expect(first).rejects.toMatchObject(failed);
    expect(await readdir(root)).toEqual([]);
    await read();
  },
);

it.each(['parallel', 'orphan'])('refuses %s work and awaits its termination', async (mode) => {
  const readAhead = () =>
    convertDocument(
      pdf,
      signal,
      (run) => {
        void run('info');
        return mode === 'parallel' ? run('info') : Promise.resolve(Buffer.from('early'));
      },
      host,
    );
  await expect(readAhead()).rejects.toMatchObject(failed);
  expect(spawn).toHaveBeenCalledOnce();
  expect(await readdir(root)).toEqual([]);
});

it('erases source and hides launcher and reader diagnostics', async () => {
  const logs = vi.spyOn(process.stderr, 'write');
  spawn.mockImplementationOnce(() => exit(-2));
  const error: unknown = await read().catch((e: unknown) => e);
  expect(error).toMatchObject(failed);
  expect(JSON.stringify(error) + String(error)).not.toContain('marker');
  const reject = () => Promise.reject(new Error('marker'));
  await expect(convertDocument(pdf, signal, reject, host)).rejects.toMatchObject(failed);
  expect(JSON.stringify(logs.mock.calls)).not.toContain('marker');
  expect(await readdir(root)).toEqual([]);
});

it.each([0, 1])(
  'counts original, nested profile and output at 256 MiB + %i bytes',
  async (extra) => {
    spawn.mockImplementationOnce((_path, _argv, { cwd }) => {
      mkdirSync(join(cwd, 'profile'));
      const cache = join(cwd, 'profile', 'cache');
      writeFileSync(cache, '');
      truncateSync(cache, 268435449 + extra);
      writeFileSync(join(cwd, 'info'), 'x');
      writeFileSync(join(cwd, 'info.errors'), '');
      return exit();
    });
    if (extra) await expect(read()).rejects.toMatchObject(large);
    else expect((await read()).toString()).toBe('x');
    expect(await readdir(root)).toEqual([]);
  },
);

it('requires the bounded tmpfs and classifies a converter exhausting it', async () => {
  const probe = vi.spyOn(host, 'statfs');
  probe
    .mockResolvedValueOnce({ ...mount, type: 0 })
    .mockResolvedValueOnce({ ...mount, blocks: 65537 });
  await expect(read()).rejects.toMatchObject(failed);
  await expect(read()).rejects.toMatchObject(failed);
  expect(spawn).not.toHaveBeenCalled();
  probe.mockResolvedValue({ ...mount, bavail: 0 });
  spawn.mockImplementationOnce(() => exit(1));
  await expect(read()).rejects.toMatchObject(large);
  expect(await readdir(root)).toEqual([]);
});

it.each(['disconnect', 'timeout'])(
  'releases on %s between extractions and fences a late reader',
  async (reason) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const caller = new AbortController();
    let resume!: () => void;
    let ready!: () => void;
    const paused = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const rejected = vi.fn();
    const late = vi.fn();
    const first = convertDocument(
      pdf,
      caller.signal,
      async (run) => {
        await run('info');
        ready();
        await gate;
        try {
          return await run('text');
        } catch (error) {
          late(error);
          throw new Error('marker');
        }
      },
      host,
    );
    void first.catch(rejected);
    await paused;
    if (reason === 'disconnect') caller.abort('marker');
    else vi.advanceTimersByTime(60_000);
    try {
      await vi.waitFor(() => {
        expect(rejected).toHaveBeenCalledOnce();
      });
      await expect(first).rejects.toMatchObject(failed);
      expect(await readdir(root)).toEqual([]);
      expect(host.kill).not.toHaveBeenCalled();
      expect(await read()).toEqual(Buffer.from('result'));
    } finally {
      resume();
      await first.catch(() => undefined);
    }
    expect(late).toHaveBeenCalledWith(new Error('conversion-failed'));
    expect(spawn).toHaveBeenCalledTimes(2);
  },
);

it.each(['doc', 'docx'] as const)(
  'maps only an explicit %s refusal to unsupported material before extraction',
  async (format) => {
    const extract = vi.fn();
    spawn.mockImplementationOnce(() => exit(43));
    await expect(convertDocument({ ...pdf, format }, signal, extract, host)).rejects.toMatchObject({
      status: 422,
      code: 'unsupported-material',
      message: 'unsupported-material',
    });
    expect(extract).not.toHaveBeenCalled();
    expect(await readdir(root)).toEqual([]);
    spawn.mockImplementationOnce(() => exit(43));
    await expect(read()).rejects.toMatchObject(failed);
  },
);

it.each(['doc', 'docx'] as const)(
  'admits 20 MiB of %s to inspection and refuses one byte more before launch',
  async (format) => {
    const inspect = (bytes: Uint8Array) =>
      convertDocument({ format, bytes }, signal, (run) => run('info'), host);
    const raw = new Uint8Array(20_971_521);
    spawn.mockImplementationOnce(() => exit(43));
    await expect(inspect(raw.subarray(1))).rejects.toMatchObject({ code: 'unsupported-material' });
    await expect(inspect(raw)).rejects.toMatchObject(large);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(await readdir(root)).toEqual([]);
  },
);

it('classifies DOCX expansion separately from other failures and never leaks diagnostics', async () => {
  const extract = vi.fn();
  for (const [status, expected] of [
    [44, large],
    [1, failed],
    [42, failed],
  ] as const) {
    spawn.mockImplementationOnce(() => exit(status));
    const result = convertDocument({ ...pdf, format: 'docx' }, signal, extract, host);
    await expect(result).rejects.toMatchObject({ ...expected, message: expected.code });
    expect(extract).not.toHaveBeenCalled();
    expect(await readdir(root)).toEqual([]);
  }
  spawn.mockImplementationOnce(() => exit(44));
  await expect(read()).rejects.toMatchObject(failed);
});

it('stages exactly 20 MiB of PDF and rejects one extra byte before reading', async () => {
  const bytes = new Uint8Array(20_971_521);
  const inspect = (raw: Uint8Array) =>
    convertDocument({ format: 'pdf', bytes: raw }, signal, (run) => run('info'), host);
  expect((await inspect(bytes.subarray(1))).toString()).toBe('result');
  await expect(inspect(bytes)).rejects.toMatchObject(large);
  expect(spawn).toHaveBeenCalledOnce();
});

it.each([
  ['info', 45, '', 'unsupported-material'],
  ['info', 1, 'Command Line Error: Incorrect password\n', 'unsupported-material'],
  ['info', 0, 'Syntax Error: damaged marker', 'conversion-failed'],
  ['text', 0, 'Syntax Error (88): marker', 'conversion-failed'],
  ['text', 1, 'Command Line Error: Incorrect password\n', 'conversion-failed'],
] as const)(
  'discards incomplete %s output and classifies status %i privately',
  async (task, status, diagnostic, code) => {
    spawn.mockImplementationOnce((_path, _args, { cwd }) => {
      writeFileSync(join(cwd, task + '.errors'), diagnostic);
      writeFileSync(join(cwd, task === 'text' ? 'text.xml' : 'info'), 'partial marker');
      return exit(status);
    });
    await expect(convertDocument(pdf, signal, (run) => run(task), host)).rejects.toMatchObject({
      status: 422,
      code,
      message: code,
    });
    expect(await readdir(root)).toEqual([]);
  },
);

it('maps actual reader refusals through cleanup and never trusts a caller-supplied error', async () => {
  for (const [info, error] of [
    ['Pages: 101\nEncrypted: no\n', large],
    ['Pages: 1\nEncrypted: yes\n', { status: 422, code: 'unsupported-material' }],
    ['private', failed],
  ] as const) {
    spawn.mockImplementationOnce((_path, _args, { cwd }) => {
      writeFileSync(join(cwd, 'info'), info);
      writeFileSync(join(cwd, 'info.errors'), '');
      return exit();
    });
    await expect(convertDocument(pdf, signal, readPdfPages, host)).rejects.toMatchObject({
      ...error,
      message: error.code,
    });
    expect(await readdir(root)).toEqual([]);
  }
  await expect(
    convertDocument(
      pdf,
      signal,
      () => Promise.reject(Object.assign(new Error('marker'), large)),
      host,
    ),
  ).rejects.toMatchObject(failed);
});

it('requires the private diagnostic file even on a successful extraction', async () => {
  spawn.mockImplementationOnce((_path, _args, { cwd }) => {
    writeFileSync(join(cwd, 'info'), 'marker');
    return exit();
  });
  await expect(read()).rejects.toMatchObject(failed);
  expect(await readdir(root)).toEqual([]);
});

it('collects confined drawing reports, images and renders with no shared diagnostics', async () => {
  const outputs: Buffer[] = [];
  for (let i = 0; i < 5; i++)
    spawn.mockImplementationOnce((_path, [op, page = ''], { cwd }) => {
      const file =
        op === 'marks'
          ? 'marks-' + page + '.svg'
          : op === 'images'
            ? 'images'
            : 'page-' + page + '.png';
      writeFileSync(join(cwd, 'visual.errors'), '', { flag: 'wx' });
      writeFileSync(join(cwd, file), file);
      return exit();
    });
  await convertDocument(
    pdf,
    signal,
    async (run) => {
      for (const task of ['images', 'marks:1', 1, 'marks:100', 100] as const)
        outputs.push(await run(task));
    },
    host,
  );
  expect(outputs.map((b) => b.toString())).toEqual([
    'images',
    'marks-1.svg',
    'page-1.png',
    'marks-100.svg',
    'page-100.png',
  ]);
  expect(spawn.mock.calls.map(([, args]) => args)).toEqual([
    ['images'],
    ['marks', '1'],
    ['page', '1'],
    ['marks', '100'],
    ['page', '100'],
  ]);
  expect(await readdir(root)).toEqual([]);
});

it.each(['images', 'marks:4', 4] as const)(
  'rejects visual output %s even after exit zero with a diagnostic',
  async (task) => {
    spawn.mockImplementationOnce((_path, _args, { cwd }) => {
      writeFileSync(join(cwd, 'visual.errors'), 'private');
      for (const file of ['images', 'marks-4.svg', 'page-4.png'])
        writeFileSync(join(cwd, file), 'partial');
      return exit();
    });
    await expect(convertDocument(pdf, signal, (run) => run(task), host)).rejects.toMatchObject({
      ...failed,
      message: failed.code,
    });
  },
);

it('rejects a PNG over 32 MiB before buffering, even inside the workspace budget', async () => {
  spawn.mockImplementationOnce((_path, _args, { cwd }) => {
    writeFileSync(join(cwd, 'visual.errors'), '');
    writeFileSync(join(cwd, 'page-1.png'), '');
    truncateSync(join(cwd, 'page-1.png'), 33_554_433);
    return exit();
  });
  await expect(convertDocument(pdf, signal, (run) => run(1), host)).rejects.toMatchObject(large);
});

it('propagates only the reader’s fixed blank error through cleanup', async () => {
  await expect(
    convertDocument(pdf, signal, () => Promise.reject(conversionErrors.blank), host),
  ).rejects.toMatchObject({ status: 400, code: 'invalid-material' });
  expect(await readdir(root)).toEqual([]);
});

it('does not buffer excess drawing reports and erases them before the next step', async () => {
  spawn.mockImplementationOnce((_path, _args, { cwd }) => {
    writeFileSync(join(cwd, 'visual.errors'), '');
    writeFileSync(join(cwd, 'marks-1.svg'), '');
    truncateSync(join(cwd, 'marks-1.svg'), 4194305);
    return exit();
  });
  await convertDocument(
    pdf,
    signal,
    async (run) => {
      expect(await run('marks:1')).toEqual(Buffer.alloc(0));
      expect(readdirSync(spawn.mock.calls[0]?.[2].cwd ?? '')).toEqual(['source.pdf']);
    },
    host,
  );
});

it.each(['marks:0', 'marks:101', 'marks:01', 'marks:1.5', 'marks:1/2'])(
  'rejects a noncanonical drawing selector %s before launch',
  async (task) => {
    await expect(
      convertDocument(pdf, signal, (run) => run(task as 'marks:1'), host),
    ).rejects.toMatchObject(failed);
    expect(spawn).not.toHaveBeenCalled();
  },
);

const intermediate = readFileSync('tests/support/intake/11.pdf');
const rendered = png();
const officeSources = [
  { format: 'doc', bytes: readFileSync('tests/support/intake/14.doc') },
  { format: 'docx', bytes: readFileSync('tests/support/intake/16.docx') },
] as const;

function office(_path: string, [op]: string[], { cwd }: { cwd: string }) {
  if (op === 'doc' || op === 'docx') {
    mkdirSync(join(cwd, 'profile'), 0o700);
    writeFileSync(join(cwd, 'source.pdf'), intermediate);
  } else {
    const diagnostic = op === 'text' || op === 'info' ? op : 'visual';
    writeFileSync(join(cwd, diagnostic + '.errors'), '', { flag: 'wx' });
    if (op === 'info') writeFileSync(join(cwd, 'info'), report(1));
    if (op === 'text')
      writeFileSync(join(cwd, 'text.xml'), documentText(page(line(64, 109, ['中文', 'diagram']))));
    if (op === 'images')
      writeFileSync(join(cwd, 'images'), 'page   num  type \n-----\n1 0 image\n');
    if (op === 'page') writeFileSync(join(cwd, 'page-1.png'), rendered);
  }
  return exit();
}

it.each(officeSources)(
  'converts $format once per private job and reads the same parts as PDF',
  async (source) => {
    const launcher = vi.fn(office);
    const jobs = { ...host, spawn: launcher };
    const direct = await readPaginatedMaterial(
      { format: 'pdf', bytes: intermediate },
      signal,
      jobs,
    );
    expect(direct).toStrictEqual({
      kind: 'whole',
      pages: 1,
      parts: [
        { kind: 'text', id: 1, page: 1, text: '中文 diagram' },
        {
          kind: 'image',
          id: 2,
          page: 1,
          mediaType: 'image/png',
          width: 1132,
          height: 1600,
          bytes: rendered,
        },
      ],
    });
    const workspaces = new Set<string>();
    for (let attempt = 0; attempt < 2; attempt++) {
      let staged: Buffer | undefined;
      launcher.mockClear().mockImplementationOnce((path, args, options) => {
        staged = readFileSync(join(options.cwd, 'source.' + source.format));
        return office(path, args, options);
      });
      await expect(readPaginatedMaterial(source, signal, jobs)).resolves.toStrictEqual(direct);
      expect(staged?.equals(source.bytes)).toBe(true);
      expect(launcher.mock.calls.map(([, args]) => args)).toEqual([
        [source.format],
        ['info'],
        ['text'],
        ['images'],
        ['page', '1'],
      ]);
      const cwd = launcher.mock.calls[0]?.[2].cwd ?? '';
      expect(launcher).toHaveBeenCalledWith('/opt/material/launch', [source.format], {
        cwd,
        detached: true,
        env: {},
        stdio: 'ignore',
      });
      expect(launcher.mock.calls.every(([, , opts]) => opts.cwd === cwd)).toBe(true);
      workspaces.add(cwd);
      expect(await readdir(root)).toEqual([]);
    }
    expect(workspaces.size).toBe(2);
  },
);

it.each([
  ['missing', undefined],
  ['zero bytes', Buffer.alloc(0)],
  ['truncated trailer', intermediate.subarray(0, -3)],
  ['missing xref offset', Buffer.from('%PDF-1.7\nstartxref\n%%EOF\n')],
  ['bad xref offset', Buffer.from('%PDF-1.7\nstartxref\n77777\n%%EOF\n')],
] as const)('does not start extraction after Writer reports success with %s', async (_, bytes) => {
  const launcher = vi.fn(office).mockImplementationOnce((_path, _args, { cwd }) => {
    if (bytes) writeFileSync(join(cwd, 'source.pdf'), bytes);
    return exit();
  });
  await expect(
    readPaginatedMaterial(officeSources[0], signal, { ...host, spawn: launcher }).then(
      () => 'partial result',
    ),
  ).rejects.toMatchObject({ ...failed, message: failed.code });
  expect(launcher).toHaveBeenCalledOnce();
  expect(await readdir(root)).toEqual([]);
});

it.each([
  [45, ''],
  [1, 'Command Line Error: Incorrect password\n'],
  [0, ''],
] as const)(
  'reports a bad intermediate PDF as conversion failure for info exit %i',
  async (status, diagnostic) => {
    const launcher = vi
      .fn(office)
      .mockImplementationOnce(office)
      .mockImplementationOnce((_path, _args, { cwd }) => {
        writeFileSync(join(cwd, 'info.errors'), diagnostic);
        writeFileSync(join(cwd, 'info'), 'Pages: 1\nEncrypted: yes\n');
        return exit(status);
      });
    await expect(
      readPaginatedMaterial(officeSources[1], signal, { ...host, spawn: launcher }),
    ).rejects.toMatchObject({ ...failed, message: failed.code });
    expect(launcher).toHaveBeenCalledTimes(2);
    expect(await readdir(root)).toEqual([]);
  },
);

it('limits uploaded bytes separately from the intermediate PDF and private workspace', async () => {
  const source = officeSources[0];
  // Padding before the final startxref leaves the actual object and xref offsets intact.
  const trailer = intermediate.lastIndexOf('\nstartxref');
  const padded = Buffer.concat([
    intermediate.subarray(0, trailer),
    Buffer.alloc(20_971_521 - intermediate.length, 32),
    intermediate.subarray(trailer),
  ]);
  const launcher = vi.fn(office).mockImplementationOnce((_path, _args, { cwd }) => {
    writeFileSync(join(cwd, 'source.pdf'), padded);
    return exit();
  });
  const jobs = { ...host, spawn: launcher };
  await expect(
    readPaginatedMaterial({ format: 'pdf', bytes: padded }, signal, jobs),
  ).rejects.toMatchObject(large);
  expect(launcher).not.toHaveBeenCalled();
  const result = await readPaginatedMaterial(source, signal, jobs);
  expect(result.parts.map((p) => p.kind)).toEqual(['text', 'image']);
  launcher.mockClear().mockImplementationOnce((_path, _args, { cwd }) => {
    const file = join(cwd, 'source.pdf');
    writeFileSync(file, intermediate);
    truncateSync(file, 268435457 - source.bytes.length);
    return exit();
  });
  await expect(readPaginatedMaterial(source, signal, jobs)).rejects.toMatchObject(large);
  expect(launcher).toHaveBeenCalledOnce();
  expect(await readdir(root)).toEqual([]);
});

it.each([43, 44, 1] as const)(
  'preserves Word admission or conversion refusal %i without reading its output',
  async (code) => {
    const launcher = vi.fn(office).mockImplementationOnce((_path, _args, { cwd }) => {
      writeFileSync(join(cwd, 'source.pdf'), intermediate);
      return exit(code);
    });
    const expected =
      code === 43 ? { status: 422, code: 'unsupported-material' } : code === 44 ? large : failed;
    await expect(
      readPaginatedMaterial(officeSources[1], signal, { ...host, spawn: launcher }),
    ).rejects.toMatchObject({ ...expected, message: expected.code });
    expect(launcher).toHaveBeenCalledOnce();
    expect(await readdir(root)).toEqual([]);
  },
);

it('discards converted text when its final page render fails', async () => {
  const launcher = vi.fn((path: string, args: string[], options: { cwd: string }) => {
    const child = office(path, args, options);
    if (args[0] === 'page') writeFileSync(join(options.cwd, 'visual.errors'), 'private marker');
    return child;
  });
  await expect(
    readPaginatedMaterial(officeSources[1], signal, { ...host, spawn: launcher }),
  ).rejects.toMatchObject({ ...failed, message: failed.code });
  expect(launcher.mock.calls.at(-1)?.[1]).toEqual(['page', '1']);
  expect(await readdir(root)).toEqual([]);
});

it('discards the intermediate immediately on cancellation at Writer completion', async () => {
  const controller = new AbortController();
  const launcher = vi.fn(office).mockImplementationOnce((...args) => {
    const child = office(...args);
    queueMicrotask(() => {
      controller.abort('private marker');
    });
    return child;
  });
  await expect(
    readPaginatedMaterial(officeSources[0], controller.signal, { ...host, spawn: launcher }),
  ).rejects.toMatchObject({ ...failed, message: failed.code });
  expect(launcher).toHaveBeenCalledOnce();
  expect(await readdir(root)).toEqual([]);
});
