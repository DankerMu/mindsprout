import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { lstat, mkdtemp, readdir, readFile, rm, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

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
type Extract = (task: 'info' | 'text' | 'images' | number) => Promise<Buffer>;
const LIMIT = 256 * 1024 * 1024;
const overflow = new Error('material-too-large');
const unsupported = new Error('unsupported-material');
const failure = new Error('conversion-failed');
// The standalone container has one Node process. All bundles in that process must share admission.
const slot = Symbol.for('mindsprout.conversion');
const owner: NodeJS.Process & { [slot]?: boolean } = process;

function rejection(status: 413 | 422 | 503) {
  const code = { 413: 'material-too-large', 422: 'conversion-failed', 503: 'conversion-busy' }[
    status
  ];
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
  // Only the confined Word validators own these exit statuses. Poppler codes are unrelated.
  if ((argv[0] === 'doc' || argv[0] === 'docx') && status === 43) throw unsupported;
  if (argv[0] === 'docx' && status === 44) throw overflow;
  if (status !== 0) throw (await host.statfs(cwd)).bavail === 0 ? overflow : failure;
}

async function extract(host: Host, cwd: string, task: Parameters<Extract>[0], signal: AbortSignal) {
  if (typeof task === 'number') {
    if (!Number.isInteger(task) || task < 1 || task > 100) throw failure;
    await launch(host, cwd, ['page', String(task)], signal);
    return readFile(join(cwd, `page-${String(task)}.png`), { signal });
  }
  if (!['info', 'text', 'images'].includes(task)) throw failure;
  await launch(host, cwd, [task], signal);
  return readFile(join(cwd, task === 'text' ? 'text.xml' : task), { signal });
}

async function stage(host: Host, cwd: string, source: Source, signal: AbortSignal) {
  signal.throwIfAborted();
  const { format, bytes } = source;
  if (!['pdf', 'doc', 'docx'].includes(format)) throw failure;
  if (bytes.byteLength > (format === 'pdf' ? LIMIT : 20 * 1024 * 1024)) throw overflow;
  try {
    await writeFile(join(cwd, 'source.' + format), bytes, { signal, flag: 'wx', mode: 0o600 });
  } catch (error) {
    throw (error as NodeJS.ErrnoException).code === 'ENOSPC' ? overflow : failure;
  }
  if (format !== 'pdf') await launch(host, cwd, [format], signal);
}

// The reader receives only in-memory results. Fence even an escaped or unawaited extraction.
async function consume<T>(
  host: Host,
  cwd: string,
  signal: AbortSignal,
  read: (run: Extract, signal: AbortSignal) => Promise<T>,
) {
  signal.throwIfAborted();
  const done = new AbortController();
  const lifetime = AbortSignal.any([signal, done.signal]);
  let pending: Promise<Buffer> | undefined;
  const run: Extract = (task) => {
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

export async function convertDocument<T>(
  source: Source,
  signal: AbortSignal,
  read: (run: Extract, signal: AbortSignal) => Promise<T>,
  host: Host = { root: '/tmp', spawn, statfs, kill: process.kill.bind(process), rm },
): Promise<T> {
  if (owner[slot]) throw rejection(503);
  owner[slot] = true;
  const deadline = new AbortController();
  const end = performance.now() + 60_000;
  const timer = setTimeout(() => {
    deadline.abort();
  }, 60_000);
  const active = AbortSignal.any([signal, deadline.signal]);
  try {
    active.throwIfAborted();
    const cwd = await prepare(host);
    let result: T;
    try {
      await stage(host, cwd, source, active);
      result = await consume(host, cwd, active, read);
    } finally {
      await host.rm(cwd, { recursive: true });
    }
    if (active.aborted || performance.now() >= end) throw failure;
    return result;
  } catch (error) {
    if (error === unsupported && !active.aborted) {
      const code = unsupported.message;
      throw Object.assign(new Error(code), { code, status: 422 });
    }
    throw rejection(error === overflow && !active.aborted ? 413 : 422);
  } finally {
    clearTimeout(timer);
    owner[slot] = false;
  }
}
