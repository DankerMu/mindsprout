import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { lstat, mkdtemp, open, readdir, readFile, rm, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { materialLimits } from '../application/material-input';

interface Host {
  root: string;
  spawn(path: string, argv: string[], options: SpawnOptions & { cwd: string }): ChildProcess;
  statfs(path: string): Promise<{ type: number; bsize: number; blocks: number; bavail: number }>;
  kill(pid: number, signal: 'SIGKILL'): void;
  rm: typeof rm;
}

interface Source {
  format: 'doc' | 'docx' | 'pdf';
  bytes: Uint8Array;
}
export type ConversionStep = (
  task: 'info' | 'text' | 'images' | `marks:${number}` | number,
) => Promise<Buffer>;
export const maxImageBytes = 32 * 1024 * 1024;
const LIMIT = 256 * 1024 * 1024;
// Compare by identity at the job boundary. Arbitrary child or callback errors are never trusted.
const unsupportedCode = 'unsupported-material';
export const conversionErrors = {
  blank: rejection(400),
  overflow: rejection(413),
  unsupported: Object.assign(new Error(unsupportedCode), { code: unsupportedCode, status: 422 }),
  failure: rejection(422),
};
const { overflow, unsupported } = conversionErrors;
const failure = new Error('conversion-failed');
// The standalone container has one Node process. All bundles in that process must share admission.
const slot = Symbol.for('mindsprout.conversion');
const owner: NodeJS.Process & { [slot]?: boolean } = process;

function rejection(status: 400 | 413 | 422 | 503) {
  const code = {
    400: 'invalid-material',
    413: 'material-too-large',
    422: 'conversion-failed',
    503: 'conversion-busy',
  }[status];
  return Object.assign(new Error(code), { code, status });
}

async function prepare(host: Host) {
  const fs = await host.statfs(host.root);
  // TMPFS_MAGIC. Without the kernel backstop a child could fill the disk between checks.
  if (fs.type !== 0x01021994 || fs.bsize * fs.blocks > LIMIT || fs.blocks === 0) throw failure;
  for (const item of await readdir(host.root, { withFileTypes: true })) {
    if (item.isDirectory() && /^mindsprout-convert-[a-zA-Z0-9]{6}$/.test(item.name)) {
      await host.rm(join(host.root, item.name), { recursive: true });
    }
  }
  return mkdtemp(join(host.root, 'mindsprout-convert-'));
}

// Block usage alone misses sparse files. Reject links and non-regular outputs before reading.
async function checkSize(cwd: string, signal: AbortSignal) {
  let bytes = 0;
  for (const entry of await readdir(cwd, { recursive: true, withFileTypes: true })) {
    signal.throwIfAborted();
    if (entry.isDirectory()) continue;
    const file = await lstat(join(entry.parentPath, entry.name));
    if (!file.isFile() || file.nlink !== 1) throw failure;
    bytes += file.size;
    if (bytes > LIMIT) throw overflow;
  }
}

async function checkDiagnostics(cwd: string, op: string, status: number | null) {
  const report = await open(join(cwd, op + '.errors'));
  try {
    // Read at most one fixed message plus a byte, even on very noisy failures.
    const password = 'Command Line Error: Incorrect password\n';
    const { bytesRead, buffer } = await report.read(Buffer.alloc(password.length + 1));
    if (op === 'info' && status === 1 && buffer.toString('utf8', 0, bytesRead) === password)
      throw unsupported;
    if (bytesRead) throw failure;
  } finally {
    await report.close();
  }
}

function checkWordExit(op: string | undefined, status: number | null) {
  if ((op === 'doc' || op === 'docx') && status === 43) throw unsupported;
  if (op === 'docx' && status === 44) throw overflow;
}

async function checkResult(host: Host, cwd: string, op: string | undefined, status: number | null) {
  if (status !== 0 && (await host.statfs(cwd)).bavail === 0) throw overflow;
  if (op === 'info' && status === 45) throw unsupported;
  if (op === 'info' || op === 'text') {
    await checkDiagnostics(cwd, op, status);
  }
  if (op && ['images', 'marks', 'page'].includes(op)) {
    await checkDiagnostics(cwd, 'visual', status);
    await rm(join(cwd, 'visual.errors'));
  }
  checkWordExit(op, status);
  if (status !== 0) throw failure;
}

async function launch(host: Host, cwd: string, argv: string[], signal: AbortSignal) {
  signal.throwIfAborted();
  const child = host.spawn('/opt/material/launch', argv, {
    cwd,
    detached: true,
    env: {} as NodeJS.ProcessEnv, // Next requires NODE_ENV on the parent. Pass nothing to the child.
    stdio: 'ignore',
  });
  const stop = () => {
    if (!child.pid) return;
    try {
      host.kill(-child.pid, 'SIGKILL');
    } catch {
      // The group may have already exited. Still await close.
      child.kill('SIGKILL');
    }
  };
  signal.addEventListener('abort', stop, { once: true });
  // The launcher allows threads only. A close after group termination accounts for every thread.
  const status = await new Promise<number | null>((resolve) => {
    let failed = false;
    child.once('error', () => {
      failed = true;
    });
    child.once('close', (code) => {
      resolve(failed ? null : code);
    });
  });
  signal.removeEventListener('abort', stop);
  signal.throwIfAborted();
  await checkSize(cwd, signal);
  await checkResult(host, cwd, argv[0], status);
}

async function extract(
  host: Host,
  cwd: string,
  task: Parameters<ConversionStep>[0],
  signal: AbortSignal,
) {
  if (task === 'info' || task === 'text') {
    await launch(host, cwd, [task], signal);
    return readFile(join(cwd, task === 'text' ? 'text.xml' : task), { signal });
  }
  const [args, file] = visualOutput(task);
  await launch(host, cwd, args, signal);
  const path = join(cwd, file);
  const { size } = await lstat(path);
  if (typeof task === 'number' && size > maxImageBytes) throw overflow;
  // A very large drawing report is ambiguous. Retain the full render instead.
  const bytes =
    typeof task === 'string' && size > 4 * 1024 * 1024
      ? Buffer.alloc(0)
      : await readFile(path, { signal });
  await rm(path);
  return bytes;
}

function visualOutput(task: Parameters<ConversionStep>[0]): [string[], string] {
  if (task === 'images') return [['images'], 'images'];
  const render = typeof task === 'number';
  const page = render ? String(task) : /^marks:(\d{1,3})$/u.exec(task)?.[1];
  if (!page || !/^(?:[1-9]\d?|100)$/u.test(page)) throw failure;
  return render
    ? [['page', page], 'page-' + page + '.png']
    : [['marks', page], 'marks-' + page + '.svg'];
}

// Poppler can recover a truncated PDF. Require Writer's final cross-reference
// pointer and end marker before handing the file to the confined PDF tools.
async function checkWriterOutput(cwd: string) {
  const file = await open(join(cwd, 'source.pdf'));
  try {
    const { size } = await file.stat();
    const position = Math.max(0, size - 64);
    const { bytesRead, buffer } = await file.read(Buffer.alloc(64), 0, 64, position);
    const trailer = /\nstartxref\s+(\d+)\s+%%EOF\s*$/u.exec(
      buffer.toString('latin1', 0, bytesRead),
    );
    if (!trailer || Number(trailer[1]) >= position + trailer.index || !Number(trailer[1]))
      throw failure;
  } finally {
    await file.close();
  }
}

async function stage(host: Host, cwd: string, source: Source, signal: AbortSignal) {
  signal.throwIfAborted();
  const { format, bytes } = source;
  if (!['pdf', 'doc', 'docx'].includes(format)) throw failure;
  if (bytes.byteLength > materialLimits.file) throw overflow;
  try {
    await writeFile(join(cwd, 'source.' + format), bytes, { signal, flag: 'wx', mode: 0o600 });
  } catch (error) {
    throw (error as NodeJS.ErrnoException).code === 'ENOSPC' ? overflow : failure;
  }
  if (format === 'pdf') return false;
  await launch(host, cwd, [format], signal);
  await checkWriterOutput(cwd);
  return true;
}

// The reader receives only in-memory results. Fence even an escaped or unawaited extraction.
async function consume<T>(
  host: Host,
  cwd: string,
  signal: AbortSignal,
  read: (run: ConversionStep, signal: AbortSignal) => Promise<T>,
) {
  signal.throwIfAborted();
  const done = new AbortController();
  const lifetime = AbortSignal.any([signal, done.signal]);
  let pending: Promise<Buffer> | undefined;
  const run: ConversionStep = (task) => {
    if (lifetime.aborted || pending) throw failure;
    pending = extract(host, cwd, task, lifetime);
    void pending.then(
      () => {
        pending = undefined;
      },
      () => {
        done.abort();
      },
    );
    return pending;
  };
  try {
    // A reader may stall between calls. Observe its eventual rejection even if abort wins.
    const result = await new Promise<T>((resolve, reject) => {
      lifetime.addEventListener(
        'abort',
        () => {
          reject(failure);
        },
        { once: true },
      );
      void read(run, lifetime).then(resolve, reject);
    });
    if (pending) throw failure;
    return result;
  } finally {
    done.abort();
    await pending;
  }
}

function conversionError(error: unknown, aborted: boolean, intermediate: boolean) {
  if (aborted) return rejection(422);
  // After Word admission, an unsupported PDF means Writer produced bad output.
  if (error === conversionErrors.blank || (!intermediate && error === unsupported)) return error;
  return rejection(error === overflow ? 413 : 422);
}

// A streamed source can be refused before any bytes are pulled. Recheck atomically
// at conversion because another job may have started during upload.
export function requireConversionSlot() {
  if (owner[slot]) throw rejection(503);
}

export async function convertDocument<T>(
  source: Source,
  signal: AbortSignal,
  read: (run: ConversionStep, signal: AbortSignal) => Promise<T>,
  host: Host = { root: '/tmp', spawn, statfs, kill: process.kill.bind(process), rm },
): Promise<T> {
  requireConversionSlot();
  owner[slot] = true;
  const deadline = new AbortController();
  const end = performance.now() + 60_000;
  const timer = setTimeout(() => {
    deadline.abort();
  }, 60_000);
  const active = AbortSignal.any([signal, deadline.signal]);
  let intermediate = false;
  try {
    active.throwIfAborted();
    const cwd = await prepare(host);
    let result: T;
    try {
      intermediate = await stage(host, cwd, source, active);
      result = await consume(host, cwd, active, read);
    } finally {
      await host.rm(cwd, { recursive: true });
    }
    if (active.aborted || performance.now() >= end) throw failure;
    return result;
  } catch (error) {
    throw conversionError(error, active.aborted, intermediate);
  } finally {
    clearTimeout(timer);
    owner[slot] = false;
  }
}
