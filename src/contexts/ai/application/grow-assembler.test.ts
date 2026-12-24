import { describe, expect, it } from 'vitest';
import { opsOf } from '../../../../tests/support/provider-transport';
import { parseTreeOp, type TreeOp } from '../acl/map';
import type { GrowAction } from '../domain/ai-mode';
import { ProviderOutputError } from '../domain/errors';
import { createGrowAssembler, type GrowCurrentChild } from './grow-assembler';
import { GROW_TOOL_DEFINITIONS } from './grow-prompt';
import { runTurnLoop, type TurnEnd, type TurnItem } from './turn-loop';

const TARGET_ID = 'target-server-id';
const CURRENT_CHILDREN: readonly GrowCurrentChild[] = [
  { id: 'n1', text: 'old one' },
  { id: 'n2', text: 'old two' },
  { id: 'n3', text: 'old three' },
  { id: 'n4', text: 'old four' },
];

function setup(
  action: GrowAction,
  currentChildren: readonly GrowCurrentChild[] = CURRENT_CHILDREN,
) {
  let issued = 0;
  const toolName = GROW_TOOL_DEFINITIONS[action].name;
  const raw = createGrowAssembler({
    action,
    toolName,
    targetId: TARGET_ID,
    currentChildren,
    idFactory: () => `s${String((issued += 1))}`,
  });
  // `assemble` names the action's own tool; `raw` takes a whole call.
  const assembler = {
    raw,
    assemble: (input: unknown) => raw.assemble({ name: toolName, input }),
    get accepted() {
      return raw.accepted;
    },
    get complete() {
      return raw.complete;
    },
  };
  return { assembler, issued: () => issued };
}

function childCall(...texts: string[]) {
  return { children: texts.map((text) => ({ text })) };
}

function newChildren(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `s${String(index + 1)}`,
    text: `child ${String(index + 1)}`,
  }));
}

function offeredChildren(count: number) {
  return childCall(...Array.from({ length: count }, (_, index) => `child ${String(index + 1)}`));
}

function expectTreeOps(ops: TreeOp[]): void {
  for (const op of ops) expect(parseTreeOp(op)).toStrictEqual(op);
}

async function drain(ops: AsyncIterable<TreeOp>): Promise<{ ops: TreeOp[]; error: unknown }> {
  const emitted: TreeOp[] = [];
  try {
    for await (const op of ops) emitted.push(op);
    return { ops: emitted, error: undefined };
  } catch (error) {
    return { ops: emitted, error };
  }
}

function realLoop(
  action: GrowAction,
  inputs: unknown[],
  currentChildren: readonly GrowCurrentChild[] = CURRENT_CHILDREN,
) {
  const turns: number[] = [];
  const toolName = GROW_TOOL_DEFINITIONS[action].name;
  const events = runTurnLoop({
    signal: new AbortController().signal,
    idFactory: (() => {
      let issued = 0;
      return () => `s${String((issued += 1))}`;
    })(),
    createAssembler: (idFactory) =>
      createGrowAssembler({ action, toolName, targetId: TARGET_ID, currentChildren, idFactory }),
    maxTurns: 1,
    tools: [GROW_TOOL_DEFINITIONS[action]],
    text: 'none',
    runTurn: (turn): AsyncIterator<TurnItem, TurnEnd> => {
      turns.push(turn);
      let index = 0;
      return {
        next: () => {
          if (index < inputs.length) {
            const input = inputs[index];
            index += 1;
            return Promise.resolve({
              done: false as const,
              value: { type: 'tool-input' as const, name: toolName, input },
            });
          }
          return Promise.resolve({ done: true as const, value: 'tool-use' as const });
        },
      };
    },
  });
  return { stream: opsOf(events), turns };
}

describe('Grow child assemblers (ai-provider)', () => {
  it('Expand truncates at seven', () => {
    const { assembler, issued } = setup('expand');

    const ops = assembler.assemble(offeredChildren(9));

    expect(ops).toStrictEqual([
      { op: 'add_children', parentId: TARGET_ID, children: newChildren(7) },
    ]);
    expectTreeOps(ops);
    expect(assembler.accepted).toBe(1);
    expect(assembler.complete).toBe(true);
    expect(issued()).toBe(7);
    expect(assembler.raw.truncated).toBe(true);
    expect(assembler.assemble(offeredChildren(1))).toStrictEqual([]);
    expect(assembler.raw.truncated).toBe(true);
  });

  it('Examples truncate at four', () => {
    const { assembler, issued } = setup('examples');

    const ops = assembler.assemble(offeredChildren(6));

    expect(ops).toStrictEqual([
      { op: 'add_children', parentId: TARGET_ID, children: newChildren(4) },
    ]);
    expectTreeOps(ops);
    expect(assembler.accepted).toBe(1);
    expect(issued()).toBe(4);
    expect(assembler.raw.truncated).toBe(true);
  });

  it('reframe replaces the target children with the first seven fresh-id children', () => {
    const { assembler, issued } = setup('reframe');

    const ops = assembler.assemble(offeredChildren(9));

    expect(ops).toStrictEqual([
      { op: 'replace_children', parentId: TARGET_ID, children: newChildren(7) },
    ]);
    expectTreeOps(ops);
    expect(assembler.accepted).toBe(1);
    expect(issued()).toBe(7);
    expect(assembler.raw.truncated).toBe(true);
  });

  it.each([
    ['expand', 7],
    ['reframe', 7],
    ['examples', 4],
  ] as const)('%s accepts exactly %i children without truncation', (action, limit) => {
    const { assembler } = setup(action);
    expect(assembler.raw.truncated).toBe(false);
    expect(assembler.assemble(offeredChildren(limit))).toStrictEqual([
      {
        op: action === 'reframe' ? 'replace_children' : 'add_children',
        parentId: TARGET_ID,
        children: newChildren(limit),
      },
    ]);
    expect(assembler.raw.truncated).toBe(false);
  });

  it('ignores an overflowing second call without marking an in-bounds first call', () => {
    const { assembler } = setup('expand');
    expect(assembler.assemble(offeredChildren(3))).toStrictEqual([
      { op: 'add_children', parentId: TARGET_ID, children: newChildren(3) },
    ]);
    expect(assembler.assemble(offeredChildren(9))).toStrictEqual([]);
    expect(assembler.raw.truncated).toBe(false);
  });

  it('Short answer accepted', () => {
    const { assembler } = setup('expand');

    const ops = assembler.assemble(childCall('only child'));

    expect(ops).toStrictEqual([
      {
        op: 'add_children',
        parentId: TARGET_ID,
        children: [{ id: 's1', text: 'only child' }],
      },
    ]);
    expect(assembler.accepted).toBe(1);
  });

  it('accepts a short reframe answer as the first child of a leaf', () => {
    const { assembler } = setup('reframe', []);

    const ops = assembler.assemble(childCall('a different angle'));

    expect(ops).toStrictEqual([
      {
        op: 'replace_children',
        parentId: TARGET_ID,
        children: [{ id: 's1', text: 'a different angle' }],
      },
    ]);
    expectTreeOps(ops);
    expect(assembler.accepted).toBe(1);
  });

  it('preserves text longer than 40 characters', () => {
    const text = 'long'.repeat(1_000);
    const { assembler } = setup('expand');

    expect(assembler.assemble(childCall(text))).toStrictEqual([
      {
        op: 'add_children',
        parentId: TARGET_ID,
        children: [{ id: 's1', text }],
      },
    ]);
  });

  it('Second call ignored', () => {
    const { assembler, issued } = setup('expand');
    const first = assembler.assemble(childCall('first call'));

    const later = assembler.assemble({ children: [{ text: 'bad', unknown: true }] });

    expect(first).toStrictEqual([
      {
        op: 'add_children',
        parentId: TARGET_ID,
        children: [{ id: 's1', text: 'first call' }],
      },
    ]);
    expect(later).toStrictEqual([]);
    expect(assembler.accepted).toBe(1);
    expect(issued()).toBe(1);
  });
});

describe('Grow assembler tool name', () => {
  it.each([
    ['expand', 'keep_children', childCall('own tool'), 'add_children'],
    ['condense', 'add_children', { keep: [{ id: 'c1' }] }, 'keep_children'],
  ] as const)('%s rejects a call to %s before judging it', (action, other, input, own) => {
    const { assembler } = setup(action);

    expect(() => assembler.raw.assemble({ name: other, input })).toThrow(ProviderOutputError);
    expect(assembler.complete).toBe(false);
    expect(assembler.raw.assemble({ name: own, input })).not.toStrictEqual([]);
  });
});

describe('Grow assembler malformed first calls', () => {
  const malformedChildCalls: [string, unknown][] = [
    ['null', null],
    ['a non-object', 'children'],
    ['a missing children list', {}],
    ['a wrong-typed children list', { children: 1 }],
    ['an empty children list', { children: [] }],
    ['empty text', { children: [{ text: '' }] }],
    ['an unknown top-level field', { children: [{ text: 'x' }], extra: true }],
    ['an unknown nested field', { children: [{ text: 'x', extra: true }] }],
    ['a Grow parentId', { parentId: 'target', children: [{ text: 'x' }] }],
    ['a model child id', { children: [{ id: 'model-id', text: 'x' }] }],
  ];

  it.each(['expand', 'examples', 'reframe'] as const)('%s rejects malformed input', (action) => {
    for (const [label, input] of malformedChildCalls) {
      const { assembler, issued } = setup(action);
      expect(() => assembler.assemble(input), label).toThrow(ProviderOutputError);
      expect(assembler.accepted, label).toBe(0);
      expect(issued(), label).toBe(0);
    }
  });

  it.each([
    ['expand', 7],
    ['examples', 4],
    ['reframe', 7],
  ] as const)('%s validates a malformed child beyond its truncation bound', (action, cap) => {
    const children: { text: string; extra?: boolean }[] = offeredChildren(cap).children;
    children.push({ text: 'malformed dropped tail', extra: true });
    const { assembler, issued } = setup(action);

    expect(() => assembler.assemble({ children })).toThrow(ProviderOutputError);
    expect(assembler.accepted).toBe(0);
    expect(assembler.raw.truncated).toBe(false);
    expect(issued()).toBe(0);
  });

  const malformedKeepCalls: [string, unknown][] = [
    ['null', null],
    ['a non-object', []],
    ['a missing keep list', {}],
    ['a wrong-typed keep list', { keep: false }],
    ['an empty keep list', { keep: [] }],
    ['empty supplied text', { keep: [{ id: 'c1', text: '' }] }],
    ['an unknown top-level field', { keep: [{ id: 'c1' }], extra: true }],
    ['an unknown nested field', { keep: [{ id: 'c1', extra: true }] }],
    ['a Grow parentId', { parentId: 'target', keep: [{ id: 'c1' }] }],
    ['an unknown alias', { keep: [{ id: 'c9' }] }],
    ['a bracketed alias', { keep: [{ id: '[c1]' }] }],
    ['a duplicate alias', { keep: [{ id: 'c1' }, { id: 'c1', text: 'new' }] }],
  ];

  it.each(malformedKeepCalls)('condense rejects %s', (_label, input) => {
    const { assembler, issued } = setup('condense');

    expect(() => assembler.assemble(input)).toThrow(ProviderOutputError);
    expect(assembler.accepted).toBe(0);
    expect(issued()).toBe(0);
  });
});

describe('condense assembler (ai-provider)', () => {
  it('deleting eight of nine children is not truncation', () => {
    const current = newChildren(9);
    const { assembler } = setup('condense', current);
    expect(assembler.assemble({ keep: [{ id: 'c1' }] })).toStrictEqual(
      current.slice(1).map(({ id }) => ({ op: 'delete_node', id })),
    );
    expect(assembler.raw.truncated).toBe(false);
  });

  it('Condense ops follow current-child order regardless of model keep order', () => {
    const { assembler } = setup('condense');

    const ops = assembler.assemble({
      keep: [
        { id: 'c3', text: 'new three' },
        { id: 'c1', text: 'new one' },
      ],
    });

    expect(ops).toStrictEqual([
      { op: 'update_node', id: 'n1', text: 'new one' },
      { op: 'update_node', id: 'n3', text: 'new three' },
      { op: 'delete_node', id: 'n2' },
      { op: 'delete_node', id: 'n4' },
    ]);
    expectTreeOps(ops);
    expect(assembler.accepted).toBe(1);
  });

  it('does not update explicit identical text', () => {
    const { assembler } = setup('condense');

    const ops = assembler.assemble({
      keep: [
        { id: 'c2', text: 'old two' },
        { id: 'c1', text: 'new one' },
        { id: 'c3' },
        { id: 'c4', text: 'old four' },
      ],
    });

    expect(ops).toStrictEqual([{ op: 'update_node', id: 'n1', text: 'new one' }]);
    expect(assembler.accepted).toBe(1);
  });

  it.each([
    ['<', 'A < B', 'A \\x3C B'],
    ['>', 'A > B', 'A \\x3E B'],
    ['[', 'A [ B', 'A \\x5B B'],
    [']', 'A ] B', 'A \\x5D B'],
    ['backslash', 'A \\ B', 'A \\\\ B'],
    ['CR', 'A\rB', 'A\\rB'],
    ['LF', 'A\nB', 'A\\nB'],
  ] as const)(
    'treats an exact outline-encoded %s echo as unchanged',
    (_character, raw, encoded) => {
      const { assembler } = setup('condense', [{ id: 'n1', text: raw }]);

      const ops = assembler.assemble({ keep: [{ id: 'c1', text: encoded }] });

      expect(ops).toStrictEqual([]);
      expect(assembler.accepted).toBe(1);
      expect(assembler.complete).toBe(true);
    },
  );

  it('updates genuinely shortened text that differs from both raw and encoded forms', () => {
    const { assembler } = setup('condense', [{ id: 'n1', text: 'A > B' }]);

    const ops = assembler.assemble({ keep: [{ id: 'c1', text: 'A' }] });

    expect(ops).toStrictEqual([{ op: 'update_node', id: 'n1', text: 'A' }]);
    expect(assembler.accepted).toBe(1);
    expect(assembler.complete).toBe(true);
  });

  it('Condense keeps everything', () => {
    const { assembler } = setup('condense');

    const ops = assembler.assemble({
      keep: [{ id: 'c1' }, { id: 'c2', text: 'old two' }, { id: 'c3' }, { id: 'c4' }],
    });

    expect(ops).toStrictEqual([]);
    expect(assembler.accepted).toBe(1);
    expect(assembler.complete).toBe(true);
  });

  it('completes the real turn loop normally with an accepted zero-op keep-all call', async () => {
    const { stream, turns } = realLoop('condense', [
      { keep: [{ id: 'c1' }, { id: 'c2', text: 'old two' }, { id: 'c3' }, { id: 'c4' }] },
    ]);

    await expect(drain(stream)).resolves.toStrictEqual({ ops: [], error: undefined });
    expect(turns).toStrictEqual([1]);
  });

  it('completes the real turn loop normally when alias-only entries keep every child', async () => {
    const { stream, turns } = realLoop('condense', [
      { keep: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }] },
    ]);

    await expect(drain(stream)).resolves.toStrictEqual({ ops: [], error: undefined });
    expect(turns).toStrictEqual([1]);
  });
});

describe('Grow first-call judgement through the real turn loop', () => {
  it('Invalid first call cannot be rescued by a later valid call', async () => {
    const { stream, turns } = realLoop('condense', [
      { keep: [{ id: 'c9' }] },
      { keep: [{ id: 'c1' }] },
    ]);

    const result = await drain(stream);

    expect(result.ops).toStrictEqual([]);
    expect(result.error).toBeInstanceOf(ProviderOutputError);
    expect(turns).toStrictEqual([1]);
  });

  it('emits only first-call ops when a later call is malformed', async () => {
    const { stream, turns } = realLoop('expand', [
      childCall('first call'),
      { children: [{ text: 'ignored', unknown: true }] },
    ]);

    await expect(drain(stream)).resolves.toStrictEqual({
      ops: [
        {
          op: 'add_children',
          parentId: TARGET_ID,
          children: [{ id: 's1', text: 'first call' }],
        },
      ],
      error: undefined,
    });
    expect(turns).toStrictEqual([1]);
  });
});
