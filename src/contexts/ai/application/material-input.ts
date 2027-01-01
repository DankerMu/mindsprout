import { z } from 'zod';

const ordinal = z.int().positive();
const image = z.strictObject({
  kind: z.literal('image'),
  id: ordinal,
  page: ordinal,
  mediaType: z.enum(['image/png', 'image/jpeg']),
  width: ordinal,
  height: ordinal,
  bytes: z.instanceof(Uint8Array).refine((value) => value.byteLength > 0),
});

// Preserve table separators and paragraph whitespace for the model.
const literal = z.strictObject({
  kind: z.enum(['text', 'table']),
  id: ordinal,
  page: ordinal.exactOptional(),
  text: z
    .string()
    .min(1)
    .refine((s) => !/\p{Surrogate}/u.test(s)),
});
const part = z.discriminatedUnion('kind', [literal, image]);
const pages = z.int().nonnegative();

function ordered(parts: z.infer<typeof part>[], count: number) {
  return parts.every((item, index) => {
    const page = item.page ?? 0;
    if ((page === 0) !== (count === 0) || page > count) return false;
    const prior = parts[index - 1];
    if (!prior) return true;
    if (item.id !== prior.id + 1) return false;
    const previousPage = prior.page ?? 0;
    return page === previousPage ? prior.kind !== 'image' : page > previousPage;
  });
}

const whole = z
  .strictObject({
    kind: z.literal('whole'),
    pages,
    parts: z.array(part).min(1),
  })
  .refine(
    ({ parts, pages }) =>
      parts[0]?.id === 1 &&
      ordered(parts, pages) &&
      parts.some((item) => item.kind === 'image' || item.text.trim() !== ''),
  );

const offset = z.int().nonnegative();
const fragment = literal.extend({
  range: z.tuple([offset, offset]).exactOptional(),
});
const segment = z
  .strictObject({
    kind: z.literal('segment'),
    segment: ordinal,
    pages,
    parts: z.array(z.discriminatedUnion('kind', [fragment, image])).min(1),
  })
  .refine(({ segment, parts: [first] }) => {
    if (!first) return false;
    const atStart =
      first.id === 1 && (first.kind === 'image' || !first.range || first.range[0] === 0);
    return (segment === 1) === atStart;
  })
  .refine(
    (input) =>
      ordered(input.parts, input.pages) &&
      input.parts.every((item, index) => {
        if (item.kind === 'image' || !item.range) return true;
        const [start, end] = item.range;
        // Only the first part can continue a split from the previous segment.
        return (start === 0 || index === 0) && end - start === Array.from(item.text).length;
      }),
  );

const nonblank = z.string().refine((s) => s.trim() !== '');
export const segmentNoteSchema = z.strictObject({
  segment: ordinal,
  summary: nonblank,
  visuals: z.array(z.strictObject({ id: ordinal, observation: nonblank })),
});

// Only the producer can check coverage against the original images. Once condensed,
// notes still retain the segment order and globally increasing visual part ids.
const synthesis = z
  .strictObject({
    kind: z.literal('synthesis'),
    notes: z.array(segmentNoteSchema).min(1),
  })
  .refine(({ notes }) => {
    let lastId = 0;
    return notes.every((item, index) => {
      if (item.segment !== index + 1) return false;
      for (const visual of item.visuals) {
        if (visual.id <= lastId) return false;
        lastId = visual.id;
      }
      return true;
    });
  });

// This is input to Import assembly, never a user string for a text-only Provider.
const material = z.discriminatedUnion('kind', [whole, segment, synthesis]).brand<'MaterialInput'>();
export type MaterialInput = z.infer<typeof material>;

export const materialLimits = {
  paste: 1_048_576,
  file: 20 * 1_048_576,
  segments: 16,
  importTurns: 8,
} as const;

// Each extraction takes one turn, followed by the tree-producing task.
// All tasks allow one retry before output. Whole requests skip extraction.
export function materialCallLimit(extractions: number) {
  return 2 * (materialLimits.importTurns + extractions);
}
export const materialFileFormats = z.enum(['doc', 'docx', 'pdf', 'md', 'txt']);
export function materialFileFormat(filename: string) {
  const dot = filename.lastIndexOf('.');
  return dot < 0
    ? undefined
    : materialFileFormats.safeParse(filename.slice(dot + 1).toLowerCase()).data;
}

const incoming = z.union([
  z.custom<Uint8Array>((value) => value instanceof Uint8Array),
  z.custom<ReadableStream<Uint8Array>>((value) => value instanceof ReadableStream),
]);
export const materialSource = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('paste'), text: z.union([z.string(), incoming]) }),
  z.strictObject({ kind: z.literal('file'), filename: z.string(), bytes: incoming }),
]);

export type MaterialReader = (
  source: z.infer<typeof materialSource>,
  signal: AbortSignal,
) => Promise<{
  input: Extract<MaterialInput, { kind: 'whole' }>;
  // For request-local binding only. Only source is safe to disclose to the editor.
  original: Uint8Array;
  source: {
    format: 'paste' | z.infer<typeof materialFileFormats>;
    bytes: number;
    pages: number;
    visuals: number;
    textBytes: number;
  };
}>;

// Never return a schema diagnostic: even the offending property names can contain source data.
export function parseMaterialInput(value: unknown): MaterialInput | undefined {
  return material.safeParse(value).data;
}
