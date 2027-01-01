import { expect, it } from 'vitest';
import { MaterialError } from '../domain/errors';
import { parseMaterialInput } from './material-input';
import {
  readVisualEvidence,
  readSegmentEvidence,
  RECORD_VISUALS_TOOL,
  RECORD_SEGMENT_TOOL,
} from './material-evidence';

const scan = {
  kind: 'image',
  id: 1,
  page: 1,
  width: 1100,
  height: 1600,
  mediaType: 'image/png',
  bytes: Uint8Array.of(137, 80, 78, 71),
};

it('accepts a scan-only whole document with one corresponding observation', () => {
  const source = parseMaterialInput({ kind: 'whole', pages: 1, parts: [scan] });
  if (source?.kind !== 'whole') throw Error('invalid fixture');
  const visuals = [{ id: 1, observation: '西门关闭' }];
  expect(readVisualEvidence(source, { visuals })).toStrictEqual(visuals);
});

const text = { kind: 'text', id: 1, text: '私有内容' };
const mixed = [
  { ...text, page: 1 },
  { ...scan, id: 2, page: 1 },
  { ...text, id: 3, page: 3 },
  { ...scan, id: 4, page: 3 },
];
const first = { id: 2, observation: '已完成' };
const last = { id: 4, observation: '35 kg' };
const visuals = [first, last];

function whole(parts: unknown[] = mixed, pages = 3) {
  const source = parseMaterialInput({ kind: 'whole', pages, parts });
  if (source?.kind !== 'whole') throw Error('invalid fixture');
  return source;
}

function incomplete(call: () => unknown) {
  try {
    call();
  } catch (error) {
    expect(MaterialError.codeOf(error)).toBe('material-incomplete');
    expect(error).toMatchObject({ message: 'Material processing failed' });
    expect(error).not.toHaveProperty('cause');
    return;
  }
  throw Error('accepted incomplete evidence');
}

it('matches original part numbers across text and blank pages', () => {
  expect(readVisualEvidence(whole(), { visuals })).toStrictEqual(visuals);
});

it.each(
  [
    null,
    {},
    { visuals, extra: true },
    { visuals: [] },
    { visuals: [first] },
    { visuals: [last, first] },
    { visuals: [first, first] },
    { visuals: [first, last, last] },
    { visuals: [{ ...first, id: 1 }, last] },
    { visuals: [{ ...first, private: 'secret' }, last] },
    { visuals: [{ ...first, id: '2' }, last] },
    { visuals: [{ ...first, id: 0 }, last] },
  ].map((input) => ({ input })),
)('rejects malformed or incomplete visual payload %#', ({ input }) => {
  incomplete(() => readVisualEvidence(whole(), input));
});

it('never accepts record_visuals for a text-only whole document', () => {
  incomplete(() => readVisualEvidence(whole([text], 0), { visuals: [] }));
});

it.each([
  '',
  '  ',
  '口',
  '42'.padEnd(257, 'a'),
  '😀',
  '!?',
  '02',
  '（002）',
  '  #2. ',
  '０２',
  '【２】',
  'ID: 002',
  '图片编号 2',
  'Image #2',
  '一'.repeat(257),
])('rejects unusable observation %#', (observation) => {
  incomplete(() => readVisualEvidence(whole(), { visuals: [{ ...first, observation }, last] }));
});

it.each(['关门', '𠮷', '35', '2%', '2 L', '  ' + '𠮷'.repeat(128) + '\r\n', 'a'.repeat(255)])(
  'accepts a fact at the trimmed UTF-16 bounds %#',
  (observation) => {
    const entries = [{ ...first, observation }, last];
    expect(readVisualEvidence(whole(), { visuals: entries })).toEqual(entries);
  },
);

function segment(parts: unknown[] = mixed.slice(1), pages = 3) {
  const source = parseMaterialInput({ kind: 'segment', segment: 2, pages, parts });
  if (source?.kind !== 'segment') throw Error('invalid fixture');
  return source;
}

const note = { segment: 2, summary: '更正记录', visuals };

// Both tools see the original visual part id, even when it occurs late in the document.
function numericSources(id: number) {
  const image = { ...scan, id };
  const prefix = Array.from({ length: id - 1 }, (_, i) => ({ ...text, page: 1, id: i + 1 }));
  return { document: whole([...prefix, image], 1), section: segment([image], 1) };
}

const numericFacts = [
  [2, '0.2'],
  [2, '−2'],
  [2, '-2'],
  [2, '+2'],
  [2, '.2'],
  [2, '`0.2`'],
  [2, '“-2”'],
  [2, '**2%**'],
  [2, '“−2”'],
  [2, '__.2__'],
  [2, '>2'],
  [2, '<2'],
  [2, '2%'],
  [12, '1.2'],
  [12, '1:2'],
  [12, '1/2'],
  [12, '1–2'],
  [12, '-12'],
  [12, '`1:2`'],
  [12, '~~1.2~~'],
] as const;

it.each(numericFacts)('keeps numeric fact %i / %s in record_visuals', (id, observation) => {
  const { document } = numericSources(id);
  const entries = [{ id, observation }];
  expect(readVisualEvidence(document, { visuals: entries })).toStrictEqual(entries);
});

it.each(numericFacts)('keeps numeric fact %i / %s in record_segment', (id, observation) => {
  const { section } = numericSources(id);
  const entry = { ...note, visuals: [{ id, observation }] };
  expect(readSegmentEvidence(section, entry)).toStrictEqual(entry);
});

const identifiers = [
  [2, 'ID: 002'],
  [2, '`2`'],
  [2, '__002__'],
  [2, '~~图 #02~~'],
  [2, 'part-002'],
  [2, '<2>'],
  [2, '> **图片编号**：「２」'],
  [2, '`'.repeat(255) + '2'],
  [12, '12'],
  [12, '【００１２】'],
  [12, 'Image ID #0012.'],
  [12, '`Image #0012`'],
  [12, '**Part ID**: `0012`'],
  [12, '[**Image ID: #12**]'],
] as const;

it.each(identifiers)(
  'rejects the identifier alone %i / %s in record_visuals',
  (id, observation) => {
    const { document } = numericSources(id);
    const entries = [{ id, observation }];
    incomplete(() => readVisualEvidence(document, { visuals: entries }));
  },
);

it.each(identifiers)(
  'rejects the identifier alone %i / %s in record_segment',
  (id, observation) => {
    const { section } = numericSources(id);
    const entries = [{ id, observation }];
    incomplete(() => readSegmentEvidence(section, { ...note, visuals: entries }));
  },
);

it('accepts the matching segment and returns a note suitable for synthesis', () => {
  const entry = readSegmentEvidence(segment(), note);
  expect(entry).toStrictEqual(note);
  const notes = [{ segment: 1, summary: '第一页', visuals: [] }, entry];
  expect(parseMaterialInput({ kind: 'synthesis', notes })).toStrictEqual({
    kind: 'synthesis',
    notes,
  });
});

it.each(['x', 'z'.repeat(2047), '𠮷'.repeat(1024)])(
  'allows a text-only note at the summary limit %#',
  (summary) => {
    const entry = { ...note, summary, visuals: [] };
    expect(readSegmentEvidence(segment([{ ...text, id: 2 }], 0), entry)).toStrictEqual(entry);
  },
);

it.each([
  { ...note, extra: 'secret' },
  { summary: 'abc', visuals },
  { segment: 2, summary: 'abc' },
  { segment: 2, visuals },
  { ...note, summary: ' ' },
  { ...note, summary: 5 },
  { ...note, summary: '𠮷'.repeat(1024) + ' ' },
  { ...note, visuals: [] },
  { ...note, visuals: [last, first] },
  { ...note, visuals: [first, first] },
  { ...note, visuals: [{ ...first, observation: '02' }, last] },
  { ...note, visuals: [first, { ...last, text: 'extra' }] },
  ...[0, 1, 3, -1, 1.5, '2'].map((segment) => ({ ...note, segment })),
])('refuses a wrong or incomplete segment note %#', (payload) => {
  incomplete(() => readSegmentEvidence(segment(), payload));
});

it('publishes strict evidence tools without provider-incompatible string limits', () => {
  const visuals = {
    type: 'array',
    items: {
      type: 'object',
      properties: { id: { type: 'integer' }, observation: { type: 'string' } },
      required: ['id', 'observation'],
      additionalProperties: false,
    },
  };
  expect(RECORD_VISUALS_TOOL.name).toBe('record_visuals');
  expect(RECORD_VISUALS_TOOL.inputSchema).toStrictEqual({
    type: 'object',
    properties: { visuals },
    required: ['visuals'],
    additionalProperties: false,
  });
  expect(RECORD_SEGMENT_TOOL.name).toBe('record_segment');
  expect(RECORD_SEGMENT_TOOL.inputSchema).toStrictEqual({
    type: 'object',
    properties: { segment: { type: 'integer' }, summary: { type: 'string' }, visuals },
    required: ['segment', 'summary', 'visuals'],
    additionalProperties: false,
  });
});
