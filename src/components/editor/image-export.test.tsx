import { afterEach, expect, it, vi } from 'vitest';
import { mapOf, node } from '../../../tests/support/map-domain';
import * as acl from '../../contexts/export/acl/map';
import * as geometry from '../../contexts/export/domain/image-geometry';
import * as writer from '../../contexts/export/domain/svg';
import { buildSvg } from './image-export';

const map = mapOf(
  node('r', [node('a', [], { color: 'red' })], { collapsed: true }),
  node('b', [], { position: { x: 10, y: 100 } }),
);
const palette = {
  background: '#ffffff',
  foreground: '#101010',
  border: '#222222',
  edge: '#333333',
  nodes: {
    red: '#aa0000',
    orange: '#dd9900',
    yellow: '#eeee00',
    green: '#00aa00',
    blue: '#0000cc',
    purple: '#cc00cc',
  },
};

function browser() {
  const style = document.documentElement.style;
  const { nodes, ...base } = palette;
  for (const [name, value] of Object.entries(base)) style.setProperty('--export-' + name, value);
  for (const [name, value] of Object.entries(nodes))
    style.setProperty('--export-node-' + name, value);
  const fonts = new Map<string, string>();
  const context = {
    font: '',
    measureText(text: string) {
      fonts.set(text, this.font);
      return { width: 30 };
    },
  };
  // jsdom has no real canvas. Only the font and measured advance cross this boundary.
  const getContext = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(context as CanvasRenderingContext2D);
  return { fonts, getContext, style };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('style');
});

it('measures both roots at 600 and their descendants in the regular export font', () => {
  const { fonts, getContext } = browser();
  const xml = buildSvg(map);
  const font = '14px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  expect(getContext).toHaveBeenCalledWith('2d');
  expect(fonts.get('R')).toBe('600 ' + font);
  expect(fonts.get('B')).toBe('600 ' + font);
  expect(fonts.get('A')).toBe(font);
  expect(xml).toContain('width="54"');
});

it('passes the real measured tree and expanded layout to the writer in order', () => {
  browser();
  const read = vi.spyOn(acl, 'toReadModel');
  const size = vi.spyOn(geometry, 'nodeSizes');
  const layout = vi.spyOn(acl, 'expandedLayout');
  const serialize = vi.spyOn(writer, 'toSvg');
  const result = buildSvg(map);
  expect(read).toHaveBeenCalledBefore(size);
  expect(size).toHaveBeenCalledBefore(layout);
  expect(layout).toHaveBeenCalledBefore(serialize);
  const tree: unknown = read.mock.results[0]?.value;
  const measure = size.mock.calls[0]?.[1];
  expect(size).toHaveBeenCalledExactlyOnceWith(tree, expect.any(Function), {
    maxWidth: acl.NODE_MAX_WIDTH,
    padding: acl.ESTIMATE_PADDING,
    minWidth: acl.ESTIMATE_MIN_WIDTH,
    minHeight: acl.ESTIMATE_HEIGHT,
  });
  expect(layout).toHaveBeenCalledExactlyOnceWith(map, size.mock.results[0]?.value);
  expect(serialize).toHaveBeenCalledExactlyOnceWith(
    tree,
    layout.mock.results[0]?.value,
    measure,
    palette,
  );
  expect(result).toBe(serialize.mock.results[0]?.value);
});

it('reads the current export palette on every call and rejects an unusable fill', () => {
  const { style } = browser();
  expect(buildSvg(map)).toContain('fill="#aa0000"');
  style.setProperty('--export-node-red', ' #ef0123 ');
  expect(buildSvg(map)).toContain('fill="#ef0123"');
  style.removeProperty('--export-node-red');
  expect(() => buildSvg(map)).toThrow('Invalid export colour');
});

it('rejects a missing 2D context', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  expect(() => buildSvg(map)).toThrow('Canvas 2D');
});

it('expands the CSS optimizer’s three-digit shorthand to six-digit SVG colours', () => {
  const { style } = browser();
  style.setProperty('--export-background', '#fff');
  style.setProperty('--export-node-red', '#f8A');
  const xml = buildSvg(map);
  expect(xml).toContain('fill="#ffffff"');
  expect(xml).toContain('fill="#ff88AA"');
});
