import { expect, expectTypeOf, it } from 'vitest';
import { importTask } from './import-prompt';
import { type MaterialInput, type MaterialReader, parseMaterialInput } from './material-input';
import type { AiTask } from './provider';

const image = {
  kind: 'image',
  id: 1,
  page: 1,
  mediaType: 'image/png',
  width: 1100,
  height: 1600,
  bytes: Uint8Array.of(137, 80, 78, 71),
};

it('accepts a scan without a text layer and counts trailing blank pages', () => {
  const scan = { kind: 'whole', pages: 3, parts: [image] };
  expect(parseMaterialInput(scan)).toStrictEqual(scan);
});

const text = { kind: 'text', id: 1, text: '摘录' };
const table = { kind: 'table', id: 2, text: 'Item\tReading\nVolume\t50 L' };
const mixed = {
  kind: 'whole',
  pages: 4,
  parts: [
    { ...text, page: 1 },
    { ...table, page: 2 },
    { ...image, id: 3, page: 2, mediaType: 'image/jpeg' },
    { ...image, id: 4, page: 4 },
  ],
};

it('keeps text, table delimiters and inline images in order, skipping a blank page', () => {
  expect(parseMaterialInput(mixed)).toStrictEqual(mixed);
});

it.each(
  [
    [],
    [{ ...image, id: 2 }],
    [image, image],
    [image, { ...image, id: 3, page: 2 }],
    [
      { ...image, page: 2 },
      { ...image, id: 2 },
    ],
    [image, { ...text, id: 2, page: 1 }],
    [{ ...image, page: 3 }],
    [text],
    [{ ...image, text: 'private' }],
    [{ ...text, page: 1, bytes: image.bytes }],
    [{ ...image, privateName: 'private' }],
    [{ ...image, mediaType: 'image/gif' }],
    [{ ...image, bytes: new Uint8Array() }],
    [{ ...image, bytes: 'private' }],
    [{ ...image, bytes: undefined }],
    [{ ...image, kind: 'video' }],
  ].map((parts) => ({ parts })),
)('refuses the entire malformed source %#', ({ parts }) => {
  expect(parseMaterialInput({ kind: 'whole', pages: 2, parts })).toBeUndefined();
});

it.each(['id', 'page', 'width', 'height'])('checks safe positive %s values', (key) => {
  for (const n of [0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    expect(
      parseMaterialInput({
        kind: 'whole',
        pages: 1,
        parts: [{ ...image, [key]: n }],
      }),
    ).toBeUndefined();
  }
});

const paste = { kind: 'whole', pages: 0, parts: [text] };

it('exposes only validated whole inputs at the conversion port, distinct from text tasks', () => {
  type Result = Awaited<ReturnType<MaterialReader>>;
  type Converted = Result['input'];
  expectTypeOf<Result['original']>().toEqualTypeOf<Uint8Array>();
  expectTypeOf<Converted['kind']>().toEqualTypeOf<'whole'>();
  expectTypeOf<Converted>().toExtend<MaterialInput>();
  expectTypeOf<Parameters<MaterialReader>[1]>().toEqualTypeOf<AbortSignal>();
  expectTypeOf<MaterialInput>().not.toExtend<AiTask>();
  expectTypeOf<MaterialInput>().not.toExtend<AiTask['user']>();
  const input = ' 原文\n表格\t行 ';
  const task = importTask({
    scope: 'map',
    targetId: 'r',
    title: '导图',
    roots: [{ id: 'r', text: '', children: [] }],
    text: input,
  });
  expect(task.user).toBe(input);
  expect(parseMaterialInput(task)).toBeUndefined();
});

it('keeps unpaginated input separate from the legacy Import task', () => {
  expect(parseMaterialInput(paste)).toStrictEqual(paste);
  const blocks = { ...paste, parts: [text, table] };
  expect(parseMaterialInput(blocks)).toStrictEqual(blocks);
  expect(parseMaterialInput({ ...paste, parts: [{ ...text, text: '  ' }] })).toBeUndefined();
  expect(parseMaterialInput({ ...paste, parts: [image] })).toBeUndefined();
  expect(parseMaterialInput({ ...paste, user: 'also a text task' })).toBeUndefined();
  expect(parseMaterialInput({ ...paste, parts: [{ ...text, range: [0, 2] }] })).toBeUndefined();
});

it('admits safe integer dimensions and does not impose downstream rendering budgets', () => {
  const parts = [{ ...image, width: 1, height: Number.MAX_SAFE_INTEGER }];
  const scan = { kind: 'whole', pages: 1, parts };
  expect(parseMaterialInput(scan)).toStrictEqual(scan);
});

it('accepts a complete later scan or a single unfragmented source part in a segment', () => {
  const scan = { kind: 'segment', pages: 3, segment: 1, parts: [image] };
  const later = { ...scan, segment: 2, parts: [{ ...image, id: 2, page: 3 }] };
  expect(parseMaterialInput(scan)).toStrictEqual(scan);
  expect(parseMaterialInput(later)).toStrictEqual(later);
  const first = { ...paste, kind: 'segment', segment: 1 };
  expect(parseMaterialInput(first)).toStrictEqual(first);
});

const fragment = { ...table, text: 'a😀b', page: 4, range: [11, 14] };
const segment = { kind: 'segment', segment: 2, pages: 4, parts: [fragment] };

it('keeps original page, id and half-open Unicode scalar offsets in a later segment', () => {
  expect(parseMaterialInput(segment)).toStrictEqual(segment);
  const spaces = { ...segment, parts: [{ ...fragment, text: ' \t ' }] };
  expect(parseMaterialInput(spaces)).toStrictEqual(spaces);
});

it.each([
  { segment: 0 },
  { segment: 1 },
  { segment: 1, parts: [{ ...fragment, id: 1 }] },
  { parts: [image] },
  { parts: [] },
  { parts: [fragment, fragment] },
  { parts: [{ ...fragment, range: [11, 15] }] },
  { parts: [{ ...fragment, range: [-1, 2] }] },
  { parts: [{ ...fragment, text: '\ud800', range: [1, 2] }] },
  { parts: [{ ...image, range: [0, 1] }] },
  { parts: [{ ...image, page: 2 }, fragment] },
  { notes: [] },
])('refuses invalid fragment identity or source boundaries %#', (change) => {
  expect(parseMaterialInput({ ...segment, ...change })).toBeUndefined();
});

it('accepts the first fragment and a subsequent split of the first part', () => {
  const first = { ...segment, segment: 1, pages: 0, parts: [{ ...text, range: [0, 2] }] };
  const second = { ...first, segment: 2, parts: [{ ...text, range: [2, 4] }] };
  expect(parseMaterialInput(first)).toStrictEqual(first);
  expect(parseMaterialInput(second)).toStrictEqual(second);
});

const note = { segment: 1, summary: '记录', visuals: [{ id: 2, observation: '20 L' }] };
const correction = { segment: 2, summary: '更正', visuals: [] };
const synthesis = { kind: 'synthesis', notes: [note, correction] };

it('synthesises only ordered notes with their visual observations', () => {
  expect(parseMaterialInput(synthesis)).toStrictEqual(synthesis);
  expect(parseMaterialInput({ ...synthesis, parts: [image] })).toBeUndefined();
  expect(parseMaterialInput({ ...synthesis, kind: 'other' })).toBeUndefined();
});

it.each(
  [
    [],
    [note, note],
    [correction],
    [{ ...note, summary: '  ' }],
    [{ ...note, visuals: undefined }],
    [{ ...note, visuals: [{ id: 2, observation: ' ' }] }],
    [{ ...note, visuals: [{ id: 0, observation: '20 L' }] }],
    [note, { ...correction, visuals: note.visuals }],
    [note, { ...correction, visuals: [{ id: 1, observation: '5 L' }] }],
    [{ ...note, parts: [image] }],
  ].map((notes) => ({ notes })),
)('rejects untrusted synthesis inputs %#', ({ notes }) => {
  expect(parseMaterialInput({ kind: 'synthesis', notes })).toBeUndefined();
});
