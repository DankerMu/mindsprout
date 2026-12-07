import { describe, expect, it } from 'vitest';
import type { GrowAction } from './ai-mode';
import { type GrowRequest, growRequestSchema, type OutlineNode } from './grow-request';

function outlineNode(id: string, text = id, children: OutlineNode[] = []): OutlineNode {
  return { id, text, children };
}

function validRequest(action: GrowAction = 'expand'): GrowRequest {
  return {
    action,
    targetId: 'target',
    title: 'Learning plan',
    roots: [outlineNode('target', 'Target', [outlineNode('x', 'X'), outlineNode('y', 'Y')])],
  };
}

function makeChain(nodeCount: number, deepestId?: string): OutlineNode {
  const root = outlineNode('node-0', 'x');
  let parent = root;
  for (let level = 1; level < nodeCount; level += 1) {
    const child = outlineNode(
      level === nodeCount - 1 && deepestId ? deepestId : `node-${String(level)}`,
      'x',
    );
    parent.children.push(child);
    parent = child;
  }
  return root;
}

describe('Grow request schema', () => {
  it('accepts exactly action, targetId, title and roots with outline nodes', () => {
    const input = validRequest();

    expect(growRequestSchema.parse(input)).toStrictEqual(input);
  });

  it.each<GrowAction>(['expand', 'reframe', 'condense', 'examples'])(
    'accepts the %s GrowAction',
    (action) => {
      expect(growRequestSchema.safeParse(validRequest(action)).success).toBe(true);
    },
  );

  it('accepts empty title and node text because both contracts require strings only', () => {
    const input = {
      ...validRequest('reframe'),
      title: '',
      roots: [outlineNode('target', '')],
    };

    expect(growRequestSchema.safeParse(input).success).toBe(true);
  });

  it.each<[string, string]>([
    ['LF', 'line\nbreak'],
    ['CR', 'line\rbreak'],
    ['CRLF', 'line\r\nbreak'],
    ['literal backslash-n', 'line\\nbreak'],
    ['a target marker', '<<TARGET>>'],
    ['a child alias', '[cN]'],
    ['a backslash', 'folder\\name'],
  ])('accepts title and node text containing %s', (_label, text) => {
    const input = {
      ...validRequest(),
      title: text,
      roots: [outlineNode('target', text)],
    };

    expect(growRequestSchema.parse(input)).toStrictEqual(input);
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['an array', []],
    ['a string', 'expand'],
    ['an empty body', {}],
    ['an empty roots array', { ...validRequest(), roots: [] }],
    ['missing action', { targetId: 'target', title: 'Map', roots: [outlineNode('target')] }],
    ['missing targetId', { action: 'expand', title: 'Map', roots: [outlineNode('target')] }],
    ['missing title', { action: 'expand', targetId: 'target', roots: [outlineNode('target')] }],
    ['missing roots', { action: 'expand', targetId: 'target', title: 'Map' }],
    ['non-string title', { ...validRequest(), title: 1 }],
    ['non-string targetId', { ...validRequest(), targetId: 1 }],
    ['non-array roots', { ...validRequest(), roots: outlineNode('target') }],
    ['a null node', { ...validRequest(), roots: [null] }],
    ['a node missing id', { ...validRequest(), roots: [{ text: 'Target', children: [] }] }],
    ['a node missing text', { ...validRequest(), roots: [{ id: 'target', children: [] }] }],
    ['a node missing children', { ...validRequest(), roots: [{ id: 'target', text: 'Target' }] }],
    [
      'a non-string node id',
      {
        ...validRequest(),
        roots: [{ id: 'target', text: 'Target', children: [{ id: 1, text: 'X', children: [] }] }],
      },
    ],
    [
      'a non-string node text',
      { ...validRequest(), roots: [{ id: 'target', text: 1, children: [] }] },
    ],
    [
      'a non-array node children',
      { ...validRequest(), roots: [{ id: 'target', text: 'Target', children: {} }] },
    ],
    ['an empty root id', { ...validRequest(), roots: [outlineNode('')], targetId: '' }],
    [
      'an empty nested id',
      {
        ...validRequest(),
        roots: [outlineNode('target', 'Target', [outlineNode('x'), outlineNode('')])],
      },
    ],
  ])('rejects %s', (_label, input) => {
    expect(growRequestSchema.safeParse(input).success).toBe(false);
  });

  it.each(['', 'delete', 'EXPAND', 'generate', 1, null, undefined])(
    'rejects invalid action %s',
    (action) => {
      expect(growRequestSchema.safeParse({ ...validRequest(), action }).success).toBe(false);
    },
  );

  it('rejects unknown request fields', () => {
    expect(growRequestSchema.safeParse({ ...validRequest(), note: 'private' }).success).toBe(false);
  });

  it.each(['note', 'color', 'collapsed', 'position'])('rejects unknown node field %s', (field) => {
    const target = {
      ...outlineNode('target'),
      [field]: field === 'position' ? { x: 1, y: 2 } : true,
    };

    expect(growRequestSchema.safeParse({ ...validRequest(), roots: [target] }).success).toBe(false);
  });

  it('ai-grow-api "Unknown target"', () => {
    expect(growRequestSchema.safeParse({ ...validRequest(), targetId: 'absent' }).success).toBe(
      false,
    );
  });

  it('ai-grow-api "Duplicate id" across the whole forest', () => {
    const input = {
      ...validRequest(),
      roots: [
        outlineNode('target', 'Target', [outlineNode('x'), outlineNode('y')]),
        outlineNode('floating', 'Floating', [outlineNode('x', 'Duplicate')]),
      ],
    };

    expect(growRequestSchema.safeParse(input).success).toBe(false);
  });

  it('ai-grow-api "Note field sent"', () => {
    const input = {
      ...validRequest(),
      roots: [{ ...outlineNode('target'), note: 'must not reach the model' }],
    };

    expect(growRequestSchema.safeParse(input).success).toBe(false);
  });

  it('ai-grow-api "Condense on one child"', () => {
    const input = {
      ...validRequest('condense'),
      roots: [outlineNode('target', 'Target', [outlineNode('only')])],
    };

    expect(growRequestSchema.safeParse(input).success).toBe(false);
  });

  it('rejects condense on a leaf but allows reframe on the same leaf', () => {
    const roots = [outlineNode('target')];

    expect(growRequestSchema.safeParse({ ...validRequest('condense'), roots }).success).toBe(false);
    expect(growRequestSchema.safeParse({ ...validRequest('reframe'), roots }).success).toBe(true);
  });

  it('ai-grow-api "Deep valid nesting" parses 20000 levels without throwing or truncation', () => {
    const root = makeChain(20_000);
    const input = { action: 'expand', targetId: 'node-19999', title: 'Deep', roots: [root] };

    const result = growRequestSchema.safeParse(input);

    expect(result.success).toBe(true);
    if (result.success) {
      let deepest = result.data.roots[0];
      for (let level = 1; level < 20_000; level += 1) deepest = deepest?.children[0];
      expect(deepest).toMatchObject({ id: 'node-19999', text: 'x', children: [] });
    }
  });

  it('ai-grow-api "Deep invalid nesting" rejects a duplicate id at the deepest level without throwing', () => {
    const input = {
      action: 'expand',
      targetId: 'node-19998',
      title: 'Deep',
      roots: [makeChain(20_000, 'node-0')],
    };

    const result = growRequestSchema.safeParse(input);

    expect(result.success).toBe(false);
  });
});
