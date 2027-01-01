import { expect, it } from 'vitest';
import * as acl from '../acl/map';
import { nodeSizes, type ImageLayout } from './image-geometry';
import type { ExportNode } from './read-model';
import { toSvg, type ImagePalette } from './svg';

const palette: ImagePalette = {
  background: '#ffffff',
  foreground: '#010203',
  edge: '#222222',
  border: '#444444',
  nodes: {
    red: '#a10000',
    orange: '#f19203',
    yellow: '#eee001',
    green: '#00bb00',
    blue: '#110099',
    purple: '#bb00ff',
  },
};
const geometry = {
  maxWidth: acl.NODE_MAX_WIDTH,
  padding: acl.ESTIMATE_PADDING,
  minWidth: acl.ESTIMATE_MIN_WIDTH,
  minHeight: acl.ESTIMATE_HEIGHT,
};
const measure = (text: string) => Array.from(text).length * 10;
const leaf = { id: 'a', text: '甲', children: [] };
const root = { id: 'root', text: '主题', children: [leaf] };
const floating = {
  id: 'f',
  text: '灵感',
  position: { x: -120, y: 144 },
  children: [{ id: 'b', text: '待整理', children: [] }],
};
type Roots = Parameters<typeof acl.toReadModel>[0]['roots'];
function render(roots: Roots, paint = palette) {
  const map = { id: 'm', title: '', roots, createdAt: '', updatedAt: '' };
  const tree = acl.toReadModel(map);
  const layout = acl.expandedLayout(map, nodeSizes(tree, measure, geometry));
  return toSvg(tree, layout, measure, paint);
}

it('writes a byte-stable, self-contained image with a 24 px margin on every side', () => {
  const roots = [{ ...leaf, text: '0123456789' }];
  const svg = render(roots);
  expect(svg).toBe(render(roots));
  expect(svg)
    .toBe(`<svg xmlns="http://www.w3.org/2000/svg" width="172" height="80" viewBox="0 0 172 80">
<rect width="172" height="80" fill="#ffffff"/>
<rect x="24" y="24" width="124" height="32" rx="6" fill="#ffffff" stroke="#444444"/>
<text fill="#010203" font-family="system-ui, -apple-system, &quot;PingFang SC&quot;, &quot;Microsoft YaHei&quot;, sans-serif" font-size="14" xml:space="preserve" dominant-baseline="central" font-weight="600"><tspan x="36" y="40">0123456789</tspan></text>
</svg>
`);
});

it('puts all edges behind the nodes, preserves floating subtrees and bolds only roots', () => {
  const svg = render([{ ...root, color: 'red', children: [leaf, { ...leaf, id: 'c' }] }, floating]);
  expect(svg.match(/<rect /g)).toHaveLength(6);
  expect(svg.match(/rx="6"/g)).toHaveLength(5);
  expect(svg.match(/<path /g)).toHaveLength(3);
  expect(svg.lastIndexOf('<path')).toBeLessThan(svg.indexOf('rx="6"'));
  expect(svg.match(/<text /g)).toHaveLength(5);
  expect(svg.match(/<tspan /g)).toHaveLength(5);
  expect(svg.match(/font-weight="\d+"/g)).toEqual([
    'font-weight="600"',
    'font-weight="400"',
    'font-weight="400"',
    'font-weight="600"',
    'font-weight="400"',
  ]);
  expect(svg).toContain('>主题</tspan>');
  expect(svg).toContain('>灵感</tspan>');
  expect(svg).toContain('>待整理</tspan>');
  expect(svg).toContain('<rect x="24" y="');
  expect(svg.match(/rx="6" fill="[^"]+"/g)?.slice(0, 2)).toEqual([
    'rx="6" fill="#a10000"',
    'rx="6" fill="#ffffff"',
  ]);
  expect(new Set(svg.match(/#[\da-f]{6}/g))).toEqual(
    new Set(['#ffffff', '#010203', '#222222', '#444444', '#a10000']),
  );
  expect(svg).not.toMatch(/foreignObject|script|href|url\(|var\(/i);
});

it('uses the supplied colours, never a built-in node colour', () => {
  const svg = render([{ ...leaf, color: 'blue' }], {
    ...palette,
    nodes: { ...palette.nodes, blue: '#123abc' },
  });
  expect(svg).toContain('rx="6" fill="#123abc"');
});

it('uses the measured lines, centred at their own weight and 20 px apart', () => {
  const text = '文'.repeat(60);
  const svg = render([{ ...leaf, text }]);
  expect(svg.match(/<tspan /g)).toHaveLength(3);
  expect(svg).toContain(`<tspan x="36" y="40">${text.slice(0, 25)}</tspan>`);
  expect(svg).toContain(`<tspan x="36" y="60">${text.slice(25, 50)}</tspan>`);
  expect(svg).toContain(`<tspan x="111" y="80">${text.slice(50)}</tspan>`);
});

it('draws the empty title with the minimum box and an empty text element', () => {
  const svg = render([{ ...root, text: '' }]);
  expect(svg).toContain('width="48" height="32" rx="6"');
  expect(svg.match(/<text /g)).toHaveLength(2);
  expect(svg.match(/<tspan /g)).toHaveLength(1);
  expect(svg).toContain('font-weight="600"></text>');
  expect(svg).toContain('>甲</tspan>');
});

it('emits the same bytes for a collapsed, selected, noted node as for the expanded map', () => {
  const books = {
    ...root,
    text: '文学',
    children: [leaf, ...['乙', '丙', '丁'].map((text) => ({ ...leaf, id: text, text }))],
  };
  const changed = { ...books, selected: true, note: 'not shown', collapsed: true };
  const before = structuredClone(changed);
  const svg = render([changed]);
  expect(svg).toBe(render([books]));
  for (const title of ['文学', '甲', '乙', '丙', '丁'])
    expect(svg).toContain('>' + title + '</tspan>');
  expect(changed).toStrictEqual(before);
});

it('treats XML markup and references in titles as data', () => {
  expect(render([{ ...leaf, text: 'A & B <C>' }])).toContain('A &amp; B &lt;C&gt;');
  const svg = render([{ ...leaf, text: '</tspan><script>"\u0001' }]);
  expect(svg).toContain('&lt;/tspan&gt;&lt;script&gt;&quot;');
  expect(svg).not.toContain('<script>');
});

const pair: ExportNode[] = [
  { id: 'p', title: 'AA', children: [{ id: 'c', title: 'B', children: [] }] },
];
function boxes(y = 0): ImageLayout {
  return {
    incoming: new Map([['c', 'right']]),
    positions: new Map([
      ['p', { x: 0, y: 0 }],
      ['c', { x: 184, y }],
    ]),
    sizes: new Map([
      ['p', { width: 124, height: 32, lines: ['AA'] }],
      ['c', { width: 124, height: 32, lines: ['B'] }],
    ]),
    bounds: { minX: 0, minY: 0, maxX: 308, maxY: y + 32 },
  };
}

it.each([
  [0, 'M148 40 C178 40 178 40 208 40'],
  [76, 'M148 40 C178 40 178 116 208 116'],
] as const)(
  'connects both side midpoints with one cubic when the child is %i px lower',
  (y, path) => {
    const svg = toSvg(pair, boxes(y), (line, bold) => line.length * (bold ? 12 : 10), palette);
    expect(svg).toContain(`<path d="${path}" stroke="#222222" fill="none"/>`);
    expect(svg).toContain('<tspan x="74" y="40">AA');
    expect(svg).toContain('<tspan x="265"');
  },
);

it.each([
  ['left', 'M208 40 C178 40 178 116 148 116'],
  ['bottom', 'M86 56 C86 78 270 78 270 100'],
] as const)('connects the %s face with the specified cubic controls', (side, path) => {
  const layout = boxes(76);
  const positions =
    side === 'left'
      ? new Map([
          ['p', { x: 184, y: 0 }],
          ['c', { x: 0, y: 76 }],
        ])
      : layout.positions;
  const svg = toSvg(
    pair,
    { ...layout, positions, incoming: new Map([['c', side]]) },
    measure,
    palette,
  );
  expect(svg).toContain(`<path d="${path}" stroke="#222222" fill="none"/>`);
});

it('refuses a missing edge orientation instead of drawing a disconnected edge', () => {
  expect(() => toSvg(pair, { ...boxes(), incoming: new Map() }, measure, palette)).toThrow(
    'Missing image geometry',
  );
});

it('refuses missing layout data and invalid dimensions or measurements', () => {
  const draw = (layout: ImageLayout) => toSvg(pair, layout, measure, palette);
  expect(() => draw({ ...boxes(), sizes: new Map() })).toThrow('Missing image geometry');
  expect(() => draw({ ...boxes(), positions: new Map() })).toThrow('Missing image geometry');
  expect(() =>
    draw({ ...boxes(), sizes: new Map([['p', { width: 0, height: 32, lines: [] }]]) }),
  ).toThrow(RangeError);
  expect(() => draw({ ...boxes(), positions: new Map([['p', { x: Infinity, y: 0 }]]) })).toThrow(
    RangeError,
  );
  for (const width of [NaN, -1, 125])
    expect(() => toSvg(pair, boxes(), () => width, palette)).toThrow('Invalid line width');
});

it('refuses geometry that would clip a node or its retained lines', () => {
  const layout = boxes();
  const bounds = { ...layout.bounds, maxX: 180 };
  expect(() => toSvg(pair, { ...layout, bounds }, measure, palette)).toThrow(RangeError);
  const sizes = new Map(layout.sizes);
  sizes.set('p', { width: 124, height: 32, lines: ['A', 'A'] });
  expect(() => toSvg(pair, { ...layout, sizes }, measure, palette)).toThrow(RangeError);
});

it('refuses invalid paint rather than writing a reference or an injected attribute', () => {
  const bad = 'url(https://example.com)';
  for (const key of ['background', 'foreground', 'edge', 'border']) {
    expect(() => render([root], { ...palette, [key]: bad })).toThrow();
  }
  expect(() =>
    render([{ ...leaf, color: 'blue' }], {
      ...palette,
      nodes: { ...palette.nodes, blue: '#ffffff" href="x' },
    }),
  ).toThrow();
});
