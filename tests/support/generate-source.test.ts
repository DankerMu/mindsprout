import { describe, expect, it } from 'vitest';
import type { GrowInput } from '../../src/contexts/map/domain/generate-source';
import type { TreeOp } from '../../src/contexts/map/domain/tree-op';
import { FakeAiSource } from './generate-source';

const INPUT: GrowInput = {
  action: 'expand',
  targetId: 'r',
  title: 'Map',
  roots: [{ id: 'r', text: 'Root', note: 'kept in the fake input', children: [] }],
};
const OP: TreeOp = {
  op: 'add_children',
  parentId: 'r',
  children: [{ id: 'c', text: 'Child' }],
};

describe('FakeAiSource Grow runs', () => {
  it('scripts Grow independently of the existing Generate run list', async () => {
    const source = new FakeAiSource();
    const controller = new AbortController();
    const iterator = source.grow(INPUT, controller.signal)[Symbol.asyncIterator]();
    const run = source.growRun(0);

    expect(source.runs).toStrictEqual([]);
    expect(source.growRuns).toStrictEqual([run]);
    expect(run.input).toBe(INPUT);
    expect(run.signal).toBe(controller.signal);

    const pushed = run.push(OP);
    expect(await iterator.next()).toStrictEqual({ done: false, value: { type: 'op', op: OP } });
    run.finish();
    expect(await iterator.next()).toStrictEqual({ done: true, value: undefined });
    await pushed;
    expect(source.runs).toStrictEqual([]);
  });
});
