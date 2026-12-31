import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect } from 'vitest';

const cwd = mkdtempSync(join(tmpdir(), 'word-'));
const driver = join(cwd, 'driver');
export const fixture = (name: string) => readFileSync(new URL('./intake/' + name, import.meta.url));

beforeAll(() => {
  // Compile the confined entry point. Only the external Office boundary is substituted.
  execFileSync(
    '/usr/bin/cc',
    [
      '-Wall',
      '-Wextra',
      '-Werror',
      '-O2',
      'scripts/converter/admit.c',
      'scripts/converter/package.c',
      '-x',
      'c',
      '-',
      '-o',
      driver,
      '-lz',
      '-lexpat',
    ],
    {
      input: '#include <stdio.h>\nint convertWord(const char *format) { return puts(format) < 0; }',
    },
  );
});
afterAll(() => {
  rmSync(cwd, { recursive: true, force: true });
});

export function check(bytes: Buffer, status: number, format = 'doc') {
  writeFileSync(join(cwd, 'source.' + format), bytes);
  const result = spawnSync(driver, [format], { cwd, encoding: 'utf8', timeout: 3000 });
  expect(result.stdout).toBe(status === 0 ? format + '\n' : '');
  expect(result.stderr).toBe('');
  expect(result.status).toBe(status);
}
