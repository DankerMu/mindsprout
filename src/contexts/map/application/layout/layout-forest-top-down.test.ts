import { expect, it } from 'vitest';
import { deepFreeze, mapOf, node } from '../../../../../tests/support/map-domain';
import { contentBounds, layoutForest } from './layout-forest';

const direction = 'TB';

it('places unequal upright siblings left to right and connects every level bottom to top', () => {
  const map = mapOf(node('r', [node('a', [node('c')]), node('b')]));
  const nodeSize = new Map([
    ['r', { width: 100, height: 42 }],
    ['a', { width: 160, height: 72 }],
    ['b', { width: 80, height: 26 }],
    ['c', { width: 60, height: 30 }],
  ]);
  const options = { direction, nodeSize, gap: 10 } as const;
  const before = structuredClone({ map, options });
  deepFreeze(map);
  deepFreeze(options);
  const result = layoutForest(map, options);

  // The two centres are 130 px apart around the root's centre at x = 50.
  expect([...result.positions]).toStrictEqual([
    ['r', { x: 0, y: 0 }],
    ['a', { x: -95, y: 52 }],
    ['c', { x: -45, y: 134 }],
    ['b', { x: 75, y: 52 }],
  ]);
  expect([...result.sizes.keys()]).toEqual(['r', 'a', 'c', 'b']);
  expect(result.sizes).toStrictEqual(nodeSize);
  const sides = { source: 'bottom', target: 'top' };
  expect(result.edges).toStrictEqual([
    { source: 'r', target: 'a', sides },
    { source: 'a', target: 'c', sides },
    { source: 'r', target: 'b', sides },
  ]);
  expect(contentBounds(result)).toEqual({ minX: -95, minY: 0, maxX: 155, maxY: 164 });
  expect(layoutForest(map, options)).toStrictEqual(result);
  expect({ map, options }).toStrictEqual(before);
  // A pass in the other direction must not leak orientation or mutate the measurements.
  const lr = layoutForest(map, { ...options, direction: 'LR' });
  expect([...lr.positions]).toEqual([
    ['r', { x: 0, y: 0 }],
    ['a', { x: 110, y: -44.5 }],
    ['c', { x: 280, y: -23.5 }],
    ['b', { x: 110, y: 37.5 }],
  ]);
  expect(lr.edges).toStrictEqual([
    { source: 'r', target: 'a' },
    { source: 'a', target: 'c' },
    { source: 'r', target: 'b' },
  ]);
});

it('clears wrapped CJK and Latin titles with missing and invalid measurements', () => {
  const map = mapOf(
    node('r', [
      node('a', [node('c')], { text: '字'.repeat(37) }),
      node('b', [node('d', [node('e')])], { text: 'x'.repeat(65) }),
    ]),
  );
  const nodeSize = new Map([
    ['a', { width: 0, height: 1 }],
    ['c', { width: 330, height: 64 }],
    ['d', { width: 410, height: 27 }],
  ]);
  const { sizes, positions } = layoutForest(map, { direction, nodeSize });
  expect(sizes.get('a')).toEqual({ width: 276, height: 72 });
  expect(sizes.get('b')).toEqual({ width: 280, height: 72 });
  // E is below both its short parent D and the taller C at that depth.
  expect([...positions].map(([id, { y }]) => [id, y])).toEqual([
    ['r', 0],
    ['a', 64],
    ['c', 168],
    ['b', 64],
    ['d', 168],
    ['e', 264],
  ]);
  // Cousins require more room than their parents. Both levels must keep the gap.
  const left = positions.get('a')?.x ?? Infinity;
  expect(positions.get('b')?.x).toBeGreaterThanOrEqual(left + 276 + 32);
  const childLeft = positions.get('c')?.x ?? Infinity;
  expect(positions.get('d')?.x).toBeGreaterThanOrEqual(childLeft + 330 + 32);
});

it('anchors each tree independently and omits collapsed descendants before spacing', () => {
  const position = { x: -300.5, y: -200.25 };
  const root = node('r', [node('a', [node('hidden')], { collapsed: true }), node('b')]);
  const map = mapOf(root, node('f', [node('g')], { position }));
  const options = {
    direction,
    gap: 0,
    nodeSize: new Map([
      ['hidden', { width: 1000, height: 1500 }],
      ['f', { width: 200, height: 100 }],
    ]),
  } as const;
  const result = layoutForest(map, options);
  expect([...result.positions]).toStrictEqual([
    ['r', { x: 0, y: 0 }],
    ['a', { x: -24, y: 32 }],
    ['b', { x: 24, y: 32 }],
    ['f', position],
    ['g', { x: -224.5, y: -100.25 }],
  ]);
  expect(result.sizes.has('hidden')).toBe(false);
  expect(result.edges.map(({ source, target }) => [source, target])).toEqual([
    ['r', 'a'],
    ['r', 'b'],
    ['f', 'g'],
  ]);
  expect(contentBounds(result)).toEqual({ minX: -300.5, minY: -200.25, maxX: 72, maxY: 64 });
  const alone = layoutForest(mapOf(root), options);
  expect([...result.positions].slice(0, 3)).toStrictEqual([...alone.positions]);
  const corrupt = mapOf(root, node('bad', [], { position: { x: 0, y: Infinity } }));
  expect(() => layoutForest(corrupt, options)).toThrow(/bad/);
});
