import { MaterialError } from '../domain/errors';
import { type MaterialInput, segmentNoteSchema } from './material-input';
import type { ToolDefinition } from './provider';

// As with set_title, enforce UTF-16 limits locally. Claude strict tools reject minLength.
const visuals = {
  type: 'array',
  items: {
    type: 'object',
    properties: { id: { type: 'integer' }, observation: { type: 'string' } },
    required: ['id', 'observation'],
    additionalProperties: false,
  },
} as const;

const VISUAL_RULE =
  'Report one visible fact or label per image in source order using its part id. Leave the observation empty if unreadable.';

export const RECORD_VISUALS_TOOL = {
  name: 'record_visuals',
  description: VISUAL_RULE,
  inputSchema: {
    type: 'object',
    properties: { visuals },
    required: ['visuals'],
    additionalProperties: false,
  },
} as const satisfies ToolDefinition;

export const RECORD_SEGMENT_TOOL = {
  name: 'record_segment',
  description: `Summarise the numbered segment. ${VISUAL_RULE} Use an empty array for text alone.`,
  inputSchema: {
    type: 'object',
    properties: { segment: { type: 'integer' }, summary: { type: 'string' }, visuals },
    required: ['segment', 'summary', 'visuals'],
    additionalProperties: false,
  },
} as const satisfies ToolDefinition;

type Whole = Extract<MaterialInput, { kind: 'whole' }>;
type Segment = Extract<MaterialInput, { kind: 'segment' }>;
type Note = Extract<MaterialInput, { kind: 'synthesis' }>['notes'][number];
const visualEvidence = segmentNoteSchema.pick({ visuals: true });

const DECORATION = /[\p{P}\p{Cf}\s`~<>|]/gu;
const ID_LABEL = /^(?:image|part|图片|图像|图)?(?:id|编号)?$/iu;

function identifierOnly(id: number, text: string) {
  // Isolate one uninterrupted digit run before discarding wrappers. Never join 1:2 into 12.
  const normalized = text.normalize('NFKC');
  const digits = /\d+/u.exec(normalized);
  if (!digits || Number(digits[0]) !== id) return false;
  const prefix = normalized.slice(0, digits.index);
  const suffix = normalized.slice(digits.index + digits[0].length);
  const label = prefix.replace(DECORATION, '');
  // Distinguish a sign from a label separator (−2 vs part-2), and comparisons from brackets.
  if (!label && /[.,-]\s*$/u.test(prefix)) return false;
  if (/[<>]$/u.test(prefix) && !suffix.startsWith('>')) return false;
  if (/[%‰‱]/u.test(suffix)) return false;
  return ID_LABEL.test(label) && suffix.replace(DECORATION, '') === '';
}

function usable(id: number, observation: string) {
  const text = observation.trim();
  if (text.length < 2 || text.length > 256 || !/[\p{L}\p{N}]/u.test(text)) return false;
  return !identifierOnly(id, text);
}

function checkCoverage(source: Whole | Segment, visuals: Note['visuals']) {
  const images = source.parts.filter((part) => part.kind === 'image');
  if (
    (source.kind === 'whole' && !images.length) ||
    images.length !== visuals.length ||
    visuals.some(({ id, observation }, i) => id !== images[i]?.id || !usable(id, observation))
  )
    throw new MaterialError('material-incomplete');
}

export function readVisualEvidence(source: Whole, input: unknown) {
  const evidence = visualEvidence.safeParse(input).data;
  if (!evidence) throw new MaterialError('material-incomplete');
  checkCoverage(source, evidence.visuals);
  return evidence.visuals;
}

export function readSegmentEvidence(source: Segment, input: unknown): Note {
  const note = segmentNoteSchema.safeParse(input).data;
  if (note?.segment !== source.segment || note.summary.length > 2048) {
    throw new MaterialError('material-incomplete');
  }
  checkCoverage(source, note.visuals);
  return note;
}
