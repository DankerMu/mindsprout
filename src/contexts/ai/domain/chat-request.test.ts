import { describe, expect, it } from 'vitest';
import { type ChatRequest, chatRequestSchema } from './chat-request';

type Body = Record<string, unknown>;

function chatNode(id: string, children: unknown[] = [], extra: Body = {}): Body {
  return { id, text: id.toUpperCase(), ...extra, children };
}

// Every case below changes this body once: root ─ a, b; selected a. withRoots selects nothing.
function validBody(): Body {
  return {
    mapId: 'map-1',
    message: 'Add an example under A',
    title: 'Learning plan',
    roots: [chatNode('root', [chatNode('a'), chatNode('b')])],
    selectedIds: ['a'],
  };
}

function withRoots(...roots: unknown[]): Body {
  return { ...validBody(), roots, selectedIds: [] };
}

function withNestedNode(nested: unknown): Body {
  return withRoots(chatNode('root', [chatNode('a'), nested]));
}

// node-0 ─ node-1 ─ … ─ deepest, nodeCount levels in all.
function makeChain(nodeCount: number, deepest: Body): Body {
  let chain = deepest;
  for (let level = nodeCount - 2; level >= 0; level -= 1) {
    chain = { id: `node-${String(level)}`, text: 'x', children: [chain] };
  }
  return chain;
}

function issuePaths(input: unknown): PropertyKey[][] {
  const result = chatRequestSchema.safeParse(input);
  expect(result.success).toBe(false);
  return result.success ? [] : result.error.issues.map((issue) => issue.path);
}

describe('Chat request schema', () => {
  it.each<[string, Body]>([
    ['the base body', validBody()],
    ['nothing selected (ai-chat-api "Nothing selected")', { ...validBody(), selectedIds: [] }],
    [
      'a nested note and colour',
      withNestedNode(chatNode('b', [], { note: 'Why', color: 'green' })),
    ],
    ...['red', 'orange', 'yellow', 'green', 'blue', 'purple'].map<[string, Body]>((color) => [
      `the colour token ${color}`,
      withRoots(chatNode('a', [], { color })),
    ]),
    [
      'an empty title and node text',
      { ...validBody(), title: '', roots: [{ id: 'a', text: '', children: [] }] },
    ],
    [
      'a selected id nested in the second root',
      {
        ...withRoots(chatNode('root', [chatNode('a')]), chatNode('floating', [chatNode('deep')])),
        selectedIds: ['deep', 'root'],
      },
    ],
    ['duplicate selected ids, kept in order', { ...validBody(), selectedIds: ['b', 'a', 'b'] }],
    ['whitespace around a non-blank message', { ...validBody(), message: '  add one more \n' }],
  ])('accepts %s and returns it unchanged', (_label, input) => {
    expect(chatRequestSchema.parse(input)).toStrictEqual(input);
  });

  it.each(['   ', '', '\n\t'])('ai-chat-api "Blank message" rejects message %j', (message) => {
    expect(issuePaths({ ...validBody(), message })).toStrictEqual([['message']]);
  });

  it('ai-chat-api "Selected id not in the forest"', () => {
    expect(issuePaths({ ...validBody(), selectedIds: ['a', 'absent'] })).toStrictEqual([
      ['selectedIds', 1],
    ]);
  });

  it.each<[string, Body]>([
    [
      'across roots',
      withRoots(chatNode('root', [chatNode('a')]), chatNode('other', [chatNode('a')])),
    ],
    ['within a tree', withNestedNode(chatNode('root'))],
  ])('ai-chat-api "Duplicate node id in chat" %s', (_label, input) => {
    expect(issuePaths(input)).toStrictEqual([['roots']]);
  });

  it('ai-chat-api "Request colour not a token" rejects pink', () => {
    expect(issuePaths(withNestedNode(chatNode('b', [], { color: 'pink' })))).toStrictEqual([
      ['roots'],
    ]);
  });

  it.each<[string, Body]>([
    ['collapsed on a root', withRoots(chatNode('a', [], { collapsed: true }))],
    ['collapsed on a nested node', withNestedNode(chatNode('b', [], { collapsed: false }))],
    ['position on a root', withRoots(chatNode('a', [], { position: { x: 1, y: 2 } }))],
    ['position on a nested node', withNestedNode(chatNode('b', [], { position: { x: 1, y: 2 } }))],
  ])('ai-chat-api "Collapse state sent" rejects %s', (_label, input) => {
    expect(issuePaths(input)).toStrictEqual([['roots']]);
  });

  it.each(['mapId', 'message', 'title', 'roots', 'selectedIds'])('rejects a missing %s', (key) => {
    const input = Object.fromEntries(
      Object.entries(validBody()).filter(([field]) => field !== key),
    );

    expect(Object.keys(input)).toHaveLength(4);
    expect(chatRequestSchema.safeParse(input).success).toBe(false);
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['an array', []],
    ['a string', 'Add an example'],
    ['an unknown top-level field', { ...validBody(), hideNotes: true }],
    ['an empty mapId', { ...validBody(), mapId: '' }],
    ['a non-string mapId', { ...validBody(), mapId: 1 }],
    ['a non-string message', { ...validBody(), message: 1 }],
    ['a non-string title', { ...validBody(), title: null }],
    ['an empty roots array', withRoots()],
    ['non-array roots', { ...validBody(), roots: chatNode('root') }],
    ['a null root', withRoots(null)],
    ['a null nested node', withNestedNode(null)],
    ['an empty root id', withRoots(chatNode(''))],
    ['an empty nested id', withNestedNode(chatNode(''))],
    ['a node without text', withRoots({ id: 'a', children: [] })],
    ['a node without children', withRoots({ id: 'a', text: 'A' })],
    ['non-array children', withRoots({ id: 'a', text: 'A', children: {} })],
    ['a null note', withNestedNode(chatNode('b', [], { note: null }))],
    ['a non-string note', withNestedNode(chatNode('b', [], { note: 1 }))],
    ['an explicitly undefined note', withNestedNode(chatNode('b', [], { note: undefined }))],
    ['a null colour', withNestedNode(chatNode('b', [], { color: null }))],
    ['a non-string colour', withNestedNode(chatNode('b', [], { color: 1 }))],
    ['an explicitly undefined colour', withNestedNode(chatNode('b', [], { color: undefined }))],
    ['non-array selectedIds', { ...validBody(), selectedIds: 'a' }],
    ['a non-string selected id', { ...validBody(), selectedIds: ['a', 1] }],
  ])('rejects %s', (_label, input) => {
    expect(chatRequestSchema.safeParse(input).success).toBe(false);
  });

  it('ai-chat-api "no depth limit" accepts 20000 levels and keeps the deepest node intact', () => {
    const deepest = { id: 'deepest', text: 'Leaf', note: 'Deep', color: 'purple', children: [] };
    const input = { ...validBody(), roots: [makeChain(20_000, deepest)], selectedIds: ['deepest'] };

    const result = chatRequestSchema.safeParse(input);

    expect(result.success).toBe(true);
    let node: ChatRequest['roots'][number] | undefined = result.data?.roots[0];
    for (let level = 1; level < 20_000; level += 1) node = node?.children[0];
    expect(node).toStrictEqual({
      id: 'deepest',
      text: 'Leaf',
      note: 'Deep',
      color: 'purple',
      children: [],
    });
  });

  it.each<[string, Body]>([
    ['a duplicate id', { id: 'node-0', text: 'x', children: [] }],
    ['a collapsed field', { id: 'deepest', text: 'x', collapsed: true, children: [] }],
  ])('rejects %s at the deepest of 20000 levels without throwing', (_label, deepest) => {
    const input = { ...validBody(), roots: [makeChain(20_000, deepest)], selectedIds: [] };

    expect(issuePaths(input)).toStrictEqual([['roots']]);
  });
});
