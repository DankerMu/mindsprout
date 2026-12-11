import { describe, expect, it } from 'vitest';
import type {
  AiSourceEvent,
  ChatInput,
  GrowInput,
  ImportInput,
} from '../../src/contexts/map/domain/generate-source';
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

describe('FakeAiSource Import runs', () => {
  it('scripts Import independently of the Generate and Grow run lists', async () => {
    const source = new FakeAiSource();
    const controller = new AbortController();
    const input: ImportInput = {
      text: '  Pasted text ',
      scope: 'node',
      targetId: 'r',
      title: 'Map',
      roots: INPUT.roots,
    };
    const iterator = source.importText(input, controller.signal)[Symbol.asyncIterator]();
    const run = source.importRun(0);

    expect(source.importRuns).toStrictEqual([run]);
    expect(run.input).toBe(input);
    expect(run.signal).toBe(controller.signal);
    expect(() => source.importRun(1)).toThrow('expected import call #1');

    run.fail(new Error('import failed'));
    await expect(iterator.next()).rejects.toThrow('import failed');
    expect({ runs: source.runs, growRuns: source.growRuns }).toStrictEqual({
      runs: [],
      growRuns: [],
    });
  });
});

describe('FakeAiSource Chat runs', () => {
  it('scripts Chat events of every type independently of the other run lists', async () => {
    const source = new FakeAiSource();
    const controller = new AbortController();
    const input: ChatInput = {
      mapId: 'm',
      message: '你好',
      title: 'Map',
      roots: INPUT.roots,
      selectedIds: ['r'],
    };
    const iterator = source.chat(input, controller.signal)[Symbol.asyncIterator]();
    const run = source.chatRun(0);

    expect(source.chatRuns).toStrictEqual([run]);
    expect(run.input).toBe(input);
    expect(run.signal).toBe(controller.signal);
    expect(() => source.chatRun(1)).toThrow('expected chat call #1');

    const events: AiSourceEvent[] = [
      { type: 'text', delta: '好的' },
      { type: 'op', op: OP },
      { type: 'changes', changes: { added: 1, updated: 0, deleted: 0, moved: 0 } },
    ];
    const pushed = events.map((event) => run.pushEvent(event));
    for (const event of events) {
      expect(await iterator.next()).toStrictEqual({ done: false, value: event });
    }
    run.finish();
    expect(await iterator.next()).toStrictEqual({ done: true, value: undefined });
    await Promise.all(pushed);
    expect([source.runs, source.growRuns, source.importRuns]).toStrictEqual([[], [], []]);
  });
});
