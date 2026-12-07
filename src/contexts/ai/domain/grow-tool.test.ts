import { describe, expect, it } from 'vitest';
import { growChildrenToolInputSchema, keepChildrenToolInputSchema } from './grow-tool';

const longText = 'long'.repeat(1_000);

describe('Grow children tool input schema', () => {
  it('accepts one or more text-only children, including text longer than 40 characters', () => {
    const input = { children: [{ text: longText }, { text: '第二个子节点' }] };

    expect(growChildrenToolInputSchema.parse(input)).toStrictEqual(input);
  });

  it.each([
    ['null', null],
    ['a non-object', 'children'],
    ['a missing children list', {}],
    ['a wrong-typed children list', { children: 'one' }],
    ['an empty children list', { children: [] }],
    ['a null child', { children: [null] }],
    ['missing text', { children: [{}] }],
    ['wrong-typed text', { children: [{ text: 1 }] }],
    ['empty text', { children: [{ text: '' }] }],
    ['an unknown top-level field', { children: [{ text: 'x' }], extra: true }],
    ['an unknown nested field', { children: [{ text: 'x', note: 'private' }] }],
    ['a Generate parent id', { parentId: 'root', children: [{ text: 'x' }] }],
    ['a model child id', { children: [{ id: 'model-id', text: 'x' }] }],
  ])('rejects %s', (_label, input) => {
    expect(growChildrenToolInputSchema.safeParse(input).success).toBe(false);
  });
});

describe('Grow keep tool input schema', () => {
  it('accepts aliases with omitted, unchanged or long replacement text', () => {
    const input = { keep: [{ id: 'c1' }, { id: 'c2', text: longText }] };

    expect(keepChildrenToolInputSchema.parse(input)).toStrictEqual(input);
  });

  it.each([
    ['null', null],
    ['a non-object', []],
    ['a missing keep list', {}],
    ['a wrong-typed keep list', { keep: 'c1' }],
    ['an empty keep list', { keep: [] }],
    ['a null kept child', { keep: [null] }],
    ['a missing alias', { keep: [{ text: 'x' }] }],
    ['a wrong-typed alias', { keep: [{ id: 1 }] }],
    ['wrong-typed text', { keep: [{ id: 'c1', text: false }] }],
    ['empty supplied text', { keep: [{ id: 'c1', text: '' }] }],
    ['an unknown top-level field', { keep: [{ id: 'c1' }], parentId: 'target' }],
    ['an unknown nested field', { keep: [{ id: 'c1', note: 'private' }] }],
  ])('rejects %s', (_label, input) => {
    expect(keepChildrenToolInputSchema.safeParse(input).success).toBe(false);
  });
});
