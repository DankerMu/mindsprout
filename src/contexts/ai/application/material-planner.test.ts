import { expect, it } from 'vitest';
import { estimateTokens, fitsMaterial } from './context-budget';
import { segmentContent, synthesisContent } from './import-prompt';
import { MaterialError } from '../domain/errors';
import { parseMaterialInput } from './material-input';
import { planMaterial, checkedSynthesisTask } from './material-planner';

const target = {
  scope: 'map' as const,
  title: 'Map',
  targetId: 'r',
  roots: [{ id: 'r', text: 'Root', children: [] }],
};

it('uses one whole paste when it fits, including the retry ceiling', () => {
  expect(planMaterial(target, { kind: 'paste', text: 'One line' }, 1000)).toEqual({
    strategy: 'whole',
    segments: 1,
    maxCalls: 16,
  });
});

const scan = (page: number) => ({
  id: page,
  page,
  kind: 'image',
  width: 512,
  height: 512,
  mediaType: 'image/png',
  bytes: Uint8Array.of(page),
});
function file(pages: number, parts: unknown[]) {
  const input = parseMaterialInput({ kind: 'whole', pages, parts });
  if (input?.kind !== 'whole') throw Error('invalid fixture');
  return { kind: 'file' as const, input };
}

function overflow(run: () => unknown) {
  expect(run).toThrow(
    expect.toSatisfy((error) => MaterialError.codeOf(error) === 'material-too-large'),
  );
}
it('distinguishes one extraction plus synthesis from whole visual input', () => {
  const source = file(1, [scan(1)]);
  expect(planMaterial(target, source, 3000)).toEqual({
    strategy: 'whole',
    segments: 1,
    maxCalls: 16,
  });
  expect(planMaterial(target, source, 1650)).toMatchObject({
    strategy: 'segmented',
    segments: 1,
    maxCalls: 18,
  });
  overflow(() => planMaterial(target, source, 1000));
});

it('admits 16 indivisible scans but refuses a 17th without returning a prefix', () => {
  const images = Array.from({ length: 17 }, (_, i) => scan(i + 1));
  const source = file(16, images.slice(0, 16));
  const plan = planMaterial(target, source, 2000);
  expect(plan).toEqual({
    strategy: 'segmented',
    segments: 16,
    maxCalls: 48,
    contextTokens: 2000,
    chunks: images.slice(0, 16).map((image, i) => ({
      kind: 'segment',
      segment: i + 1,
      pages: 16,
      parts: [image],
    })),
  });
  overflow(() => planMaterial(target, file(17, images), 2000));
});

it('packs the longest scalar prefix including range markers, across multiple pages', () => {
  const text = '字\t😀\n '.repeat(1400);
  const table = { kind: 'table', page: 1, id: 2, text };
  const prefix = { kind: 'text', page: 1, id: 1, text: 'Header' };
  const image = { ...scan(3) };
  const source = file(3, [prefix, table, image]);
  const plan = planMaterial(target, source, 2000);
  expect(plan).toStrictEqual(planMaterial(target, source, 2000));
  if (plan.strategy !== 'segmented') throw Error('expected segmented');
  const scalars = Array.from(text);
  let offset = 0;
  const joined: string[] = [];
  for (const chunk of plan.chunks) {
    expect(fitsMaterial(segmentContent(chunk), 2000)).toBe(true);
    for (const part of chunk.parts) {
      if (part.kind !== 'table') continue;
      const end = offset + Array.from(part.text).length;
      expect(part).toMatchObject({ id: 2, page: 1, range: [offset, end] });
      joined.push(part.text);
      if (end < scalars.length) {
        const extra = {
          ...part,
          text: part.text + scalars.slice(end, end + 1).join(''),
          range: [offset, end + 1] as [number, number],
        };
        const parts = [...chunk.parts.slice(0, -1), extra];
        expect(fitsMaterial(segmentContent({ ...chunk, parts }), 2000)).toBe(false);
      }
      offset = end;
    }
  }
  expect(joined.join('')).toBe(text);
  expect(plan.chunks.flatMap((c) => c.parts.filter((p) => p.kind !== 'table'))).toStrictEqual([
    prefix,
    image,
  ]);
  expect(plan.chunks[0]?.parts).toHaveLength(2);
  expect(plan.chunks[0]?.parts[1]).toMatchObject({ kind: 'table' });
});

it('splits an oversized paste and preserves the exact untrimmed text', () => {
  const text = ' \t中😀\n'.repeat(850);
  const plan = planMaterial(target, { kind: 'paste', text }, 1000);
  if (plan.strategy !== 'segmented') throw Error('expected segmented');
  expect(
    plan.chunks.flatMap((c) => c.parts.map((p) => (p.kind === 'text' ? p.text : ''))).join(''),
  ).toBe(text);
  expect(plan.maxCalls).toBe(2 * plan.segments + 16);
});

it('rejects the fixed synthesis outline before inference even when the extraction fits', () => {
  const node = { ...target, scope: 'node' as const, title: '会'.repeat(1200) };
  overflow(() => planMaterial(node, { kind: 'paste', text: 'tiny' }, 1000));
});

it('rejects actual notes one token over without dropping the correction', () => {
  const text = 'a'.repeat(2400);
  const plan = planMaterial(target, { kind: 'paste', text }, 1000);
  if (plan.strategy !== 'segmented') throw Error('expected segmented');
  expect(plan.segments).toBe(2);
  const source = (summary: string) => {
    const notes = [
      { segment: 1, summary, visuals: [] },
      { segment: 2, summary: 'week 6', visuals: [] },
    ];
    const input = parseMaterialInput({ kind: 'synthesis', notes });
    if (input?.kind !== 'synthesis') throw Error('bad notes');
    return { kind: 'synthesis' as const, input, origin: { paste: text } };
  };
  const task = checkedSynthesisTask(target, source('a'), plan);
  // An ASCII-only message fits exactly 2400 characters in this 800-token allowance.
  const room = 2400 - task.system.length - '[segment 1]\n\n[segment 2]\nweek 6\n'.length;
  const full = source('x'.repeat(room));
  expect(checkedSynthesisTask(target, full, plan).user).toHaveLength(2);
  overflow(() => checkedSynthesisTask(target, source('x'.repeat(room + 1)), plan));
});

it('keeps an exactly fitting full part, accounting for the next segment’s wider label', () => {
  const { system } = segmentContent({ segment: 1, parts: [] });
  // The lone non-ASCII dash costs 1.5 tokens instead of an ASCII third, leaving room for four fewer bytes.
  const width = 2400 - system.length - 4 - '[segment 9]\n[part 9 text]\n\n'.length;
  const parts = Array.from({ length: 10 }, (_, i) => ({
    kind: 'text',
    id: i + 1,
    text: 'A'.repeat(width),
  }));
  const plan = planMaterial(target, file(0, parts), 1000);
  if (plan.strategy !== 'segmented') throw Error('expected segmented');
  expect(plan.segments).toBe(11);
  expect(plan.chunks[8]?.parts).toStrictEqual([parts[8]]);
  expect(plan.chunks[9]?.parts[0]).toMatchObject({
    id: 10,
    range: [0, width - 2 - ` range [0,${String(width)})`.length],
  });
  expect(plan.chunks[10]?.parts[0]).toMatchObject({ id: 10, range: [expect.any(Number), width] });
});

it('refuses synthesis of fewer notes than planned', () => {
  const plan = planMaterial(target, file(2, [scan(1), scan(2)]), 2000);
  const input = parseMaterialInput({
    kind: 'synthesis',
    notes: [{ segment: 1, summary: 'first', visuals: [{ id: 1, observation: '12 L' }] }],
  });
  if (plan.strategy !== 'segmented' || input?.kind !== 'synthesis') throw Error('bad fixture');
  expect(() =>
    checkedSynthesisTask(target, { kind: 'synthesis', input, origin: 'file' }, plan),
  ).toThrow(expect.toSatisfy((error) => MaterialError.codeOf(error) === 'material-incomplete'));
});

it('charges the fixed outline and both labels even before either summary exists', () => {
  const node = { ...target, scope: 'node' as const, title: '会'.repeat(700) };
  const { system, user } = synthesisContent(node, 2);
  const outline = user[0];
  if (outline?.kind !== 'text') throw Error('missing outline');
  expect(outline.text).toContain('<<TARGET>>');
  const fixed = estimateTokens(system + outline.text + '[segment 1]\n\n[segment 2]\n\n');
  const limit = Math.ceil((fixed * 5) / 4);
  const source = file(2, [scan(1), scan(2)]);
  expect(planMaterial(node, source, limit)).toMatchObject({ strategy: 'segmented', segments: 2 });
  overflow(() => planMaterial(node, source, limit - 1));
});

it('rejects an input whose first segment lost its original ordinal', () => {
  const source = file(2, [scan(1), scan(2)]);
  const first = source.input.parts[0];
  if (!first) throw Error('missing fixture');
  first.id = 2;
  expect(() => planMaterial(target, source, 2000)).toThrow(
    expect.toSatisfy((error) => MaterialError.codeOf(error) === 'material-incomplete'),
  );
});

it('counts the observations with the notes instead of trimming visual details', () => {
  const plan = planMaterial(target, file(2, [scan(1), scan(2)]), 2000);
  const notes = [1, 2].map((segment) => ({
    segment,
    summary: 'a'.repeat(900),
    visuals: [{ id: segment, observation: '图'.repeat(256) }],
  }));
  const input = parseMaterialInput({ kind: 'synthesis', notes });
  if (plan.strategy !== 'segmented' || input?.kind !== 'synthesis') throw Error('bad fixture');
  overflow(() => checkedSynthesisTask(target, { kind: 'synthesis', input, origin: 'file' }, plan));
});
