import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ColorToken, MindMap, MindNode } from '../../map/domain/types';
import type { ExportColor, ExportNode } from '../domain/read-model';
import { imageBounds, nodeSizes } from '../domain/image-geometry';
import { toMarkdown } from '../domain/markdown';
import { toOpml } from '../domain/opml';
import * as acl from './map';
import { toReadModel } from './map';

function mapOf(roots: MindNode[]): MindMap {
  return {
    id: 'm1',
    title: '年度阅读',
    roots,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  };
}

function keysOf(nodes: readonly ExportNode[]): string[][] {
  return nodes.flatMap((node) => [Object.keys(node).sort(), ...keysOf(node.children)]);
}

describe('toReadModel', () => {
  it("keeps the read model's colour equal to the map's ColorToken", () => {
    expectTypeOf<ExportColor>().toEqualTypeOf<ColorToken>();
  });

  it('turns the map-to-read-model scenario into one tree per root', () => {
    // map-export "Map to read model".
    const map = mapOf([
      {
        id: 'r1',
        text: '想法',
        note: '备注',
        color: 'red',
        collapsed: true,
        children: [{ id: 'c1', text: '甲', children: [] }],
      },
      { id: 'f1', text: '灵感', position: { x: 300, y: 200 }, children: [] },
    ]);

    expect(toReadModel(map)).toStrictEqual([
      {
        id: 'r1',
        title: '想法',
        note: '备注',
        color: 'red',
        children: [{ id: 'c1', title: '甲', children: [] }],
      },
      { id: 'f1', title: '灵感', children: [] },
    ]);
  });

  it('carries every node of a collapsed subtree with its notes and colours', () => {
    // map-export "Collapsed nodes are exported": 文学 is collapsed and has four descendants.
    const map = mapOf([
      {
        id: 'root',
        text: '读书计划',
        note: '每月读两本。',
        children: [
          {
            id: 'lit',
            text: '文学',
            collapsed: true,
            color: 'blue',
            children: [
              {
                id: 'huo',
                text: '《活着》',
                note: '余华著。\n读后写一篇短评。',
                collapsed: true,
                children: [{ id: 'review', text: '短评', color: 'green', children: [] }],
              },
              {
                id: 'wei',
                text: '《围城》',
                children: [{ id: 'qian', text: '钱钟书', collapsed: false, children: [] }],
              },
            ],
          },
          { id: 'classic', text: '1. 重读 *经典* <草稿> & "笔记"', children: [] },
        ],
      },
    ]);

    expect(toReadModel(map)).toStrictEqual([
      {
        id: 'root',
        title: '读书计划',
        note: '每月读两本。',
        children: [
          {
            id: 'lit',
            title: '文学',
            color: 'blue',
            children: [
              {
                id: 'huo',
                title: '《活着》',
                note: '余华著。\n读后写一篇短评。',
                children: [{ id: 'review', title: '短评', color: 'green', children: [] }],
              },
              {
                id: 'wei',
                title: '《围城》',
                children: [{ id: 'qian', title: '钱钟书', children: [] }],
              },
            ],
          },
          { id: 'classic', title: '1. 重读 *经典* <草稿> & "笔记"', children: [] },
        ],
      },
    ]);
  });

  it('puts the primary tree first and the floating roots in roots order', () => {
    // map-export "Floating roots follow the primary tree".
    const map = mapOf([
      { id: 'p', text: '主题', children: [{ id: 'a', text: '甲', children: [] }] },
      {
        id: 'f1',
        text: '灵感',
        position: { x: -40, y: 120 },
        collapsed: true,
        note: '随手记',
        color: 'purple',
        children: [{ id: 'f1c', text: '- 待整理', children: [] }],
      },
      { id: 'f2', text: '待办', position: { x: 600, y: 0 }, children: [] },
    ]);

    const model = toReadModel(map);

    expect(model.map((root) => root.id)).toStrictEqual(['p', 'f1', 'f2']);
    expect(model).toStrictEqual([
      { id: 'p', title: '主题', children: [{ id: 'a', title: '甲', children: [] }] },
      {
        id: 'f1',
        title: '灵感',
        note: '随手记',
        color: 'purple',
        children: [{ id: 'f1c', title: '- 待整理', children: [] }],
      },
      { id: 'f2', title: '待办', children: [] },
    ]);
  });

  it('carries no collapsed and no position member on any node, floating roots included', () => {
    const map = mapOf([
      {
        id: 'p',
        text: '主题',
        collapsed: true,
        note: 'n',
        color: 'orange',
        children: [{ id: 'a', text: '甲', collapsed: false, children: [] }],
      },
      { id: 'f', text: '浮', position: { x: 1, y: 2 }, collapsed: true, children: [] },
    ]);

    expect(keysOf(toReadModel(map))).toStrictEqual([
      ['children', 'color', 'id', 'note', 'title'],
      ['children', 'id', 'title'],
      ['children', 'id', 'title'],
    ]);
  });

  it('passes an empty note and an empty title through verbatim', () => {
    // Dropping an empty note is the serialisers' rule ("Markdown output", "OPML output").
    const map = mapOf([{ id: 'r', text: '', note: '', children: [] }]);

    expect(toReadModel(map)).toStrictEqual([{ id: 'r', title: '', note: '', children: [] }]);
  });

  it('leaves the map it is given unchanged and shares no node with it', () => {
    const child: MindNode = { id: 'c', text: '甲', children: [] };
    const root: MindNode = { id: 'r', text: '想法', collapsed: true, children: [child] };
    const map = mapOf([root]);
    const before = structuredClone(map);

    const [converted] = toReadModel(map);

    expect(map).toStrictEqual(before);
    expect(converted).not.toBe(root);
    expect(converted?.children).not.toBe(root.children);
    expect(converted?.children[0]).not.toBe(child);
  });
});

const geometry = {
  maxWidth: acl.NODE_MAX_WIDTH,
  minWidth: acl.ESTIMATE_MIN_WIDTH,
  minHeight: acl.ESTIMATE_HEIGHT,
  padding: acl.ESTIMATE_PADDING,
};

function sizesFor(map: MindMap) {
  return nodeSizes(toReadModel(map), (text) => text.length * 10, geometry);
}

function branch(id: string, children: MindNode[] = [], text = id): MindNode {
  return { id, text, children };
}

describe('structural export keeps tree order regardless of layout', () => {
  const hidden = { ...branch('B1'), note: '甲 & 乙\n再读' };
  const collapsed = { ...branch('B', [hidden]), collapsed: true };
  const forest = mapOf([
    branch('主题', [branch('A'), collapsed, branch('C'), branch('D')]),
    { ...branch('灵感', [branch('E')]), note: '随记', position: { x: 300, y: 200 } },
    { ...branch('待办'), position: { x: -300, y: -200 } },
  ]);
  const utf8 = new TextEncoder();
  const markdown = utf8.encode(
    '# 主题\n\n- A\n- B\n  - B1\n\n    甲 \\& 乙\n    再读\n\n- C\n- D\n\n# 灵感\n\n随记\n\n- E\n\n# 待办\n',
  );
  const opml = utf8.encode(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<opml version="2.0">',
      '  <head>',
      '    <title>年度阅读</title>',
      '  </head>',
      '  <body>',
      '    <outline text="主题">',
      '      <outline text="A"/>',
      '      <outline text="B">',
      '        <outline text="B1" _note="甲 &amp; 乙&#10;再读"/>',
      '      </outline>',
      '      <outline text="C"/>',
      '      <outline text="D"/>',
      '    </outline>',
      '    <outline text="灵感" _note="随记">',
      '      <outline text="E"/>',
      '    </outline>',
      '    <outline text="待办"/>',
      '  </body>',
      '</opml>',
      '',
    ].join('\n'),
  );

  describe.each([{}, { layout: 'LR' }, { layout: 'TB' }, { layout: 'BOTH' }] as const)(
    'with metadata %j',
    (metadata) => {
      it.each([
        ['Markdown', toMarkdown, markdown],
        ['OPML', toOpml, opml],
      ] as const)(
        'writes the original %s bytes including hidden descendants',
        (_, serialize, expected) => {
          const map = structuredClone({ ...forest, ...metadata });
          const file = serialize(toReadModel(map), map.title);
          expect(utf8.encode(file)).toStrictEqual(expected);
          expect(map).toStrictEqual({ ...forest, ...metadata });
        },
      );
    },
  );
});

describe('expandedLayout', () => {
  it('expands hidden branches on their measured side and keeps overlapping floating anchors', () => {
    const hidden = {
      ...branch('b', [branch('d')], '1234567890'),
      note: 'private',
      collapsed: true,
    };
    const roots = [
      branch('r', [branch('a'), hidden, branch('c')]),
      { ...branch('f', [branch('g'), branch('h')]), position: { x: -155, y: -1 } },
    ];
    const map = { ...mapOf(roots), layout: 'BOTH' } as const;
    const before = structuredClone(map);
    const sizes = sizesFor(map);
    const result = acl.expandedLayout(map, sizes);
    expect([...result.positions]).toStrictEqual([
      ['r', { x: 0, y: 0 }],
      ['a', { x: 80, y: -32 }],
      ['b', { x: -156, y: 0 }],
      ['d', { x: -236, y: 0 }],
      ['c', { x: 80, y: 32 }],
      ['f', { x: -155, y: -1 }],
      ['g', { x: -75, y: -1 }],
      ['h', { x: -235, y: -1 }],
    ]);
    expect([...result.incoming]).toEqual([
      ['a', 'right'],
      ['b', 'left'],
      ['d', 'left'],
      ['c', 'right'],
      ['g', 'right'],
      ['h', 'left'],
    ]);
    expect(imageBounds(result.bounds)).toEqual({ x: -260, y: -56, width: 412, height: 144 });
    expect(acl.expandedLayout({ ...map, layout: 'LR' }, sizes)).toStrictEqual(
      acl.expandedLayout(mapOf(roots), sizes),
    );
    sizes.delete('d');
    expect(() => acl.expandedLayout(map, sizes)).toThrow('Missing or invalid size for d');
    expect(map).toStrictEqual(before);
  });

  it('offers the conversion, expanded layout and original geometry only', () => {
    expect(Object.keys(acl).sort()).toEqual([
      'ESTIMATE_HEIGHT',
      'ESTIMATE_MIN_WIDTH',
      'ESTIMATE_PADDING',
      'NODE_MAX_WIDTH',
      'expandedLayout',
      'toReadModel',
    ]);
    expect(geometry.maxWidth - geometry.padding).toBe(256);
  });

  it('uses the layout constants for one line, a wrapped title and both minimums', () => {
    const map = mapOf([
      branch(
        'one',
        [branch('two', [], '字'.repeat(30)), branch('empty', [], ''), branch('x')],
        '1234567890',
      ),
    ]);
    const sizes = sizesFor(map);
    expect(sizes.get('one')).toMatchObject({ width: 124, height: 32 });
    expect(sizes.get('two')).toMatchObject({ width: 274, height: 52 });
    expect(sizes.get('empty')).toEqual({ width: 48, height: 32, lines: [] });
    expect(sizes.get('x')).toMatchObject({ width: 48, height: 32 });
  });

  it('positions all four descendants of a collapsed node without modifying the map', () => {
    const lit = {
      ...branch('文学', [
        { ...branch('a', [branch('c')], 'x'.repeat(60)), collapsed: true },
        branch('b', [branch('d')]),
      ]),
      collapsed: true,
    };
    const map = mapOf([{ ...branch('r', [lit]), collapsed: true }]);
    const before = structuredClone(map);
    const sizes = sizesFor(map);
    const layout = acl.expandedLayout(map, sizes);
    expect([...layout.positions.keys()]).toEqual(['r', '文学', 'a', 'c', 'b', 'd']);
    expect(layout.sizes).toEqual(sizes);
    expect(layout.sizes.get('a')).toMatchObject({ width: 274, height: 72 });
    const a = layout.positions.get('a');
    if (!a) throw Error('missing node a');
    expect(layout.positions.get('b')?.y).toBeGreaterThanOrEqual(a.y + 72);
    expect(layout.positions.get('c')?.x).toBeGreaterThan(a.x + 274);
    expect(map).toStrictEqual(before);
  });

  it('translates the whole floating subtree, preserving even an overlapping anchor', () => {
    function layoutAt(x: number, y: number) {
      const map = mapOf([
        { ...branch('r1', [branch('c1')]), collapsed: true },
        { ...branch('f1', [branch('child')]), position: { x, y } },
      ]);
      return acl.expandedLayout(map, sizesFor(map));
    }
    const first = layoutAt(300, 200);
    const second = layoutAt(500, 200);
    expect(first.positions.get('f1')).toEqual({ x: 300, y: 200 });
    expect(first.positions.get('c1')).toEqual(second.positions.get('c1'));
    for (const id of ['f1', 'child']) {
      const point = first.positions.get(id);
      if (!point) throw Error('missing ' + id);
      expect(second.positions.get(id)).toEqual({ x: point.x + 200, y: point.y });
    }
    expect(layoutAt(10, 10).positions.get('f1')).toEqual({ x: 10, y: 10 });
    expect(imageBounds(first.bounds)).toEqual({ x: -24, y: -24, width: 502, height: 280 });
  });

  it('refuses a missing or invalid size instead of silently using the canvas estimate', () => {
    const map = mapOf([branch('r')]);
    expect(() => acl.expandedLayout(map, new Map())).toThrow(/r/);
    const invalid = new Map([['r', { width: NaN, height: 20, lines: [] }]]);
    expect(() => acl.expandedLayout(map, invalid)).toThrow(/r/);
    expect(() => acl.expandedLayout(mapOf([]), new Map())).toThrow(/empty/);
  });
});
