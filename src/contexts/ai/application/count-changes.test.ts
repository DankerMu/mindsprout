import { describe, expect, it } from 'vitest';
import type { NewNode, TreeOp } from '../acl/map';
import { countChanges } from './count-changes';

const ZERO = { added: 0, updated: 0, deleted: 0, moved: 0 };

const leaf = (id: string, children?: NewNode[]): NewNode =>
  children === undefined ? { id, text: id } : { id, text: id, children };

const addChildren = (parentId: string, ...children: NewNode[]): TreeOp => ({
  op: 'add_children',
  parentId,
  children,
});

describe('countChanges', () => {
  it('counts the spec "Change counts" turn as 5 added, 2 updated, 1 deleted, 1 moved', () => {
    // The deleted node `d` has 4 descendants in the map; the op names only `d`.
    const ops: TreeOp[] = [
      addChildren('r', leaf('a1'), leaf('a2'), leaf('a3')),
      addChildren('r', leaf('b1'), leaf('b2')),
      { op: 'update_node', id: 'x', text: 'renamed' },
      { op: 'update_node', id: 'y', color: 'red' },
      { op: 'delete_node', id: 'd' },
      { op: 'move_node', id: 'm', newParentId: 'r' },
    ];
    expect(countChanges(ops)).toEqual({ added: 5, updated: 2, deleted: 1, moved: 1 });
  });

  it('counts every count as 0 for a text-only turn', () => {
    expect(countChanges([])).toEqual(ZERO);
  });

  it('returns counts a caller can change without affecting later turns', () => {
    const first = countChanges([]);
    first.added += 1;
    const second = countChanges([{ op: 'set_root_position', id: 'r', position: { x: 0, y: 0 } }]);
    second.moved += 1;
    expect(countChanges([])).toEqual(ZERO);
    expect(countChanges([{ op: 'delete_node', id: 'd' }])).toEqual({ ...ZERO, deleted: 1 });
  });

  it('counts each child of an add_children op as added', () => {
    expect(countChanges([addChildren('r', leaf('a'), leaf('b'))])).toEqual({ ...ZERO, added: 2 });
  });

  it('counts nested children of an add_children op as added', () => {
    const ops = [addChildren('r', leaf('a', [leaf('a1'), leaf('a2', [leaf('a2x')])]), leaf('b'))];
    expect(countChanges(ops)).toEqual({ ...ZERO, added: 5 });
  });

  it('counts one child with two grandchildren as 3 added', () => {
    const ops = [addChildren('r', leaf('a', [leaf('a1'), leaf('a2')]))];
    expect(countChanges(ops)).toEqual({ ...ZERO, added: 3 });
  });

  it('counts an update_node once whatever fields it sets', () => {
    expect(
      countChanges([{ op: 'update_node', id: 'x', text: 't', note: null, color: 'blue' }]),
    ).toEqual({ ...ZERO, updated: 1 });
  });

  it('counts a collapsed-only update_node as updated', () => {
    expect(countChanges([{ op: 'update_node', id: 'x', collapsed: true }])).toEqual({
      ...ZERO,
      updated: 1,
    });
  });

  it('counts a delete_node once', () => {
    expect(countChanges([{ op: 'delete_node', id: 'd' }])).toEqual({ ...ZERO, deleted: 1 });
  });

  it('counts a reparenting move_node as moved', () => {
    expect(countChanges([{ op: 'move_node', id: 'm', newParentId: 'p', index: 0 }])).toEqual({
      ...ZERO,
      moved: 1,
    });
  });

  it('counts a same-parent reorder as moved', () => {
    const ops: TreeOp[] = [
      { op: 'move_node', id: 'm', newParentId: 'r', index: 2 },
      { op: 'move_node', id: 'm', newParentId: 'r', index: 0 },
    ];
    expect(countChanges(ops)).toEqual({ ...ZERO, moved: 2 });
  });

  it('counts a detaching move_node as moved', () => {
    expect(
      countChanges([{ op: 'move_node', id: 'm', newParentId: null, position: { x: 1, y: 2 } }]),
    ).toEqual({ ...ZERO, moved: 1 });
  });

  it('counts nothing for add_root', () => {
    const op: TreeOp = {
      op: 'add_root',
      node: leaf('r', [leaf('c')]),
      position: { x: 0, y: 0 },
    };
    expect(countChanges([op])).toEqual(ZERO);
  });

  it('counts nothing for set_root_position', () => {
    expect(countChanges([{ op: 'set_root_position', id: 'r', position: { x: 5, y: 6 } }])).toEqual(
      ZERO,
    );
  });

  it('counts nothing for replace_children', () => {
    expect(
      countChanges([{ op: 'replace_children', parentId: 'r', children: [leaf('a'), leaf('b')] }]),
    ).toEqual(ZERO);
  });

  it('sums the counts across ops of mixed kinds', () => {
    const ops: TreeOp[] = [
      addChildren('r', leaf('a')),
      { op: 'set_root_position', id: 'r', position: { x: 0, y: 0 } },
      addChildren('a', leaf('a1', [leaf('a1x')])),
      { op: 'delete_node', id: 'b' },
      { op: 'delete_node', id: 'c' },
      { op: 'move_node', id: 'a', newParentId: 'q' },
      { op: 'update_node', id: 'a', text: 'A' },
    ];
    expect(countChanges(ops)).toEqual({ added: 3, updated: 1, deleted: 2, moved: 1 });
  });
});
