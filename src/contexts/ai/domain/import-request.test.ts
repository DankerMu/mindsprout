import { describe, expect, expectTypeOf, it } from 'vitest';
import type { OutlineNode } from './grow-request';
import { type ImportRequest, importRequestSchema } from './import-request';

function outlineNode(id: string, text = id, children: OutlineNode[] = []): OutlineNode {
  return { id, text, children };
}

const MAP_BODY: ImportRequest = {
  text: '第一章 概述\n正文',
  scope: 'map',
  targetId: 'root',
  title: '新导图',
  roots: [outlineNode('root', '')],
};

// ai-import-api "Node scope on a populated target": three children inside a floating tree.
const NODE_BODY: ImportRequest = {
  text: 'Pasted notes',
  scope: 'node',
  targetId: 'target',
  title: 'Plan',
  roots: [
    outlineNode('root', 'Plan', [outlineNode('a', 'A')]),
    outlineNode('floating', 'Floating', [
      outlineNode('target', 'Target', [outlineNode('x'), outlineNode('y'), outlineNode('z')]),
    ]),
  ],
};

function chain(levels: number, deepestId = `node-${String(levels - 1)}`): OutlineNode {
  const root = outlineNode('node-0', 'x');
  let parent = root;
  for (let level = 1; level < levels; level += 1) {
    const child = outlineNode(level === levels - 1 ? deepestId : `node-${String(level)}`, 'x');
    parent.children.push(child);
    parent = child;
  }
  return root;
}

function issuePaths(input: unknown): unknown[] {
  const result = importRequestSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path);
}

describe('Import request schema (ai-import-api "Import request body is validated before streaming")', () => {
  it('names exactly the five body fields', () => {
    expectTypeOf<keyof ImportRequest>().toEqualTypeOf<
      'text' | 'scope' | 'targetId' | 'title' | 'roots'
    >();
  });

  it('accepts a map-scope body on the only, childless root', () => {
    expect(importRequestSchema.parse(MAP_BODY)).toStrictEqual(MAP_BODY);
  });

  it('ai-import-api "Node scope on a populated target" accepts a target inside a floating tree', () => {
    expect(importRequestSchema.parse(NODE_BODY)).toStrictEqual(NODE_BODY);
  });

  it('accepts node scope on the primary root of an empty map', () => {
    const input = { ...MAP_BODY, scope: 'node' };

    expect(importRequestSchema.safeParse(input).success).toBe(true);
  });

  it('keeps the text as typed, with no trimming or line-ending change', () => {
    const input = { ...MAP_BODY, text: '  a\r\n' };

    expect(importRequestSchema.parse(input).text).toBe('  a\r\n');
  });

  it('accepts an empty title and empty node text', () => {
    const input = { ...NODE_BODY, title: '', roots: [outlineNode('target', '')] };

    expect(importRequestSchema.safeParse(input).success).toBe(true);
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['an array', []],
    ['an empty body', {}],
    ['ai-import-api "Blank import text"', { ...MAP_BODY, text: '   ' }],
    ['an empty text', { ...MAP_BODY, text: '' }],
    ['a text of line breaks and tabs only', { ...MAP_BODY, text: '\r\n\t\n' }],
    ['a non-string text', { ...MAP_BODY, text: 1 }],
    ['ai-import-api "Unknown scope"', { ...MAP_BODY, scope: 'floating' }],
    ['a missing text', { scope: 'map', targetId: 'root', title: 'T', roots: MAP_BODY.roots }],
    ['a missing scope', { text: 'x', targetId: 'root', title: 'T', roots: MAP_BODY.roots }],
    ['a missing targetId', { text: 'x', scope: 'map', title: 'T', roots: MAP_BODY.roots }],
    ['a missing title', { text: 'x', scope: 'map', targetId: 'root', roots: MAP_BODY.roots }],
    ['missing roots', { text: 'x', scope: 'map', targetId: 'root', title: 'T' }],
    ['a non-string targetId', { ...MAP_BODY, targetId: 1 }],
    ['a non-string title', { ...MAP_BODY, title: null }],
    ['an unknown body field', { ...MAP_BODY, mapId: 'm1' }],
    ['a node missing children', { ...MAP_BODY, roots: [{ id: 'root', text: '' }] }],
    ['a node with an empty id', { ...MAP_BODY, targetId: '', roots: [outlineNode('')] }],
    [
      'ai-import-api "Note field in the import outline"',
      { ...NODE_BODY, roots: [{ ...outlineNode('target'), note: 'private' }] },
    ],
    ['a colour on a node', { ...NODE_BODY, roots: [{ ...outlineNode('target'), color: 'red' }] }],
  ])('rejects %s', (_label, input) => {
    expect(importRequestSchema.safeParse(input).success).toBe(false);
  });

  it('rejects empty roots on the outline itself', () => {
    expect(issuePaths({ ...MAP_BODY, roots: [] })).toContainEqual(['roots']);
  });

  it('ai-import-api "Unknown import target" reports the target', () => {
    expect(issuePaths({ ...NODE_BODY, targetId: 'absent' })).toStrictEqual([['targetId']]);
  });

  it('ai-import-api "Duplicate import id" across the forest reports the outline only', () => {
    const input = {
      ...NODE_BODY,
      targetId: 'absent',
      roots: [
        outlineNode('root', 'R', [outlineNode('x')]),
        outlineNode('f', 'F', [outlineNode('x')]),
      ],
    };

    expect(issuePaths(input)).toStrictEqual([['roots']]);
  });

  it('ai-import-api "Map scope on a non-empty map"', () => {
    const input = { ...MAP_BODY, roots: [outlineNode('root', '', [outlineNode('a')])] };

    expect(issuePaths(input)).toStrictEqual([['targetId']]);
  });

  it('ai-import-api "Map scope with a floating root"', () => {
    const input = { ...MAP_BODY, roots: [outlineNode('root', ''), outlineNode('floating')] };

    expect(issuePaths(input)).toStrictEqual([['targetId']]);
  });

  it.each<[string, OutlineNode[], string]>([
    ['a childless child of the first root', [outlineNode('root', '', [outlineNode('a')])], 'a'],
    ['a floating root', [outlineNode('root', ''), outlineNode('floating')], 'floating'],
  ])('ai-import-api "Map scope on a non-root target": %s', (_label, roots, targetId) => {
    expect(issuePaths({ ...MAP_BODY, roots, targetId })).toStrictEqual([['targetId']]);
  });

  it('accepts a valid node-scope body 20000 levels deep without truncation', () => {
    const input = { ...NODE_BODY, targetId: 'node-19999', roots: [chain(20_000)] };

    const result = importRequestSchema.safeParse(input);

    expect(result.success).toBe(true);
    let deepest = result.data?.roots[0];
    for (let level = 1; level < 20_000; level += 1) deepest = deepest?.children[0];
    expect(deepest).toMatchObject({ id: 'node-19999', text: 'x', children: [] });
  });

  it('ai-import-api "Deep invalid import nesting" rejects a deepest duplicate without throwing', () => {
    const input = { ...NODE_BODY, targetId: 'node-19998', roots: [chain(20_000, 'node-0')] };

    expect(issuePaths(input)).toStrictEqual([['roots']]);
  });
});
