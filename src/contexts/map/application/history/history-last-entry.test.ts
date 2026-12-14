import { describe, expect, it } from 'vitest';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import type { TreeOp } from '../../domain/tree-op';
import { History } from './history';

// The read-only lastEntry accessor (fixture #681): the newest undo step, by identity, so a caller
// can tell whether a step it saw is still the newest. Reading it changes nothing.

const ADD_A: TreeOp = { op: 'add_children', parentId: 'r', children: [{ id: 'a', text: 'A' }] };
const ADD_B: TreeOp = { op: 'add_children', parentId: 'r', children: [{ id: 'b', text: 'B' }] };

describe('History.lastEntry', () => {
  it('is the entry a dispatch or a closed group pushed, and the earlier one after an undo', () => {
    const history = new History();
    expect(history.lastEntry).toBeUndefined();
    const one = history.dispatch(mapOf(node('r')), ADD_A);
    const first = history.lastEntry;
    expect(first).toMatchObject({ ops: [ADD_A], label: 'add_children' });
    history.beginGroup('generate');
    const two = history.dispatch(one, ADD_B);
    expect(history.lastEntry).toBe(first);
    history.endGroup();
    const grouped = history.lastEntry;
    expect(grouped).toMatchObject({ ops: [ADD_B], label: 'generate' });
    history.undo(two);
    expect(history.lastEntry).toBe(first);
    expect(history.canRedo).toBe(true);
  });

  it('is the same entry object again after a redo', () => {
    const history = new History();
    const one = history.dispatch(mapOf(node('r')), ADD_A);
    const entry = history.lastEntry;
    expect(entry).toMatchObject({ ops: [ADD_A] });
    history.redo(history.undo(one));
    expect(history.lastEntry).toBe(entry);
  });
});
