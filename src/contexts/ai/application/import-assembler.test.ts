import { describe, expect, it } from 'vitest';
import { counterIds } from '../../../../tests/support/provider-transport';
import { parseTreeOp, type TreeOp } from '../acl/map';
import type { ImportScope } from '../domain/ai-mode';
import { ProviderOutputError } from '../domain/errors';
import { createImportAssembler } from './import-assembler';
import { importTask } from './import-prompt';

const TARGET_ID = 'target';
const SCHEMA_ERROR = 'tool input does not match the set_title schema';
const SCOPE_ERROR = 'set_title is invalid output in node scope';
const REPEAT_ERROR = 'set_title was already called in this attempt';

// Server ids s1, s2, … from a counting factory. In production the factory is nanoid
// (src/app/server/ai-services.ts), which is what keeps them unique against the request forest.
function setup(scope: ImportScope = 'map') {
  const issued: string[] = [];
  const assembler = createImportAssembler({
    scope,
    targetId: TARGET_ID,
    idFactory: () => {
      issued.push(`s${String(issued.length + 1)}`);
      return issued.at(-1) ?? '';
    },
  });
  const call = (name: string, input: unknown): TreeOp[] => {
    const ops = assembler.assemble({ name, input });
    for (const op of ops) expect(parseTreeOp(op)).toStrictEqual(op);
    return ops;
  };
  const add = (parentId: string, ...ids: string[]) =>
    call('add_children', { parentId, children: ids.map((id) => ({ id, text: `text ${id}` })) });
  const title = (input: unknown) => call('set_title', input);
  return { assembler, issued, add, title };
}

const ids = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${prefix}${String(index)}`);

function texts(ops: TreeOp[]): string[] {
  return ops.flatMap((op) => (op.op === 'add_children' ? op.children.map((c) => c.text) : []));
}

describe('Import assembler: set_title', () => {
  it('Map import sets the title', () => {
    const { assembler, add, title } = setup('map');

    expect(title({ text: '读书笔记' })).toStrictEqual([
      { op: 'update_node', id: TARGET_ID, text: '读书笔记' },
    ]);
    expect(add('root', 'a', 'b')).toStrictEqual([
      {
        op: 'add_children',
        parentId: TARGET_ID,
        children: [
          { id: 's1', text: 'text a' },
          { id: 's2', text: 'text b' },
        ],
      },
    ]);
    expect(assembler.accepted).toBe(2);
  });

  it('accepts set_title after add_children in map scope', () => {
    const { assembler, add, title } = setup('map');
    add('root', 'a');

    expect(title({ text: 'T' })).toStrictEqual([{ op: 'update_node', id: TARGET_ID, text: 'T' }]);
    expect(assembler.accepted).toBe(2);
  });

  it('counts a lone set_title as one accepted call', () => {
    const { assembler, title } = setup('map');
    title({ text: 'T' });

    expect(assembler.accepted).toBe(1);
  });

  it('Second title is invalid output, and the assembler stays usable', () => {
    const { assembler, add, title } = setup('map');
    title({ text: 'A' });

    expect(() => title({ text: 'B' })).toThrow(new ProviderOutputError(REPEAT_ERROR));
    expect(assembler.accepted).toBe(1);
    expect(assembler.truncated).toBe(false);
    expect(texts(add('root', 'a'))).toStrictEqual(['text a']);
  });

  it('Title in node scope is invalid output, even as the first call', () => {
    const { assembler, issued, add, title } = setup('node');

    expect(() => title({ text: 'T' })).toThrow(new ProviderOutputError(SCOPE_ERROR));
    expect(assembler.accepted).toBe(0);
    expect(issued).toStrictEqual([]);
    expect(add('root', 'a')).toStrictEqual([
      { op: 'add_children', parentId: TARGET_ID, children: [{ id: 's1', text: 'text a' }] },
    ]);
    expect(() => title({ text: 'T' })).toThrow(new ProviderOutputError(SCOPE_ERROR));
    expect(assembler.accepted).toBe(1);
  });

  it.each<[string, ImportScope, unknown]>([
    ['empty text in map scope', 'map', { text: '' }],
    ['an unknown field in map scope', 'map', { text: 'T', id: 'root' }],
    ['a non-object input in map scope', 'map', 'T'],
    ['empty text in node scope', 'node', { text: '' }],
  ])('rejects %s as a schema error before any scope check', (_label, scope, input) => {
    const { assembler, title } = setup(scope);

    expect(() => title(input)).toThrow(new ProviderOutputError(SCHEMA_ERROR));
    expect(assembler.accepted).toBe(0);
  });

  it('checks the schema before the repeat rule, and a rejected call sets no title', () => {
    const { title } = setup('map');

    expect(() => title({ text: '' })).toThrow(new ProviderOutputError(SCHEMA_ERROR));
    title({ text: 'A' });
    expect(() => title({ text: '' })).toThrow(new ProviderOutputError(SCHEMA_ERROR));
    expect(() => title({ text: 'B' })).toThrow(new ProviderOutputError(REPEAT_ERROR));
  });

  it('Import without a title emits no update_node', () => {
    const { assembler, add } = setup('map');
    const ops = add('root', 'a');

    expect(ops.map((op) => op.op)).toStrictEqual(['add_children']);
    expect(assembler.accepted).toBe(1);
  });
});

describe('Import assembler: add_children', () => {
  it('Unknown import parent is invalid output, including the raw target id', () => {
    const { assembler, add } = setup();
    add('root', 'a');

    expect(() => add('never-introduced', 'x')).toThrow(ProviderOutputError);
    expect(() => add(TARGET_ID, 'x')).toThrow(ProviderOutputError);
    expect(assembler.accepted).toBe(1);
  });

  it('rejects a reused temporary id, within a call and across calls', () => {
    const { assembler, add } = setup();
    add('root', 'a');

    expect(() => add('root', 'a')).toThrow(ProviderOutputError);
    expect(() => add('a', 'b', 'b')).toThrow(ProviderOutputError);
    expect(assembler.accepted).toBe(1);
  });

  it('rejects a tool it does not offer', () => {
    const { assembler } = setup();

    expect(() => assembler.assemble({ name: 'update_node', input: { text: 'T' } })).toThrow(
      ProviderOutputError,
    );
  });

  it('never reports complete, even after every first-level node has children', () => {
    const { assembler, add, title } = setup();
    expect(assembler.complete).toBe(false);
    title({ text: 'T' });
    add('root', 'a', 'b');
    add('a', 'c');
    add('b', 'd');

    expect(assembler.complete).toBe(false);
  });

  it('gives every created node a fresh server id and draws none for dropped nodes', () => {
    const { issued, add, title } = setup();
    const chain = ['root', ...ids('d', 5)];
    const ops = [
      ...title({ text: 'T' }),
      ...chain.slice(0, -1).flatMap((parent, depth) => add(parent, chain[depth + 1] ?? '')),
      ...add('root', ...ids('w', 12)),
    ];
    const created = ops.flatMap((op) => (op.op === 'add_children' ? op.children : []));
    const createdIds = created.map((child) => child.id);

    // d0..d3 (depth 1..4) and w0..w8; d4 is the fifth level, w9..w11 exceed the root's 10.
    expect(created).toHaveLength(13);
    expect(createdIds).toStrictEqual(issued);
    expect(new Set(createdIds).size).toBe(13);
    for (const id of [TARGET_ID, 'root', ...chain, ...ids('w', 12)]) {
      expect(createdIds).not.toContain(id);
    }
  });
});

describe('Import assembler: IMPORT_CAPS', () => {
  it('Fifth import level dropped: the call emits no op and the import continues', () => {
    const { assembler, add } = setup();
    const chain = ['root', ...ids('d', 4)];
    for (let depth = 0; depth < 4; depth += 1) {
      expect(texts(add(chain[depth] ?? '', chain[depth + 1] ?? ''))).toHaveLength(1);
    }

    expect(assembler.truncated).toBe(false);
    expect(add('d3', 'fifth')).toStrictEqual([]);
    expect(assembler.truncated).toBe(true);
    expect(assembler.accepted).toBe(5);
    expect(add('fifth', 'sixth')).toStrictEqual([]);
    expect(add('sixth', 'seventh')).toStrictEqual([]);
    expect(assembler.accepted).toBe(7);
    expect(texts(add('d0', 'later'))).toStrictEqual(['text later']);
    expect(assembler.truncated).toBe(true);
  });

  it('Eleventh import child dropped: one parent keeps its first 10 across calls', () => {
    const { assembler, add, title } = setup();
    const children = ids('c', 12);

    expect(texts(add('root', ...children.slice(0, 6)))).toHaveLength(6);
    expect(assembler.truncated).toBe(false);
    expect(texts(add('root', ...children.slice(6)))).toStrictEqual(
      children.slice(6, 10).map((id) => `text ${id}`),
    );
    expect(assembler.truncated).toBe(true);
    expect(add('root', 'c12')).toStrictEqual([]);
    title({ text: 'T' });
    expect(assembler.truncated).toBe(true);
  });

  it('Import total bound: 210 nodes within depth and per-parent bounds emit the first 200', () => {
    const { assembler, issued, add } = setup();
    const level1 = ids('p', 7);
    add('root', ...level1);
    const level2 = level1.flatMap((parent) => {
      const children = ids(`${parent}-`, 10);
      add(parent, ...children);
      return children;
    });
    // 7 + 70 + 13 × 10 + 3 = 210 offered; the 200th node falls inside the thirteenth call.
    const level3 = level2
      .slice(0, 14)
      .map((parent, index) => add(parent, ...ids(`${parent}-`, index === 13 ? 3 : 10)));

    expect(assembler.truncated).toBe(true);
    expect(issued).toHaveLength(200);
    expect(texts(level3[12] ?? [])).toStrictEqual(
      ['p1-2-0', 'p1-2-1', 'p1-2-2'].map((id) => `text ${id}`),
    );
    expect(level3[13]).toStrictEqual([]);
  });

  it('accepts exactly ten new children in node scope without truncation', () => {
    const { assembler, add } = setup('node');
    expect(texts(add('root', ...ids('n', 10)))).toHaveLength(10);
    expect(assembler.truncated).toBe(false);
  });

  it('Existing children not counted: a node-scope target with 10 children takes 10 more', () => {
    const existing = ids('old', 10).map((id) => ({ id, text: id, children: [] }));
    const task = importTask({
      scope: 'node',
      targetId: TARGET_ID,
      title: 'title',
      text: 'article',
      roots: [{ id: TARGET_ID, text: 'target', children: existing }],
    });
    const assembler = task.createAssembler(counterIds('s'));
    const children = ids('n', 10).map((id) => ({ id, text: id }));
    const ops = assembler.assemble({ name: 'add_children', input: { parentId: 'root', children } });
    expect(texts(ops)).toStrictEqual(ids('n', 10));
    expect(assembler.truncated).toBe(false);
  });
});
