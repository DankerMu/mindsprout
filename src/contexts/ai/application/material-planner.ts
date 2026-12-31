import { MaterialError } from '../domain/errors';
import { fitsMaterial } from './context-budget';
import { materialImportTask, segmentContent, synthesisContent } from './import-prompt';
import { type MaterialInput, parseMaterialInput } from './material-input';

type Target = Parameters<typeof materialImportTask>[0];
type Source = Extract<Parameters<typeof materialImportTask>[1], { kind: 'paste' | 'file' }>;
type Segment = Extract<MaterialInput, { kind: 'segment' }>;
type Parts = Segment['parts'];

// Bound both extraction cost and the number of notes the final conversation has to absorb.
const MAX_SEGMENTS = 16;
const ATTEMPTS = 2; // Each task gets at most one retry before output.

// Doubling bounds the work on large sources with a small model window.
function longest(limit: number, accepts: (n: number) => boolean) {
  let low = 0;
  let high = 1;
  while (high <= limit && accepts(high)) {
    low = high;
    high *= 2;
  }
  high = Math.min(limit + 1, high);
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (accepts(mid)) low = mid;
    else high = mid;
  }
  return low;
}

// A complete part has no range marker and can fit even if a shorter fragment would not.
// Only after testing complete parts is the fragment cost monotone.
function extend(prefix: Parts, parts: Parts, index: number, fits: (p: Parts) => boolean) {
  const next = parts[index];
  if (!next || next.kind === 'image') return;
  const start = next.range?.[0] ?? 0;
  // Index code units once, so prefix probes can slice at scalar boundaries without
  // rebuilding the entire remainder as an array of individual strings.
  const offsets = new Uint32Array(next.text.length + 1);
  let length = 0;
  let units = 0;
  for (const scalar of next.text) {
    units += scalar.length;
    offsets[++length] = units;
  }
  const slice = (from: number, to: number) => {
    const range: [number, number] = [start + from, start + to];
    return { ...next, text: next.text.slice(offsets[from], offsets[to]), range };
  };
  const n = longest(length - 1, (size) => fits([...prefix, slice(0, size)]));
  if (n > 0) {
    prefix.push(slice(0, n));
    parts[index] = slice(n, length);
  }
}

function pack(parts: Parts, pages: number, contextTokens: number) {
  const chunks: Segment[] = [];
  let index = 0;
  while (index < parts.length) {
    const segment = chunks.length + 1;
    if (segment > MAX_SEGMENTS) throw new MaterialError('material-too-large');
    const fits = (prefix: Parts) =>
      fitsMaterial(segmentContent({ segment, parts: prefix }), contextTokens);
    const length = longest(parts.length - index, (n) => fits(parts.slice(index, index + n)));
    const prefix = parts.slice(index, index + length);
    index += length;
    extend(prefix, parts, index, fits);
    if (!prefix.length) throw new MaterialError('material-too-large');
    const chunk = parseMaterialInput({ kind: 'segment', segment, pages, parts: prefix });
    if (chunk?.kind !== 'segment') throw new MaterialError('material-incomplete');
    chunks.push(chunk);
  }
  return chunks;
}

// Source has passed intake. The execution path needs chunks, but the public plan
// discloses only the strategy, segment count and call ceiling from this result.
export function planMaterial(target: Target, source: Source, contextTokens: number) {
  const task = materialImportTask(target, source);
  const calls = ATTEMPTS * task.maxTurns;
  if (fitsMaterial(task, contextTokens)) {
    return { strategy: 'whole', segments: 1, maxCalls: calls } as const;
  }
  const input =
    source.kind === 'paste'
      ? { pages: 0, parts: [{ kind: 'text' as const, id: 1, text: source.text }] }
      : source.input;
  const chunks = pack(input.parts.slice(), input.pages, contextTokens);
  if (!fitsMaterial(synthesisContent(target, chunks.length), contextTokens))
    throw new MaterialError('material-too-large');
  return {
    strategy: 'segmented',
    segments: chunks.length,
    maxCalls: ATTEMPTS * chunks.length + calls,
    chunks,
    contextTokens,
  } as const;
}

// The executor supplies validated segment notes. Return the exact task that passed
// admission so a later rebuild cannot change the number of billed input tokens.
export function checkedSynthesisTask(
  target: Target,
  source: Extract<Parameters<typeof materialImportTask>[1], { kind: 'synthesis' }>,
  plan: Extract<ReturnType<typeof planMaterial>, { strategy: 'segmented' }>,
) {
  if (source.input.notes.length !== plan.segments) throw new MaterialError('material-incomplete');
  const task = materialImportTask(target, source);
  if (!fitsMaterial(task, plan.contextTokens)) throw new MaterialError('material-too-large');
  return task;
}
