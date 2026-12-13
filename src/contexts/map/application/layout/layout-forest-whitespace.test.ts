import { describe, expect, it } from 'vitest';
import { estimateNodeSize } from './layout-forest';

// Seam: estimateNodeSize. The node title renders under CSS `white-space: normal` (MindNodeView.tsx),
// which collapses every run of space, tab, line feed and carriage return into one space and drops
// it at the start of a line. Hand-traced at 8 px per narrow code point, 14 per wide one, a 256 px
// content line (280 - 24) and 32 px height plus 20 per extra line.
describe('estimateNodeSize under white-space: normal', () => {
  it.each([
    ['a leading space before a word that fills the line', ` ${'a'.repeat(30)} b`, 280, 32],
    ['a leading space before an overlong word', ` ${'a'.repeat(64)}`, 280, 52],
    [
      'a line feed between two words, wrapped at it',
      `${'a'.repeat(20)}\n${'b'.repeat(20)}`,
      184,
      52,
    ],
    ['a tab between two words, wrapped at it', `${'a'.repeat(20)}\t${'b'.repeat(20)}`, 184, 52],
    ['a carriage return between two words', `${'a'.repeat(20)}\r${'b'.repeat(20)}`, 184, 52],
    ['a run of spaces collapsed to one', `${'a'.repeat(16)}    ${'b'.repeat(15)}`, 280, 32],
    ['leading line breaks and tabs dropped', `\n\t\r ${'a'.repeat(32)}`, 280, 32],
  ])('measures %s', (_case, text, width, height) => {
    expect(estimateNodeSize(text)).toStrictEqual({ width, height });
  });

  it.each([
    ['a line feed', 'a\nb'],
    ['three spaces', 'a   b'],
    ['a tab', 'a\tb'],
    ['a carriage return and a line feed', 'a\r\nb'],
  ])('measures a title split by %s like one split by a space', (_case, text) => {
    expect(estimateNodeSize(text)).toStrictEqual(estimateNodeSize('a b'));
  });

  it('keeps one trailing space at the end of the text', () => {
    expect(estimateNodeSize('idea \n\t')).toStrictEqual({ width: 64, height: 32 });
  });

  // Regression guard: CSS collapses only the four characters above. U+3000 (wide), U+00A0 and
  // U+FEFF (narrow) keep their width, at the start of the text too.
  const IDEOGRAPHIC_SPACE = String.fromCodePoint(0x3000);
  const NO_BREAK_SPACE = String.fromCodePoint(0xa0);
  const ZERO_WIDTH_NO_BREAK_SPACE = String.fromCodePoint(0xfeff);
  it.each([
    ['ideographic spaces', IDEOGRAPHIC_SPACE.repeat(10), 164],
    ['no-break spaces', NO_BREAK_SPACE.repeat(10), 104],
    ['zero-width no-break spaces only', ZERO_WIDTH_NO_BREAK_SPACE.repeat(10), 104],
    ['a leading ideographic space', `${IDEOGRAPHIC_SPACE}${'a'.repeat(10)}`, 118],
  ])('keeps the width of %s', (_case, text, width) => {
    expect(estimateNodeSize(text)).toStrictEqual({ width, height: 32 });
  });
});
