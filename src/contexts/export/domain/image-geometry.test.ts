import { describe, expect, it } from 'vitest';
import { imageBounds, nodeSizes, pngScale, pngSize, wrapTitle } from './image-geometry';
import type { ExportNode } from './read-model';

const ten = (text: string) => Array.from(text).length * 10;
const width = 256;

describe('PNG canvas limits', () => {
  it.each([
    [1000, 600, 2, 2000, 1200],
    [2048, 2048, 2, 4096, 4096],
    [3000, 1500, 1.9308729171600658, 5792, 2896],
    [8192, 8192, 0.5, 4096, 4096],
    [10000, 3000, 0.7478238651803868, 7478, 2243],
    [30000, 30000, 4096 / 30000, 4096, 4096],
    [20000, 1000, 0.8192, 16384, 819],
    [1000, 20000, 0.8192, 819, 16384],
    [8193, 100, 16384 / 8193, 16384, 199],
    [100000, 4, 0.16384, 16384, 1],
    [123.75, 100.49, 2, 247, 200],
    [1e200, 1e200, 4096 / 1e200, 4096, 4096],
  ])('scales %d × %d without exceeding either bound', (w, h, scale, x, y) => {
    expect(pngScale(w, h)).toBeCloseTo(scale, 14);
    const bitmap = pngSize(w, h);
    expect(bitmap).toEqual({ width: x, height: y });
    expect(Math.max(bitmap.width, bitmap.height)).toBeLessThanOrEqual(16384);
    expect(bitmap.width * bitmap.height).toBeLessThanOrEqual(16777216);
  });

  it.each([0, -1, NaN, Infinity])('rejects an invalid side (%d)', (side) => {
    expect(() => pngSize(side, 100)).toThrow(RangeError);
    expect(() => pngSize(100, side)).toThrow(RangeError);
  });
});

describe('wrapTitle', () => {
  it('keeps a short title on one line and gives an empty title no line', () => {
    expect(wrapTitle('想法', () => 28, width)).toEqual(['想法']);
    expect(wrapTitle('', ten, width)).toEqual([]);
  });

  it('wraps six words into three lines, dropping only the spaces at the breaks', () => {
    const pair = 'abcdefghij klmnopqrst';
    const lines = wrapTitle([pair, pair, pair].join(' '), ten, width);
    expect(lines).toEqual([pair, pair, pair]);
    expect(lines.map(ten)).toEqual([210, 210, 210]);
    expect(wrapTitle('a  b   cc', ten, 40)).toEqual(['a  b', 'cc']);
  });

  it.each(['\n', '\r', '\r\n'])('turns %j into one space or a wrap point', (breakAt) => {
    const lines = wrapTitle('第一行' + breakAt + '第二行', ten, width);
    expect(lines).toEqual(['第一行 第二行']);
    expect(lines.map(ten)).toEqual([70]);
    const word = 'a'.repeat(15);
    expect(wrapTitle(word + breakAt + word, ten, width)).toEqual([word, word]);
  });

  it('measures the whole string, including spacing and kerning', () => {
    const measure = (text: string) => (text === 'AV' ? 15 : ten(text));
    expect(wrapTitle('AV', measure, 15)).toEqual(['AV']);
    expect(wrapTitle('AVT', measure, 15)).toEqual(['AV', 'T']);
  });

  it('keeps a whole word that fits on a fresh line even when its prefix is wider', () => {
    const measure = (text: string) => (text === 'ffi' ? 14 : ten(text));
    expect(wrapTitle('a ffi', measure, 15)).toEqual(['a', 'ffi']);
  });

  it('binds the requested weight to every measurement, including split words', () => {
    const measure = (text: string, bold: boolean) => text.length * (bold ? 12 : 10);
    expect(wrapTitle('abc', measure, 30)).toEqual(['abc']);
    expect(wrapTitle('abc', measure, 30, true)).toEqual(['ab', 'c']);
  });

  it.each(['文', '😀'])('wraps 30 unspaced code points without splitting %s', (char) => {
    expect(wrapTitle(char.repeat(30), ten, width)).toEqual([char.repeat(25), char.repeat(5)]);
  });

  it('splits an overlong word and fits the next word onto its last line', () => {
    const long = 'a'.repeat(60);
    const full = 'a'.repeat(25);
    const end = 'a'.repeat(10);
    expect(wrapTitle(long, ten, width)).toEqual([full, full, end]);
    expect(wrapTitle('start ' + long + ' next', ten, width)).toEqual([
      'start',
      full,
      full,
      end + ' next',
    ]);
  });

  it('refuses an impossible width or a broken measurement rather than clipping', () => {
    for (const invalid of [NaN, Infinity, -1]) {
      expect(() => wrapTitle('x', ten, invalid)).toThrow(RangeError);
      expect(() => wrapTitle('x', () => invalid, width)).toThrow(RangeError);
    }
    expect(() => wrapTitle('x', ten, 0)).toThrow(RangeError);
    expect(() => wrapTitle('x', ten, 9)).toThrow(RangeError);
  });
});

describe('nodeSizes', () => {
  it('uses the supplied geometry and font weight, including for floating roots', () => {
    const title = '字'.repeat(24);
    const child: ExportNode = { id: 'c', title, children: [] };
    const floating = { id: 'f', title, children: [child] };
    const primary = { id: 'p', title, children: [] };
    const measure = (text: string, bold: boolean) => text.length * (bold ? 12 : 10);
    const sizes = nodeSizes([primary, floating], measure, {
      maxWidth: 280,
      padding: 24,
      minWidth: 48,
      minHeight: 32,
    });
    for (const id of ['p', 'f']) {
      expect(sizes.get(id)).toEqual({
        width: 276,
        height: 52,
        lines: ['字'.repeat(21), '字'.repeat(3)],
      });
    }
    expect(sizes.get('c')).toEqual({ width: 264, height: 32, lines: [title] });
  });

  it('honours a different maximum, padding and minimums', () => {
    const sizes = nodeSizes([{ id: 'n', title: '1234', children: [] }], ten, {
      maxWidth: 37,
      padding: 7,
      minWidth: 26,
      minHeight: 56,
    });
    expect(sizes.get('n')).toEqual({ width: 37, height: 56, lines: ['123', '4'] });
  });
});

describe('imageBounds', () => {
  it('offsets a single node by the margin', () => {
    expect(imageBounds({ minX: 0, minY: 0, maxX: 124, maxY: 32 })).toEqual({
      x: -24,
      y: -24,
      width: 172,
      height: 80,
    });
  });

  it('pads a 600 by 240 union on every side, including negative positions', () => {
    expect(imageBounds({ minX: -400, minY: -20, maxX: 200, maxY: 220 })).toEqual({
      x: -424,
      y: -44,
      width: 648,
      height: 288,
    });
  });
});

it('rejects invalid geometry and overflowing coordinates', () => {
  const geometry = { maxWidth: 20, padding: 10, minWidth: 15, minHeight: 12 };
  for (const change of [{ padding: -1 }, { minWidth: 0 }, { minHeight: NaN }, { maxWidth: 8 }]) {
    expect(() => nodeSizes([], ten, { ...geometry, ...change })).toThrow(RangeError);
  }
  expect(() => imageBounds({ minX: -1e308, minY: 0, maxX: 1e308, maxY: 20 })).toThrow(RangeError);
});
