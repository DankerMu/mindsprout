import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const cwd = mkdtempSync(join(tmpdir(), 'word-'));
const driver = join(cwd, 'driver');
const fixture = (name: string) => readFileSync(new URL('./intake/' + name, import.meta.url));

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
      '-x',
      'c',
      '-',
      '-o',
      driver,
    ],
    {
      input: '#include <stdio.h>\nint convertWord(const char *format) { return puts(format) < 0; }',
    },
  );
});
afterAll(() => {
  rmSync(cwd, { recursive: true, force: true });
});

function check(bytes: Buffer, status: number, format = 'doc') {
  writeFileSync(join(cwd, 'source.' + format), bytes);
  const result = spawnSync(driver, [format], { cwd, encoding: 'utf8', timeout: 3000 });
  expect(result.stdout).toBe(status === 0 ? format + '\n' : '');
  expect(result.stderr).toBe('');
  expect(result.status).toBe(status);
}

it('admits genuine binary Word streams and refuses a DOCX renamed to 会议.DOC', async () => {
  for (const [source, code] of [
    ['01.doc', 0],
    ['03.docx', 43],
  ] as const) {
    const upload = new File([new Uint8Array(fixture(source))], '会议.DOC', {
      type: 'application/octet-stream',
    });
    check(Buffer.from(await upload.arrayBuffer()), code);
  }
  for (const name of ['02.doc', '14.doc', '15.doc']) check(fixture(name), 0);
  check(fixture('03.docx'), 0, 'docx');
});

// Locked fixture 01.doc stores the FIB in mini sector 7, with 1Table in FAT sector 4.
const original = fixture('01.doc');
const fib = 2496;
const root = 17408;
const word = 18048;
const table = 17792;

function changed(edit: (bytes: Buffer) => void) {
  const bytes = Buffer.from(original);
  edit(bytes);
  return bytes;
}

function rename(offset: number, name: string) {
  return changed((bytes) => {
    bytes.write(name + '\0', offset, 'utf16le');
    bytes.writeUInt16LE((name.length + 1) * 2, offset + 64);
  });
}

it('refuses other compound formats, encryption, obfuscation and write passwords before Office', () => {
  check(rename(word, 'Workbook'), 43);
  check(
    changed((b) => b.writeUInt16LE(0, fib)),
    43,
  );
  for (const flag of [0x100, 0x8000, 0x800])
    check(
      changed((b) => b.writeUInt16LE(b.readUInt16LE(fib + 10) | flag, fib + 10)),
      43,
    );
});

it('never accepts macros, protected packages or unsafe storage names', () => {
  for (const name of [
    'mACros',
    'VBA',
    'EncryptedPackage',
    '../x',
    'a\\b',
    '..',
    'file:stream',
    'ab\0x',
  ])
    check(rename(root + 128, name), 43);
});

it('refuses a missing or empty selected table and malformed Word structures', () => {
  check(rename(table, '0Table'), 1);
  check(
    changed((b) => b.writeUInt16LE(0, fib + 32)),
    1,
  );
  check(
    changed((b) => b.fill(0, 2560, 2560 + 10659)),
    1,
  );
  check(
    changed((b) => b.writeUInt32LE(4096, word + 120)),
    1,
  );
  check(original.subarray(0, 256), 1);
});

it('rejects broken, cyclic or aliased FAT, mini FAT, DIFAT and directory chains', () => {
  for (const [offset, value] of [
    [512 + 4 * 4, 4],
    [512 + 4 * 4, 0xfffffffe],
    [512 + 4 * 24, 25],
    [512 + 4 * 33, 0xffffffff],
    [1536 + 7 * 4, 7],
    [1536 + 7 * 4, 0],
    [1536 + 7 * 4, 1000],
    [word + 116, 3],
    [68, 0],
    [72, 0xffffffff],
    [76, 70],
    [root + 76, 0],
    [root + 76, 5],
    [word + 68, 5],
    [root + 120, 64],
    [word + 124, 1],
    [44, 0xffffffff],
    [60, 0],
  ] as const)
    check(
      changed((b) => b.writeUInt32LE(value, offset)),
      1,
    );
});

it('rejects impossible allocation counts, unowned chains and invalid text ranges', () => {
  // 01.doc's CLX holds a single text run at table offset 8926.
  for (const [offset, value] of [
    [64, 0xffffffff],
    [512 + 4, 1],
    [2560 + 8926 + 9, 0xffffffff],
    [2560 + 8926 + 15, 999999],
  ] as const) {
    const bytes = changed((b) => b.writeUInt32LE(value, offset));
    check(bytes, 1);
  }
});

it('requires a valid CFB header and regular storage markers', () => {
  for (const offset of [8, 34, 39, 512 + 4 * 35]) {
    check(
      changed((bytes) => {
        bytes[offset] = 1;
      }),
      1,
    );
  }
});

it('detects a nested macro storage before giving the document to Office', () => {
  // The spare directory entry becomes a new last sibling, with a Macros child.
  const nested = rename(root + 7 * 128, 'ObjectPool');
  nested.writeUInt32LE(7, root + 6 * 128 + 72);
  nested[root + 7 * 128 + 66] = 1;
  nested.writeUInt32LE(0, root + 7 * 128 + 116);
  nested.writeUInt32LE(2, root + 7 * 128 + 76);
  nested.writeUInt32LE(3, root + 128 + 68);
  nested.writeUInt32LE(0xffffffff, root + 2 * 128 + 72);
  nested.write('Macros\0', root + 2 * 128, 'utf16le');
  nested.writeUInt16LE(14, root + 2 * 128 + 64);
  nested[root + 2 * 128 + 66] = 1;
  nested.fill(0, root + 2 * 128 + 116, root + 3 * 128);
  nested.writeUInt32LE(0xffffffff, 1536 + 2 * 4);
  check(nested, 43);
});

it('accepts extended DIFAT at 20 MiB and refuses an unfinished allocation list', () => {
  // Extend the pinned document with free space, 319 extra FAT sectors and two DIFAT sectors.
  const bytes = Buffer.alloc(20_971_520, 0xff);
  original.copy(bytes);
  bytes.writeUInt32LE(320, 44);
  bytes.writeUInt32LE(354, 68);
  bytes.writeUInt32LE(2, 72);
  for (let index = 1; index < 320; index++) {
    const location =
      index < 109 ? 76 + index * 4 : 355 * 512 + (index - 109 + Number(index >= 236)) * 4;
    bytes.writeUInt32LE(index + 34, location);
  }
  bytes.writeUInt32LE(355, 356 * 512 - 4);
  bytes.writeUInt32LE(0xfffffffe, 357 * 512 - 4);
  for (let id = 35; id <= 355; id++) {
    const offset = id < 128 ? 512 + id * 4 : 36 * 512 + (id - 128) * 4;
    bytes.writeUInt32LE(id < 354 ? 0xfffffffd : 0xfffffffc, offset);
  }
  check(bytes, 0);
  bytes.writeUInt32LE(354, 356 * 512 - 4);
  check(bytes, 1);
});
