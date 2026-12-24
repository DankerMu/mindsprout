import { describe, expect, it } from 'vitest';
import { exportFileName } from './file-name';

describe('exportFileName', () => {
  it.each(['png', 'svg', 'md', 'opml'] as const)('appends the complete .%s extension', (ext) => {
    expect(exportFileName('读书计划', ext)).toBe('读书计划.' + ext);
    expect(exportFileName('a'.repeat(120), ext)).toBe('a'.repeat(100) + '.' + ext);
  });

  it('replaces each reserved character separately', () => {
    expect(exportFileName('a/b\\c:d*e?f"g<h>i|j', 'opml')).toBe('a_b_c_d_e_f_g_h_i_j.opml');
  });

  it('replaces a tab', () => {
    expect(exportFileName('a\tb', 'svg')).toBe('a_b.svg');
  });

  it('replaces DEL and C1 controls', () => {
    expect(exportFileName('a\u007fb\u0085c\u009fd', 'md')).toBe('a_b_c_d.md');
  });

  it('replaces every character in both control ranges, including NUL', () => {
    const c0 = Array.from({ length: 32 }, (_, i) => String.fromCodePoint(i)).join('');
    const c1 = Array.from({ length: 33 }, (_, i) => String.fromCodePoint(127 + i)).join('');
    expect(exportFileName(c0 + c1, 'png')).toBe('_'.repeat(65) + '.png');
  });

  it('preserves the neighbours of the control ranges and does not trim the title', () => {
    expect(exportFileName('a ~\u00a0b', 'md')).toBe('a ~\u00a0b.md');
    expect(exportFileName('  ', 'md')).toBe('  .md');
  });

  it('counts supplementary characters as one code point each', () => {
    expect(exportFileName('😀'.repeat(120), 'png')).toBe('😀'.repeat(100) + '.png');
    const exact = 'a'.repeat(99) + '😀';
    expect(exportFileName(exact, 'png')).toBe(exact + '.png');
    expect(exportFileName(exact + 'b', 'png')).toBe(exact + '.png');
  });

  it('counts a replacement at the cut toward the limit', () => {
    expect(exportFileName('a'.repeat(99) + '/b', 'svg')).toBe('a'.repeat(99) + '_.svg');
  });

  it('falls back to mindsprout only for an empty title', () => {
    expect(exportFileName('', 'md')).toBe('mindsprout.md');
    expect(exportFileName('???', 'md')).toBe('___.md');
  });
});
