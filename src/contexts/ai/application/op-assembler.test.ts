import { describe, expect, it } from 'vitest';
import {
  call as offerChildren,
  counterIds,
  type ToolCall,
} from '../../../../tests/support/provider-transport';
import { parseTreeOp, type TreeOp } from '../acl/map';
import { ProviderOutputError } from '../domain/errors';
import { type GenerationCaps, PRODUCTION_CAPS } from '../domain/generate-tool';
import { generateTask } from './generate-prompt';
import { importTask } from './import-prompt';
import { createOpAssembler, type OpAssembler } from './op-assembler';
import type { AiEvent, AiTask } from './provider';
import { runTurnLoop, type TurnItem } from './turn-loop';

const ROOT_ID = 'primary-root';

// Deterministic server ids s1, s2, … and one helper for every call, so each emitted op is
// checked against map's TreeOp schema boundary.
function setup(caps: GenerationCaps = PRODUCTION_CAPS) {
  let issued = 0;
  const assembler: OpAssembler = createOpAssembler({
    rootId: ROOT_ID,
    idFactory: () => `s${String((issued += 1))}`,
    caps,
  });
  const offer = (parentId: string, ...ids: string[]): TreeOp[] => {
    const input = { parentId, children: ids.map((id) => ({ id, text: `text ${id}` })) };
    const ops = assembler.assemble({ name: 'add_children', input });
    for (const op of ops) expect(parseTreeOp(op)).toStrictEqual(op);
    return ops;
  };
  return { assembler, offer };
}

function addChildren(parentId: string, children: [id: string, text: string][]): TreeOp {
  return {
    op: 'add_children',
    parentId,
    children: children.map(([id, text]) => ({ id, text })),
  };
}

describe('op assembler: temporary ids', () => {
  it('Model temporary ids are replaced: root maps to the primary root, a to its server id', () => {
    const { assembler, offer } = setup();

    expect(assembler.accepted).toBe(0);
    const first = offer('root', 'a', 'b');
    expect(assembler.accepted).toBe(1);
    const second = offer('a', 'c');
    expect(assembler.accepted).toBe(2);

    expect(first).toStrictEqual([
      addChildren(ROOT_ID, [
        ['s1', 'text a'],
        ['s2', 'text b'],
      ]),
    ]);
    expect(second).toStrictEqual([addChildren('s1', [['s3', 'text c']])]);
    expect(first[0]).not.toHaveProperty('index');
    const ids = JSON.stringify([first, second]);
    expect(ids).not.toContain('"a"');
    expect(ids).not.toContain('"b"');
    expect(ids).not.toContain('"c"');
  });

  it('keeps text longer than 40 characters unchanged', () => {
    const { assembler } = setup();
    const text = '一'.repeat(41);

    const input = { parentId: 'root', children: [{ id: 'a', text }] };
    expect(assembler.assemble({ name: 'add_children', input })).toStrictEqual([
      addChildren(ROOT_ID, [['s1', text]]),
    ]);
  });

  it('Unknown parent is invalid output', () => {
    const { assembler, offer } = setup();
    offer('root', 'a');

    expect(() => offer('never-introduced', 'x')).toThrow(ProviderOutputError);
    expect(() => offer(ROOT_ID, 'x')).toThrow(ProviderOutputError);
    expect(assembler.accepted).toBe(1);
  });

  it('Duplicate temporary id is invalid output when the id was emitted', () => {
    const { offer } = setup();
    offer('root', 'a');

    expect(() => offer('root', 'a')).toThrow(ProviderOutputError);
    expect(() => offer('a', 'a')).toThrow(ProviderOutputError);
  });

  it('Duplicate temporary id is invalid output when the id was dropped', () => {
    const { offer } = setup();
    offer('root', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h');

    expect(() => offer('a', 'h')).toThrow(ProviderOutputError);
    expect(() => offer('h', 'h')).toThrow(ProviderOutputError);
  });

  it('rejects a temporary id repeated within one call, or one named root', () => {
    const { offer } = setup();

    expect(() => offer('root', 'a', 'a')).toThrow(ProviderOutputError);
    expect(() => offer('root', 'root')).toThrow(ProviderOutputError);
  });

  it('a rejected call changes no state', () => {
    const { assembler, offer } = setup();
    offer('root', 'a');

    expect(() => offer('root', 'b', 'a')).toThrow(ProviderOutputError);
    expect(assembler.accepted).toBe(1);
    expect(offer('root', 'b')).toStrictEqual([addChildren(ROOT_ID, [['s2', 'text b']])]);
    expect(assembler.accepted).toBe(2);
  });
});

describe('op assembler: tool name', () => {
  it('rejects a call to another tool without changing state', () => {
    const { assembler } = setup();
    const input = { parentId: 'root', children: [{ id: 'a', text: 'text a' }] };

    expect(() => assembler.assemble({ name: 'keep_children', input })).toThrow(ProviderOutputError);
    expect(assembler.accepted).toBe(0);
    expect(assembler.assemble({ name: 'add_children', input })).toStrictEqual([
      addChildren(ROOT_ID, [['s1', 'text a']]),
    ]);
  });
});

describe('op assembler: malformed tool input', () => {
  it.each([
    ['an unknown field', { parentId: 'root', children: [{ id: 'a', text: 'x' }], index: 0 }],
    ['an empty children list', { parentId: 'root', children: [] }],
    ['empty text', { parentId: 'root', children: [{ id: 'a', text: '' }] }],
    ['a non-object input', '{"parentId":"root","children":[{"id":"a","text":"x"}]}'],
  ])('Malformed tool input is invalid output: %s', (_label, input) => {
    const { assembler } = setup();

    expect(() => assembler.assemble({ name: 'add_children', input })).toThrow(ProviderOutputError);
    expect(assembler.accepted).toBe(0);
  });

  it('uses a fixed message per failure, never echoing model output', () => {
    const { assembler } = setup();
    const call = (parentId: string, id: string, extra = {}) =>
      assembler.assemble({
        name: 'add_children',
        input: { parentId, children: [{ id, text: 'secret text' }], ...extra },
      });

    expect(() => call('root', 'secret-id', { secret: 1 })).toThrow(
      /^tool input does not match the add_children schema$/,
    );
    expect(() => call('secret-parent', 'a')).toThrow(
      /^tool call names a parent that was never introduced$/,
    );
    expect(() => call('root', 'root')).toThrow(/^tool call reuses a temporary id$/);
  });
});

describe('op assembler: truncation', () => {
  it('keeps an in-bounds skeleton untruncated across five ops', () => {
    const { assembler, offer } = setup();
    const parents = ['a', 'b', 'c', 'd'];
    const ops = [
      ...offer('root', ...parents),
      ...parents.flatMap((id) => offer(id, id + '1', id + '2', id + '3')),
    ];

    expect(ops).toHaveLength(5);
    expect(assembler.complete).toBe(true);
    expect(assembler.truncated).toBe(false);
  });

  it('counts only validated drops, and starts fresh with the next attempt', () => {
    const { assembler, offer } = setup();
    offer('root', 'a', 'b', 'c', 'd', 'e', 'f', 'g');
    expect(() => offer('root', 'h', 'a')).toThrow(ProviderOutputError);
    expect(assembler.truncated).toBe(false);
    expect(offer('root', 'h')).toStrictEqual([]);
    expect(assembler.truncated).toBe(true);
    expect(setup().assembler.truncated).toBe(false);
  });

  it('Third level dropped: children of a depth-2 parent emit no op and generation continues', () => {
    const { assembler, offer } = setup();
    offer('root', 'a');
    offer('a', 'b');

    expect(assembler.truncated).toBe(false);
    expect(offer('b', 'c')).toStrictEqual([]);
    expect(assembler.truncated).toBe(true);
    expect(assembler.accepted).toBe(3);
    expect(offer('a', 'd')).toStrictEqual([addChildren('s1', [['s3', 'text d']])]);
    expect(assembler.truncated).toBe(true);
  });

  it('drops by the injected depth cap', () => {
    const { offer } = setup({ depth: 1, perParent: 7, total: 60 });
    offer('root', 'a');

    expect(offer('a', 'b')).toStrictEqual([]);
  });

  it('Per-parent overflow truncated: of 9 root children across calls only the first 7 emit', () => {
    const { assembler, offer } = setup();

    expect(offer('root', 'a', 'b', 'c', 'd', 'e')).toStrictEqual([
      addChildren(ROOT_ID, [
        ['s1', 'text a'],
        ['s2', 'text b'],
        ['s3', 'text c'],
        ['s4', 'text d'],
        ['s5', 'text e'],
      ]),
    ]);
    expect(assembler.truncated).toBe(false);
    expect(offer('root', 'f', 'g', 'h', 'i')).toStrictEqual([
      addChildren(ROOT_ID, [
        ['s6', 'text f'],
        ['s7', 'text g'],
      ]),
    ]);
    expect(assembler.truncated).toBe(true);
    expect(offer('root', 'j')).toStrictEqual([]);
  });

  it('Children of a truncated node dropped, transitively, and generation completes normally', () => {
    const { assembler, offer } = setup();
    offer('root', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h');

    expect(assembler.truncated).toBe(true);
    expect(offer('h', 'x')).toStrictEqual([]);
    expect(assembler.accepted).toBe(2);
    expect(offer('x', 'y')).toStrictEqual([]);
    expect(assembler.truncated).toBe(true);
    expect(assembler.accepted).toBe(3);
    for (const parent of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) {
      expect(offer(parent, `${parent}1`)).toHaveLength(1);
    }
    expect(assembler.complete).toBe(true);
  });

  it('Total bound: with an injected total of 5, only the first 5 of 8 offered nodes emit', () => {
    const { assembler, offer } = setup({ depth: 2, perParent: 7, total: 5 });

    const ops = [offer('root', 'a', 'b', 'c'), offer('a', 'd', 'e', 'f'), offer('b', 'g', 'h')];

    expect(ops).toStrictEqual([
      [
        addChildren(ROOT_ID, [
          ['s1', 'text a'],
          ['s2', 'text b'],
          ['s3', 'text c'],
        ]),
      ],
      [
        addChildren('s1', [
          ['s4', 'text d'],
          ['s5', 'text e'],
        ]),
      ],
      [],
    ]);
    expect(assembler.truncated).toBe(true);
    expect(offer('f', 'z')).toStrictEqual([]);
  });

  it('reaching the total limit is not itself truncation', () => {
    const { assembler, offer } = setup({ depth: 2, perParent: 7, total: 5 });
    offer('root', 'a', 'b', 'c');
    offer('a', 'd', 'e');
    expect(assembler.truncated).toBe(false);
    expect(offer('b', 'f')).toStrictEqual([]);
    expect(assembler.truncated).toBe(true);
  });
});

// Exercise each task's actual turn policy and observe the assembler outside the event stream.
async function attempt(task: AiTask, offers: ToolCall[]) {
  const idFactory = counterIds('s');
  const assembler = task.createAssembler(idFactory);
  const turns: number[] = [];
  const events: AiEvent[] = [];
  const stream = runTurnLoop({
    ...task,
    signal: new AbortController().signal,
    idFactory,
    createAssembler: () => assembler,
    runTurn(turn) {
      turns.push(turn);
      const input = offers[turn - 1];
      if (!input) throw Error('unexpected extra turn');
      const items: TurnItem[] = [
        { type: 'activity' },
        { type: 'text', delta: 'discarded' },
        { type: 'usage', inputTokens: 31 },
        { type: 'tool-input', name: 'add_children', input },
      ];
      return {
        next() {
          const item = items.shift();
          return Promise.resolve(
            item ? { done: false, value: item } : { done: true, value: 'tool-use' },
          );
        },
      };
    },
  });
  for await (const event of stream) events.push(event);
  return { turns, events, truncated: assembler.truncated };
}

describe('attempt truncation', () => {
  it('reports an eighth child on the assembler only, without a new event', async () => {
    const result = await attempt(generateTask('topic', ROOT_ID), [
      offerChildren('root', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'),
      offerChildren('a', 'i'),
      offerChildren('b', 'j'),
      offerChildren('c', 'k'),
    ]);
    const turn = ['activity', 'usage', 'op'];
    expect(result.events.map((event) => event.type)).toStrictEqual([
      ...turn,
      ...turn,
      ...turn,
      ...turn,
    ]);
    expect(result.truncated).toBe(true);
  });

  it('stops on a complete skeleton without truncation', async () => {
    const result = await attempt(generateTask('topic', ROOT_ID), [
      offerChildren('root', 'a'),
      offerChildren('a', 'b'),
    ]);
    expect(result.turns).toStrictEqual([1, 2]);
    expect(result.truncated).toBe(false);
  });

  it('finishes the fourth Generate turn without truncation', async () => {
    const result = await attempt(
      generateTask('topic', ROOT_ID),
      ['a', 'b', 'c', 'd'].map((id) => offerChildren('root', id)),
    );
    expect(result.turns).toStrictEqual([1, 2, 3, 4]);
    expect(result.truncated).toBe(false);
  });

  it('finishes the eighth Import turn without truncation', async () => {
    const task = importTask({
      scope: 'map',
      targetId: ROOT_ID,
      text: 'article',
      title: 'title',
      roots: [{ id: ROOT_ID, text: '', children: [] }],
    });
    const result = await attempt(
      task,
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => offerChildren('root', id)),
    );
    expect(result.turns).toStrictEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(result.truncated).toBe(false);
  });
});

describe('op assembler: complete', () => {
  it('is false until at least one first-level node exists', () => {
    const { assembler, offer } = setup();

    expect(assembler.complete).toBe(false);
    offer('root', 'a', 'b');
    expect(assembler.complete).toBe(false);
  });

  it('becomes true only once every first-level node has a child, and false on a new one', () => {
    const { assembler, offer } = setup();
    offer('root', 'a', 'b');

    offer('a', 'a1');
    expect(assembler.complete).toBe(false);
    offer('b', 'b1');
    expect(assembler.complete).toBe(true);
    offer('a1', 'a11');
    expect(assembler.complete).toBe(true);
    offer('root', 'c');
    expect(assembler.complete).toBe(false);
  });

  it('a first-level node whose children were all dropped stays incomplete', () => {
    const { assembler, offer } = setup({ depth: 2, perParent: 7, total: 2 });
    offer('root', 'a', 'b');

    expect(offer('a', 'a1')).toStrictEqual([]);
    expect(assembler.complete).toBe(false);
  });
});
