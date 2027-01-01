import { expect, it, vi } from 'vitest';
import { readLiteralMaterial } from './literal-material';

const signal = new AbortController().signal;
const paste = (text: string) => readLiteralMaterial({ kind: 'paste', text }, signal);
const whole = (text: string) => ({
  kind: 'whole',
  pages: 0,
  parts: [{ kind: 'text', id: 1, text }],
});

it('preserves an unpaginated paste, including leading characters and line endings', async () => {
  const text = '\uFEFF  中文 English 🌲\r\n\tend\n';
  await expect(paste(text)).resolves.toStrictEqual(whole(text));
});

const file = (filename: string, bytes: Uint8Array) =>
  readLiteralMaterial({ kind: 'file', filename, bytes }, signal);

it.each(['会议.v1.Md', 'notes.TXT'])(
  'keeps literal references and ordered text in %s',
  async (filename) => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network disabled'));
    const text =
      '# One\r\n中文段落\n| 标题 | Total |\n| - | - |\n| 茶 | 9 |\n![图](https://example.invalid/f.png)\n';
    try {
      for (const prefix of ['', '\uFEFF']) {
        const bytes = Buffer.from(prefix + text);
        const plan = await file(filename, bytes);
        expect(plan).toStrictEqual(whole(text));
        await expect(file(filename, bytes)).resolves.toStrictEqual(plan);
      }
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  },
);

it('strips exactly one leading file BOM and preserves interior markers', async () => {
  const text = '\uFEFFFirst\uFEFF末';
  await expect(file('marker.txt', Buffer.from('\uFEFF' + text))).resolves.toStrictEqual(
    whole(text),
  );
});

const invalid = { status: 400, code: 'invalid-material' };
const unsupported = { status: 422, code: 'unsupported-material' };

it.each(['', ' \t\n　', '\uFEFF'])('rejects empty or blank source %#', async (text) => {
  await expect(paste(text)).rejects.toMatchObject(invalid);
  for (const name of ['blank.md', 'blank.txt']) {
    await expect(file(name, Buffer.from(text))).rejects.toMatchObject(invalid);
  }
});

it.each(['private\0end', 'private\uD800'])(
  'rejects invalid paste %# without echoing it',
  async (text) => {
    await expect(paste(text)).rejects.toMatchObject({ ...invalid, message: invalid.code });
  },
);

it.each(['private.md', 'private.txt'])(
  'rejects NUL, broken UTF-8 and other encodings in %s',
  async (name) => {
    for (const bytes of [
      Buffer.from('private\0tail'),
      Buffer.from([0x70, 0xe4, 0xb8]),
      Buffer.from([0xc0, 0x80]),
      Buffer.from([0xff, 0xfe, 0x61, 0]),
      Buffer.from([0xe9]),
    ]) {
      const result = file(name, bytes);
      await expect(result).rejects.toMatchObject({ ...unsupported, message: unsupported.code });
      const fields = result.catch(
        (error: unknown) => error instanceof Error && Object.keys(error).sort(),
      );
      await expect(fields).resolves.toStrictEqual(['code', 'status']);
    }
  },
);

it.each(['marker.md.pdf', 'txt', 'marker.TXT ', 'marker.md\n'])(
  'checks only the final extension %#',
  async (name) => {
    await expect(file(name, Buffer.from('private'))).rejects.toMatchObject(unsupported);
  },
);

const large = { status: 413, code: 'material-too-large' };

it('counts UTF-8 bytes, accepting exactly 1 MiB of paste and no prefix beyond it', async () => {
  const text = '🌲'.repeat(262_144);
  await expect(paste(text)).resolves.toStrictEqual(whole(text));
  for (const suffix of ['x', '\0']) {
    await expect(paste(text + suffix).then(() => 'unexpected success')).rejects.toMatchObject(
      large,
    );
  }
});

it('checks the raw 20 MiB cap before file decoding and measures only the supplied view', async () => {
  const bytes = new Uint8Array(20_971_521).fill(0xff);
  await expect(file('bad.md', bytes.subarray(1))).rejects.toMatchObject(unsupported);
  await expect(file('bad.md', bytes)).rejects.toMatchObject(large);
});

it('allows 2 MiB of extracted text after the BOM, refusing the next byte', async () => {
  const text = 'é'.repeat(1_048_576);
  const bytes = Buffer.from('\uFEFF' + text + 'x');
  await expect(file('large.md', bytes.subarray(0, -1))).resolves.toStrictEqual(whole(text));
  await expect(file('large.md', bytes).then(() => 'unexpected success')).rejects.toMatchObject(
    large,
  );
});

it('rejects a cancelled read without returning the caller’s private abort reason', async () => {
  const cancelled = AbortSignal.abort(new Error('private'));
  await expect(
    readLiteralMaterial({ kind: 'paste', text: 'private' }, cancelled),
  ).rejects.toMatchObject({
    name: 'AbortError',
    message: 'Aborted',
  });
});

it('rejects a zero-byte upload before selecting its format', async () => {
  await expect(file('empty.bin', new Uint8Array())).rejects.toMatchObject(invalid);
});
