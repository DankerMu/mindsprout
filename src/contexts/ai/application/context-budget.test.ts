import { describe, expect, it } from 'vitest';
import { calibration, estimateTokens, fits, fitsMaterial, requestText } from './context-budget';
import { materialImportTask } from './import-prompt';
import { parseMaterialInput } from './material-input';
import { renderOutline } from './outline';
import type { AiTask } from './provider';

// A text of `n` ASCII characters times three estimates to exactly `n`.
const asciiOf = (estimate: number): string => 'a'.repeat(estimate * 3);

describe('fitsMaterial', () => {
  const image = {
    kind: 'image',
    id: 1,
    page: 1,
    width: 513,
    height: 512,
    mediaType: 'image/png',
    bytes: new Uint8Array(8192),
  } as const;

  it('admits exactly 952 text tokens and a 513 by 512 scan at the 3000-token bound', () => {
    const user = [{ kind: 'text', text: asciiOf(52) }, image] as const;
    expect(fitsMaterial({ system: asciiOf(900), user }, 3750)).toBe(true);
    expect(fitsMaterial({ system: asciiOf(901), user }, 3750)).toBe(false);
  });

  // The one-token instruction sits beside one, two or four complete tile charges.
  it.each([
    [1, 1, 1282],
    [512, 512, 1282],
    [512, 513, 2562],
    [513, 512, 2562],
    [513, 513, 5122],
  ])('counts started tiles for a %i by %i image', (width, height, minimum) => {
    const task = { system: 'abc', user: [{ ...image, width, height }] };
    expect(fitsMaterial(task, minimum)).toBe(true);
    expect(fitsMaterial(task, minimum - 1)).toBe(false);
  });

  it('charges both scans and the marked node outline, table and page labels from the builder', () => {
    const target = {
      scope: 'node' as const,
      targetId: 'n',
      title: '会议',
      roots: [{ id: 'n', text: '决议', children: [] }],
    };
    const table = { kind: 'table', id: 2, page: 3, text: '周次\t6' };
    const scan = { ...image, id: 3, page: 3, width: 512 };
    const input = parseMaterialInput({ kind: 'whole', pages: 3, parts: [image, table, scan] });
    if (input?.kind !== 'whole') throw Error('invalid material fixture');
    const task = materialImportTask(target, { kind: 'file', input });
    const outline = renderOutline(target.title, target.roots, { form: 'target', targetId: 'n' });
    const text =
      task.system +
      outline.text +
      '\n\n待导入的文本：\n' +
      '[part 1 page 1 image]\n[part 2 page 3 table]\n周次\t6\n[part 3 page 3 image]\n';
    const minimum = Math.ceil(((estimateTokens(text) + 3072) * 5) / 4);
    expect(fitsMaterial(task, minimum)).toBe(true);
    expect(fitsMaterial(task, minimum - 1)).toBe(false);
  });

  it('rounds the combined instruction and text once, ignoring Chat history', () => {
    const task = {
      system: asciiOf(798) + 'a',
      messages: [{ role: 'user', text: asciiOf(1000) }],
      user: [{ kind: 'text', text: '你' }] as const,
    };
    // 798 + one third + 1.5 rounds to 800. Rounding each part would give 801.
    expect(fitsMaterial(task, 1000)).toBe(true);
    expect(fitsMaterial(task, 999)).toBe(false);
  });
});

describe('estimateTokens', () => {
  it.each([
    ['ASCII text', 'abcd', 2],
    ['CJK text', '你好', 3],
    ['mixed text, rounded once after the sum', 'a你', 2],
    ['a surrogate pair, as its two code units', '😀', 3],
    ['the empty text', '', 0],
    ['the last ASCII code unit, at one third each', '\x7f\x7f\x7f', 1],
    ['the first non-ASCII code unit, at one and a half each', '\u0080\u0080', 3],
  ])('estimates %s', (_name, text, estimate) => {
    expect(estimateTokens(text)).toBe(estimate);
  });

  it('sums the thirds before rounding, so a long ASCII text is not overcounted', () => {
    expect(estimateTokens(asciiOf(800))).toBe(800);
    expect(estimateTokens(`${asciiOf(800)}a`)).toBe(801);
  });
});

describe('calibration', () => {
  it.each([
    ['the reported count over the estimate', 3000, 3],
    ['the ratio of an earlier calibrated turn', 2000, 2],
    ['a ratio clamped high', 10000, 4],
    ['a ratio clamped low', 100, 0.25],
  ])('gives %s', (_name, inputTokens, ratio) => {
    expect(calibration({ inputTokens, estimatedTokens: 1000 })).toBe(ratio);
  });

  it('gives 1 without a pair', () => {
    expect(calibration(null)).toBe(1);
  });

  it.each([
    ['zero input tokens', 0, 1000],
    ['negative input tokens', -5, 1000],
    ['a zero estimate', 3000, 0],
    ['a negative estimate', 3000, -1],
    ['both zero', 0, 0],
    ['NaN input tokens', Number.NaN, 1000],
    ['a NaN estimate', 3000, Number.NaN],
    ['infinite input tokens', Number.POSITIVE_INFINITY, 1000],
    ['both infinite', Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
  ])('gives 1 for a pair with %s', (_name, inputTokens, estimatedTokens) => {
    expect(calibration({ inputTokens, estimatedTokens })).toBe(1);
  });
});

describe('fits', () => {
  it.each([
    ['fits exactly at the bound', 1000, 800, true],
    ['does not fit one token over', 1000, 801, false],
    ['rounds the bound down', 1001, 801, false],
  ])('%s (context %i, occupancy %i)', (_name, contextTokens, occupancy, fit) => {
    expect(fits(asciiOf(occupancy), 1, contextTokens)).toBe(fit);
  });

  it('rounds a fractional occupancy up before comparing', () => {
    expect(fits(asciiOf(533), 1.5, 1000)).toBe(true);
    expect(fits(asciiOf(534), 1.5, 1000)).toBe(false);
    // 1601 × 0.5 = 800.5 against 1001 × 0.8 = 800.8: unrounded it would fit.
    expect(fits(asciiOf(1601), 0.5, 1001)).toBe(false);
    expect(fits(asciiOf(1600), 0.5, 1001)).toBe(true);
  });

  it('applies the ratio to the estimate', () => {
    expect(fits(asciiOf(800), 1, 1000)).toBe(true);
    expect(fits(asciiOf(800), 3, 1000)).toBe(false);
    expect(fits(asciiOf(3200), 0.25, 1000)).toBe(true);
    expect(fits(asciiOf(3201), 0.25, 1000)).toBe(false);
  });
});

describe('requestText', () => {
  it('joins the instruction, every prior message and the user message, without a separator', () => {
    const task: Pick<AiTask, 'system' | 'messages' | 'user' | 'tools'> = {
      system: 'S',
      messages: [
        { role: 'user', text: 'u1' },
        { role: 'assistant', text: 'a1' },
      ],
      user: 'U',
      tools: [{ name: 'tool-sentinel', description: 'd', inputSchema: { type: 'object' } }],
    };

    expect(requestText(task)).toBe('Su1a1U');
  });

  it('is the instruction and the user message for a task without prior messages', () => {
    expect(requestText({ system: '系统', user: 'user' })).toBe('系统user');
  });
});
