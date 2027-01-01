import { expect, it } from 'vitest';
import { deepFreeze, mapOf, node } from '../../../../../tests/support/map-domain';
import { History } from '../history/history';
import { contentBounds, layoutForest } from './layout-forest';

const direction = 'BOTH';
const mirrored = { source: 'left', target: 'right' };

it('centres each side independently and retains preorder and measured widths at depth', () => {
  const map = mapOf(
    node('r', [
      node('a', [node('a1')]),
      node('b', [node('e', [node('g')]), node('f')]),
      node('c'),
      node('d'),
    ]),
  );
  const nodeSize = new Map([
    ['r', { width: 100, height: 50 }],
    ['a', { width: 70, height: 22 }],
    ['a1', { width: 140, height: 10 }],
    ['b', { width: 130, height: 50 }],
    ['e', { width: 200, height: 20 }],
    ['f', { width: 30, height: 60 }],
    ['g', { width: 60, height: 12 }],
    ['c', { width: 80, height: 38 }],
    ['d', { width: 40, height: 30 }],
  ]);
  const options = { direction, nodeSize, gap: 10 } as const;
  const before = structuredClone({ map, options });
  deepFreeze(map);
  deepFreeze(options);
  const result = layoutForest(map, options);
  // Root centre y=25. A/C centres are 40 apart and B/D centres are 50 apart.
  // The left side aligns right edges even when siblings have unequal widths.
  expect([...result.positions]).toStrictEqual([
    ['r', { x: 0, y: 0 }],
    ['a', { x: 110, y: -6 }],
    ['a1', { x: 200, y: 0 }],
    ['b', { x: -140, y: -25 }],
    ['e', { x: -350, y: -35 }],
    ['g', { x: -420, y: -31 }],
    ['f', { x: -180, y: -5 }],
    ['c', { x: 110, y: 26 }],
    ['d', { x: -50, y: 35 }],
  ]);
  expect([...result.sizes.keys()]).toEqual([...result.positions.keys()]);
  expect(result.sizes).toStrictEqual(nodeSize);
  expect(result.edges).toStrictEqual([
    { source: 'r', target: 'a' },
    { source: 'a', target: 'a1' },
    { source: 'r', target: 'b', sides: mirrored },
    { source: 'b', target: 'e', sides: mirrored },
    { source: 'e', target: 'g', sides: mirrored },
    { source: 'b', target: 'f', sides: mirrored },
    { source: 'r', target: 'c' },
    { source: 'r', target: 'd', sides: mirrored },
  ]);
  expect(contentBounds(result)).toEqual({ minX: -420, minY: -35, maxX: 340, maxY: 65 });
  expect(layoutForest(map, options)).toStrictEqual(result);
  expect({ map, options }).toStrictEqual(before);
});

it('reassigns sides on deletion and restores them on undo without renumbering collapsed siblings', () => {
  const map = mapOf(
    node('r', [node('a'), node('b', [node('e')], { collapsed: true }), node('c'), node('d')]),
  );
  const project = (input: typeof map) => layoutForest(input, { direction });
  const before = project(map);
  expect([...before.positions.keys()]).toEqual(['r', 'a', 'b', 'c', 'd']);
  expect(before.sizes.has('e')).toBe(false);
  expect(before.edges.map((e) => [e.target, e.sides])).toEqual([
    ['a', undefined],
    ['b', mirrored],
    ['c', undefined],
    ['d', mirrored],
  ]);
  const history = new History();
  const removed = history.dispatch(map, { op: 'delete_node', id: 'a' });
  const result = project(removed);
  expect([...result.positions]).toEqual([
    ['r', { x: 0, y: 0 }],
    ['b', { x: 80, y: -32 }],
    ['c', { x: -80, y: 0 }],
    ['d', { x: 80, y: 32 }],
  ]);
  expect(project(history.undo(removed))).toStrictEqual(before);
});

it('restarts sides at overlapping floating roots and keeps single and collapsed roots anchored', () => {
  const primary = node('r', [node('a')]);
  const position = { x: 0, y: 0 };
  const floating = node('f', [node('x'), node('y')], { position });
  const hidden = node('z', [node('never')], { collapsed: true, position: { x: -12, y: -50 } });
  const map = mapOf(primary, floating, hidden);
  const result = layoutForest(map, { direction });
  expect([...result.positions]).toEqual([
    ['r', position],
    ['a', { x: 80, y: 0 }],
    ['f', position],
    ['x', { x: 80, y: 0 }],
    ['y', { x: -80, y: 0 }],
    ['z', hidden.position],
  ]);
  expect(result.edges).toStrictEqual([
    { source: 'r', target: 'a' },
    { source: 'f', target: 'x' },
    { source: 'f', target: 'y', sides: mirrored },
  ]);
  const moved = mapOf(primary, { ...floating, position: { x: 300, y: 200 } });
  expect([...layoutForest(moved, { direction }).positions]).toEqual([
    ['r', position],
    ['a', { x: 80, y: 0 }],
    ['f', { x: 300, y: 200 }],
    ['x', { x: 380, y: 200 }],
    ['y', { x: 220, y: 200 }],
  ]);
  const corrupt = mapOf(primary, { ...floating, position: { x: NaN, y: 1 } });
  expect(() => layoutForest(corrupt, { direction })).toThrow(/floating root f/);
});

it('uses wrapped estimates for invalid sizes and leaves touching boxes disjoint at zero gap', () => {
  const map = mapOf(
    node('r', [node('a'), node('b', [node('e')], { text: '字'.repeat(37) }), node('c'), node('d')]),
  );
  const nodeSize = new Map([['b', { width: 0, height: 200 }]]);
  const result = layoutForest(map, { direction, gap: 0, nodeSize });
  expect(result.sizes.get('b')).toEqual({ width: 276, height: 72 });
  expect([...result.positions]).toEqual([
    ['r', { x: 0, y: 0 }],
    ['a', { x: 48, y: -16 }],
    ['b', { x: -276, y: -46 }],
    ['e', { x: -324, y: -26 }],
    ['c', { x: 48, y: 16 }],
    ['d', { x: -48, y: 26 }],
  ]);
});
