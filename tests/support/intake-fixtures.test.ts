import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync, inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import manifest from './intake/manifest.json';

const rubric = readFileSync(new URL('../../docs/authoring-quality.md', import.meta.url));
const sources = new Map(
  [
    ...rubric.toString().matchAll(/^### ([A-D]-(?:zh|en))\n\n主题.+\n\n```text\n([\s\S]+?)\n```/gm),
  ].map((m) => [m[1], m[2]] as const),
);

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

function file(id: string) {
  const entry = manifest.files.find((f) => f.id === id);
  if (!entry || !/^\d{2}\.(docx?|pdf|txt|md)$/u.test(entry.file)) throw Error('invalid fixture id');
  // Keep Markdown out of formatter rewrites. The name and digest describe the actual import.
  const stored = entry.file.endsWith('.md') ? entry.file + '.gz' : entry.file;
  const data = readFileSync(new URL('./intake/' + stored, import.meta.url));
  const bytes = stored === entry.file ? data : gunzipSync(data, { maxOutputLength: 4096 });
  expect(sha256(bytes)).toBe(entry.sha256);
  return bytes;
}

it('pins exact Markdown and text inputs to the approved rubric', () => {
  expect(sha256(rubric)).toBe('e7dad6247327a0493d4d0a2f1b0b11e22d6b0caa7b0e2509256f65b478e08f54');
  expect(sources.size).toBe(8);
  for (const id of ['C-zh', 'C-en', 'D-zh', 'D-en'])
    expect(file(id).toString()).toBe(sources.get(id));
});

function hasWordStreams(bytes: Buffer) {
  return (
    bytes.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1' &&
    bytes.includes(Buffer.from('WordDocument\0', 'utf16le')) &&
    bytes.includes(Buffer.from('1Table\0', 'utf16le'))
  );
}

// These fixtures store document.xml uncompressed. Read that exact local record,
// never inflate or follow paths from an arbitrary archive.
function mainDocument(bytes: Buffer) {
  if (bytes.readUInt32LE() !== 0x04034b50) throw Error('not a ZIP');
  const entry = bytes.indexOf('word/document.xml');
  const header = entry - 30;
  if (
    header < 0 ||
    bytes.readUInt32LE(header) !== 0x04034b50 ||
    bytes.readUInt16LE(header + 8) !== 0 ||
    bytes.readUInt16LE(header + 26) !== 17
  )
    throw Error('missing native Word document');
  const start = entry + 17 + bytes.readUInt16LE(header + 28);
  return bytes.toString('utf8', start, start + bytes.readUInt32LE(header + 18));
}

it('rejects a renamed archive without a Word document', () => {
  const bytes = Buffer.from(file('B-zh'));
  for (const entry of bytes.toString('latin1').matchAll(/word\/document\.xml/gu))
    bytes.write('word/not-word.xml', entry.index);
  expect(() => mainDocument(bytes)).toThrow('missing native Word document');
  expect(hasWordStreams(bytes)).toBe(false);
});

it.each(['zh', 'en'])('retains repeated DOC paragraphs and the native DOCX table in %s', (lang) => {
  const doc = file('A-' + lang);
  expect(hasWordStreams(doc)).toBe(true);
  const first = sources.get('A-' + lang);
  if (!first) throw Error('missing frozen DOC key');
  expect(doc.includes(Buffer.from(first.replaceAll('\n', '\r'), 'utf16le'))).toBe(true);
  const xml = mainDocument(file('B-' + lang));
  expect(xml.match(/<w:tbl>/gu)).toHaveLength(1);
  expect(xml.match(/<w:tr>/gu)).toHaveLength(3);
  expect(xml.match(/<w:tc>/gu)).toHaveLength(6);
  expect([...xml.matchAll(/<w:t>([^<]+)<\/w:t>/gu)].map((m) => m[1])).toEqual(
    sources.get('B-' + lang)?.split(/[\n\t]/u),
  );
});

// Fixed PDF corpus uses uncompressed page operators and a single CID font.
// Unlike binary hash checks, these assertions distinguish real text from scans.
function inspectPages(bytes: Buffer) {
  const pdf = bytes.toString('latin1');
  expect(pdf.startsWith('%PDF-')).toBe(true);
  expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
  expect(pdf).not.toMatch(/\/(?:ActualText|Alt|Metadata|Annots|EmbeddedFiles|OpenAction)\b/u);
  for (const key of ['Title', 'Author', 'Creator', 'Keywords', 'Subject'])
    expect(pdf).toContain('/' + key + ' ()');
  const ids = [...pdf.matchAll(/\/Contents (\d+) 0 R/gu)];
  return ids.map(([, id]) => {
    const data =
      pdf
        .split('\n' + String(id) + ' 0 obj\n')[1]
        ?.split('stream\n')[1]
        ?.split('endstream')[0] ?? '';
    const texts = [...data.matchAll(/<([0-9a-f]+)> Tj/giu)].map((m) =>
      Buffer.from(m[1] ?? '', 'hex')
        .swap16()
        .toString('utf16le'),
    );
    expect(data.match(/\b(?:Tj|TJ)\b/gu) ?? []).toHaveLength(texts.length);
    const images = data.match(/\bDo\b/gu)?.length ?? 0;
    return { texts, images };
  });
}

it.each(['zh', 'en'])(
  'isolates image-only A and the chart-only usable quantity in B (%s)',
  (lang) => {
    expect(inspectPages(file('A-scan-' + lang))).toEqual([{ texts: [], images: 1 }]);
    const notes = sources.get('B-' + lang)?.split('\n');
    expect(inspectPages(file('B-chart-' + lang))).toEqual([
      { texts: [notes?.[0], notes?.at(-1)], images: 1 },
    ]);
  },
);

it('keeps the retracted proposal and final correction in separate visual segments', () => {
  const source = file('C-mixed');
  const pages = inspectPages(source);
  const pdf = source.toString('latin1');
  expect(pdf.match(/\/Height 1600 /gu)).toHaveLength(2);
  expect(pdf.match(/\/Width 1131\s/gu)).toHaveLength(2);
  expect(sha256(source)).toBe('73dbf8710e6e2d4e2ae7a834e3385d3aa10ec7ddcc82f3594820be8d0e6e8902');
  const tileCost = 3 * 4 * 1024;
  expect(tileCost).toBeLessThanOrEqual(Math.floor(manifest.split.contextTokens * 0.8));
  expect(2 * tileCost).toBeGreaterThan(Math.floor(manifest.split.contextTokens * 0.8));
  expect(pages).toEqual([
    { texts: [], images: 1 },
    { texts: sources.get('C-zh')?.split('\n').slice(1, -1), images: 0 },
    { texts: [], images: 1 },
  ]);
});

const FORMAT = {
  A: ['doc', 'T'],
  B: ['docx', 'TI'],
  C: ['md', 'T'],
  D: ['txt', 'T'],
  'A-scan': ['pdf', 'I'],
  'B-chart': ['pdf', 'TI'],
  word: ['doc', 'TI'],
  ooxml: ['docx', 'TI'],
  mixed: ['pdf', 'T,TI,B,I'],
};

function audit(entries: typeof manifest.files) {
  const expected = Object.entries(FORMAT).flatMap(([name, [format, pages]]) =>
    ['zh', 'en'].map((lang) => [name + '-' + lang, format, pages].join(' ')),
  );
  expected.push('C-mixed pdf I,T,I');
  const actual = entries.map((f) => [f.id, f.file.split('.')[1], f.pages].join(' '));
  return (
    new Set(entries.map((f) => f.file)).size === entries.length &&
    expected.sort().join('\n') === actual.sort().join('\n')
  );
}

it('requires both languages of every format and a unique ordered page manifest', () => {
  expect(audit(manifest.files)).toBe(true);
  expect(audit(manifest.files.filter((entry) => entry.id !== 'B-chart-en'))).toBe(false);
  expect(manifest.split).toEqual({
    id: 'C-mixed',
    contextTokens: 24576,
    filler: 'none',
    imageLongEdge: 1600,
  });
  expect(manifest.rubricBlob).toBe('fe65fa202f2ea49309cb58a30959834589e1188c');
});

it.each(['zh', 'en'] as const)(
  'checks both Word references and all four PDF page roles in %s',
  (lang) => {
    const { first, last, table, markedCell, figure } = manifest.reference[lang];
    expect(markedCell).toBe(lang === 'zh' ? '西床 / 苗株数 = 23' : 'West / Seedlings = 23');
    expect(figure).toBe(lang === 'zh' ? '西床 23 株' : 'West: 23 seedlings');
    const doc = file('word-' + lang);
    expect(hasWordStreams(doc)).toBe(true);
    const anchor = doc.indexOf(Buffer.from(first, 'utf16le'));
    expect(anchor).toBeGreaterThan(0);
    const lastCell = doc.indexOf(Buffer.from('23', 'utf16le'), anchor);
    expect(lastCell).toBeGreaterThan(anchor);
    expect(doc.indexOf(Buffer.from(last, 'utf16le'))).toBeGreaterThan(lastCell);
    expect(doc.includes(Buffer.from('89504e470d0a1a0a', 'hex'))).toBe(true);
    const xml = mainDocument(file('ooxml-' + lang));
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('<w:drawing>');
    expect(xml).toContain('w:fill="E6F2E7"');
    expect([...xml.matchAll(/<w:t>([^<]+)<\/w:t>/gu)].map((m) => m[1])).toEqual([
      first,
      ...table,
      last,
    ]);
    expect(inspectPages(file('mixed-' + lang))).toEqual([
      { texts: [first, 'https://example.invalid/seedlings'], images: 0 },
      { texts: [...table, last], images: 1 },
      { texts: [], images: 0 },
      { texts: [], images: 1 },
    ]);
  },
);

// RGB digests from independent visual inspection. These bind each full-page scan
// and raster bar chart (可用容量 50 L / Usable capacity 50 L) to its reviewed pixels.
it.each([
  ['A-scan-zh', '1a0d5d0d33ff3628a0a0aeae34ff7249f87f2eac85d5e32d8b6bb39f2abfe7b8'],
  ['A-scan-en', '69950d58ce85c3a13a14e41a2d9019bd0c5e21c106a4803eb37c7c4b953d274b'],
  ['B-chart-zh', 'f08899a542dcf2badcd8f6c13f2122c9162976abed3e9e0025646278838047dc'],
  ['B-chart-en', 'c16f044fd3239c79d1e30e43ee5afa3ec207dcfbfbbe947e458c768ead51d3ec'],
] as const)('pins the reviewed visual answer in %s', (id, expected) => {
  const bytes = file(id);
  const start = bytes.indexOf('stream\n', bytes.indexOf('/Subtype /Image')) + 7;
  expect(sha256(inflateSync(bytes.subarray(start), { maxOutputLength: 6_000_000 }))).toBe(expected);
});
