import { crc32, deflateSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { report, page, documentText, line } from '../../../../tests/support/pdf-layout';
import { readPdfMaterial } from './pdf-material';

const signal = new AbortController().signal;
const caption = line(20, 50, ['North']);
const table =
  line(80, 126, ['测区']) +
  line(292, 126, ['苗株数']) +
  line(80, 212, ['西床']) +
  line(292, 212, ['23']);

function chunk(type: string, bytes: Buffer) {
  const buffer = Buffer.alloc(12 + bytes.length);
  buffer.writeUInt32BE(bytes.length);
  buffer.write(type, 4);
  bytes.copy(buffer, 8);
  buffer.writeUInt32BE(crc32(buffer.subarray(4, -4)), buffer.length - 4);
  return buffer;
}
function png(width = 1132, height = 1600, pixels = Buffer.alloc((width * 3 + 1) * height)) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const image = png();

const svg = (content = '') =>
  Buffer.from(
    '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="595.2756" height="841.8898" viewBox="0 0 595.2756 841.8898">\n' +
      content +
      '</svg>\n',
  );
const glyphs = svg(
  '<defs>\n<g id="glyph-0-0">\n<path d="M 0 0 Z"/>\n</g>\n</defs>\n<g fill="rgb(0%, 0%, 0%)" fill-opacity="1">\n<use xlink:href="#glyph-0-0" x="20" y="50"/>\n</g>\n',
);
function tools(pages: string[], rasters: number[], results: Record<string, Buffer>, rotation = 0) {
  const list =
    'page   num  type   width height color comp bpc  enc interp  object ID x-ppi y-ppi size ratio\n' +
    '-'.repeat(92) +
    '\n' +
    rasters
      .map(
        (n, i) =>
          '   ' +
          String(n) +
          '     ' +
          String(i) +
          ' image    1131 1600  rgb  3   8   image no  4 0 137 137 43.6K 0.8%\n',
      )
      .join('');
  const data: Record<string, Buffer> = {
    info: Buffer.from(report(pages.length, rotation)),
    text: documentText(pages.map((body) => page(body)).join('')),
    images: Buffer.from(list),
    ...results,
  };
  return vi.fn((task: string | number) => {
    const bytes = data[task];
    return bytes
      ? Promise.resolve(bytes)
      : Promise.reject(new Error('unexpected conversion step ' + String(task)));
  });
}
it('repeats a complete mixed document in page order, with a blank before a scan', async () => {
  const run = tools([caption, table, '', ''], [2, 4], {
    'marks:1': glyphs,
    2: image,
    'marks:3': svg(),
    4: image,
  });
  const visual = { kind: 'image', mediaType: 'image/png', width: 1132, height: 1600, bytes: image };
  const expected = {
    kind: 'whole',
    pages: 4,
    parts: [
      { kind: 'text', id: 1, page: 1, text: 'North' },
      { kind: 'table', id: 2, page: 2, text: '测区\t苗株数\n西床\t23' },
      { ...visual, id: 3, page: 2 },
      { ...visual, id: 4, page: 4 },
    ],
  };
  for (let i = 0; i < 2; i++)
    await expect(readPdfMaterial(run, signal)).resolves.toStrictEqual(expected);
});

const failed = { status: 422, code: 'conversion-failed', message: 'conversion-failed' };
const overflow = { status: 413, code: 'material-too-large' };

it('retains one visual for a table alone, competing columns and vector drawings without raster content', async () => {
  const vector = svg('<path d="M 0 0 L 25 100"/>\n');
  const ambiguous = line(150, 30, ['second']) + line(20, 60, ['first']);
  const run = tools([table, ambiguous, caption, ''], [], {
    1: image,
    2: image,
    3: image,
    4: image,
    'marks:3': vector,
    'marks:4': vector,
  });
  const input = await readPdfMaterial(run, signal);
  expect(input.parts.map((p) => [p.kind, p.page])).toEqual([
    ['table', 1],
    ['image', 1],
    ['text', 2],
    ['image', 2],
    ['text', 3],
    ['image', 3],
    ['image', 4],
  ]);
});

it('does not equate a missing drawing report or unknown artwork with a proven blank page', async () => {
  const run = tools(['', caption, caption], [], {
    'marks:1': Buffer.alloc(0),
    'marks:2': svg('<unknown/>\n'),
    'marks:3': svg(),
    1: image,
    2: image,
    3: image,
  });
  const input = await readPdfMaterial(run, signal);
  expect(input.parts.map((p) => p.kind)).toEqual(['image', 'text', 'image', 'text', 'image']);
});

it('keeps only linear text and does not add an image for a proved blank', async () => {
  const run = tools([caption, ''], [], { 'marks:1': glyphs, 'marks:2': svg() });
  await expect(readPdfMaterial(run, signal)).resolves.toEqual({
    kind: 'whole',
    pages: 2,
    parts: [{ kind: 'text', id: 1, page: 1, text: 'North' }],
  });
  expect(run.mock.calls).toEqual([['info'], ['text'], ['images'], ['marks:1'], ['marks:2']]);
});

it('rejects a wholly blank document distinctly', async () => {
  await expect(
    readPdfMaterial(tools([''], [], { 'marks:1': svg() }), signal),
  ).rejects.toMatchObject({ status: 400, code: 'invalid-material' });
});

it('keeps the media box and exact orientation for a rotated scan', async () => {
  const rotated = png(1600, 1132);
  await expect(
    readPdfMaterial(tools([''], [1], { 1: rotated }, 90), signal),
  ).resolves.toMatchObject({
    pages: 1,
    parts: [{ kind: 'image', page: 1, width: 1600, height: 1132 }],
  });
  await expect(readPdfMaterial(tools([''], [1], { 1: image }, 270), signal)).rejects.toMatchObject(
    failed,
  );
});

it('rechecks cancellation after rendering, never exposing private diagnostics or earlier parts', async () => {
  const controller = new AbortController();
  const run = tools([caption, ''], [2], { 'marks:1': glyphs, 2: image });
  await expect(
    readPdfMaterial(async (task) => {
      const bytes = await run(task);
      if (task === 2) controller.abort('private');
      return bytes;
    }, controller.signal),
  ).rejects.toMatchObject(failed);
  await expect(
    readPdfMaterial(async (task) => {
      if (task === 2) throw Error('private');
      return run(task);
    }, signal),
  ).rejects.toMatchObject(failed);
});

it('rejects a partial image inventory instead of treating missing rasters as text', async () => {
  const run = tools([caption], [], { 'marks:1': glyphs, images: Buffer.from('private') });
  await expect(readPdfMaterial(run, signal)).rejects.toMatchObject(failed);
});

function withData(payload: Buffer) {
  return Buffer.concat([image.subarray(0, 33), chunk('IDAT', payload), image.subarray(-12)]);
}
const brokenCRC = Buffer.from(image);
brokenCRC[38] = 65;

it.each([
  Buffer.alloc(0),
  Buffer.alloc(64),
  image.subarray(0, -1),
  brokenCRC,
  Buffer.concat([image, Buffer.alloc(1)]),
  png(1132, 1599),
  png(1400, 1600),
  png(1132, 1600, Buffer.alloc(2)),
  png(1132, 1600, Buffer.alloc(3397 * 1600 + 1)),
  png(1132, 1600, Buffer.alloc(3397 * 1600, 5)),
  withData(Buffer.from('private')),
  withData(Buffer.concat([image.subarray(41, -16), Buffer.from('tail')])),
])('rejects malformed or distorted final PNG %# and discards the whole document', async (last) => {
  const run = tools([caption, ''], [2], { 'marks:1': glyphs, 2: last });
  await expect(readPdfMaterial(run, signal)).rejects.toMatchObject(failed);
});

it('supports a scan on each of 100 pages and refuses page 101 before rendering', async () => {
  const run = tools(
    Array<string>(100).fill(''),
    Array.from({ length: 100 }, (_, i) => i + 1),
    Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + 1, image])),
  );
  const result = await readPdfMaterial(run, signal);
  expect(result.parts).toHaveLength(100);
  expect(result.parts.at(-1)).toMatchObject({ id: 100, page: 100, kind: 'image' });
  const excess = tools(Array<string>(101).fill(''), [], {});
  await expect(readPdfMaterial(excess, signal)).rejects.toMatchObject(overflow);
  expect(excess).toHaveBeenCalledOnce();
});

it('counts original encoded PNG bytes across pages before base64', async () => {
  // A PNG comment changes the encoded length without changing pixel dimensions.
  function padded(size: number) {
    const text = Buffer.alloc(size - image.length - 12, 65);
    text.write('Comment\0');
    return Buffer.concat([image.subarray(0, 33), chunk('tEXt', text), image.subarray(33)]);
  }
  const first = padded(16 * 1024 * 1024);
  for (const extra of [0, 1]) {
    const second = padded(16 * 1024 * 1024 + extra);
    const run = tools(['', ''], [1, 2], { 1: first, 2: second });
    const result = readPdfMaterial(run, signal);
    if (extra)
      await expect(result.then(() => 'unexpected success')).rejects.toMatchObject(overflow);
    else expect((await result).parts).toHaveLength(2);
  }
});

it('refuses a raster inventory naming a non-existent page', async () => {
  for (const n of [0, 2])
    await expect(
      readPdfMaterial(tools([caption], [n], { 'marks:1': glyphs }), signal),
    ).rejects.toMatchObject(failed);
});

it('preserves a render when an oversized drawing inventory is ambiguous', async () => {
  const run = tools([caption], [], { images: Buffer.alloc(0), 1: image });
  expect((await readPdfMaterial(run, signal)).parts.map((p) => p.kind)).toEqual(['text', 'image']);
});

it('validates Poppler density and RGB chunk ordering and completeness', async () => {
  const density = chunk('pHYs', Buffer.alloc(9));
  const combined = (...extra: Buffer[]) =>
    Buffer.concat([image.subarray(0, 33), ...extra, image.subarray(33)]);
  const input = (bytes: Buffer) => readPdfMaterial(tools([''], [1], { 1: bytes }), signal);
  expect((await input(combined(density))).parts).toHaveLength(1);
  const header = Buffer.from(image.subarray(16, 29));
  header[8] = 16;
  for (const damaged of [
    combined(chunk('pHYs', Buffer.alloc(0))),
    combined(chunk('IHDR', header)),
    Buffer.concat([image.subarray(0, 8), chunk('IHDR', header), image.subarray(33)]),
  ]) {
    await expect(input(damaged)).rejects.toMatchObject(failed);
  }
});
