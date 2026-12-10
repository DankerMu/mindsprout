import { describe, expect, it } from 'vitest';
import {
  apply,
  deepFreeze,
  idsOf,
  mapOf,
  node,
  nodeIn,
} from '../../../../tests/support/map-domain';
import type { TreeOp } from '../acl/map';
import { ProviderOutputError } from '../domain/errors';
import { createChatAssembler } from './chat-assembler';

type Call = [name: string, input: unknown];

// r [n1] ─ a [n2, hidden note] ─ (a1 [n3], a2 [n4]); b [n5]       f [n6, floating] ─ fc [n7]
// Every emitted op is applied by the map reducer to the same evolving forest.
function setup() {
  let map = mapOf(
    node('r', [node('a', [node('a1'), node('a2')], { note: 'secret' }), node('b')]),
    node('f', [node('fc')], { position: { x: 10, y: 20 } }),
  );
  deepFreeze(map);
  const aliases = ['r', 'a', 'a1', 'a2', 'b', 'f', 'fc'];
  let issued = 0;
  const assembler = createChatAssembler({
    roots: map.roots,
    aliasToId: new Map(aliases.map((id, index) => [`n${String(index + 1)}`, id])),
    hiddenNoteIds: new Set(['a']),
    idFactory: () => `s${String((issued += 1))}`,
  });
  const call = (...[name, input]: Call): TreeOp[] => {
    const ops = assembler.assemble({ name, input });
    for (const op of ops) {
      expect(JSON.stringify(op)).not.toMatch(/"collapsed"|"position"|"newParentId":null/);
      map = apply(map, op).map;
    }
    return ops;
  };
  return { assembler, call, map: () => map };
}

const childIds = (map: ReturnType<typeof mapOf>, id: string) => idsOf(nodeIn(map, id).children);

describe('Chat assembler: emitted ops', () => {
  it('Chat ops through aliases: update_node then a move_node to a sibling at index 0', () => {
    const { assembler, call, map } = setup();

    expect(call('update_node', { node: 'n2', text: '新标题' })).toStrictEqual([
      { op: 'update_node', id: 'a', text: '新标题' },
    ]);
    expect(call('move_node', { node: 'n5', parent: 'n2', index: 0 })).toStrictEqual([
      { op: 'move_node', id: 'b', newParentId: 'a', index: 0 },
    ]);
    expect(childIds(map(), 'a')).toStrictEqual(['b', 'a1', 'a2']);
    call('add_children', { parent: 'n2', children: [{ text: 'X' }], index: 3 });
    expect(childIds(map(), 'a')).toStrictEqual(['b', 'a1', 'a2', 's1']);
    expect(assembler.accepted).toBe(3);
    expect(assembler.complete).toBe(false);
  });

  it('Chat temporary ids: a node created earlier in the attempt is a parent and a target', () => {
    const { call, map } = setup();
    const ops = [
      ...call('add_children', {
        parent: 'n1',
        children: [{ id: 't1', text: 'T1', note: 'n', color: 'red' }, { text: 'T2' }],
        index: 1,
      }),
      ...call('add_children', { parent: 't1', children: [{ id: 't3', text: 'T3' }] }),
      ...call('update_node', { node: 't3', color: 'blue' }),
      ...call('move_node', { node: 't3', parent: 'n5' }),
    ];

    expect(ops).toStrictEqual([
      {
        op: 'add_children',
        parentId: 'r',
        children: [
          { id: 's1', text: 'T1', note: 'n', color: 'red' },
          { id: 's2', text: 'T2' },
        ],
        index: 1,
      },
      { op: 'add_children', parentId: 's1', children: [{ id: 's3', text: 'T3' }] },
      { op: 'update_node', id: 's3', color: 'blue' },
      { op: 'move_node', id: 's3', newParentId: 'b' },
    ]);
    expect(JSON.stringify(ops)).not.toMatch(/"t\d"/);
    expect(childIds(map(), 'r')).toStrictEqual(['a', 's1', 's2', 'b']);
  });

  it('Clearing note and colour; text and colour changes on a hidden-note node are accepted', () => {
    const { call } = setup();

    expect(call('update_node', { node: 'n5', note: null, color: null })).toStrictEqual([
      { op: 'update_node', id: 'b', note: null, color: null },
    ]);
    expect(call('update_node', { node: 'n2', text: 'T', color: 'green' })).toStrictEqual([
      { op: 'update_node', id: 'a', text: 'T', color: 'green' },
    ]);
  });

  it('reorders within one parent up to index count - 1, and appends when index is absent', () => {
    const { call, map } = setup();

    expect(call('move_node', { node: 'n3', parent: 'n2', index: 1 })).toStrictEqual([
      { op: 'move_node', id: 'a1', newParentId: 'a', index: 1 },
    ]);
    expect(childIds(map(), 'a')).toStrictEqual(['a2', 'a1']);
    call('move_node', { node: 'n4', parent: 'n2' });
    expect(childIds(map(), 'a')).toStrictEqual(['a1', 'a2']);
  });

  it('deletes a subtree and a floating root, and attaches a floating root under a node', () => {
    const { call, map } = setup();

    expect(call('delete_node', { node: 'n2' })).toStrictEqual([{ op: 'delete_node', id: 'a' }]);
    expect(call('move_node', { node: 'n6', parent: 'n5', index: 0 })).toStrictEqual([
      { op: 'move_node', id: 'f', newParentId: 'b', index: 0 },
    ]);
    expect(call('delete_node', { node: 'n7' })).toStrictEqual([{ op: 'delete_node', id: 'fc' }]);
    expect(map().roots).toStrictEqual([node('r', [node('b', [node('f', [], { text: 'F' })])])]);
  });

  it('deletes a floating root', () => {
    const { call, map } = setup();

    expect(call('delete_node', { node: 'n6' })).toStrictEqual([{ op: 'delete_node', id: 'f' }]);
    expect(idsOf(map().roots)).toStrictEqual(['r']);
  });
});

describe('Chat assembler: rejections', () => {
  const add = (parent: string, ids: (string | undefined)[], index?: number): Call => [
    'add_children',
    {
      parent,
      children: ids.map((id) => (id === undefined ? { text: 'X' } : { id, text: 'X' })),
      ...(index === undefined ? {} : { index }),
    },
  ];
  const update = (ref: string, fields: object = { text: 'X' }): Call => [
    'update_node',
    { node: ref, ...fields },
  ];
  const remove = (ref: string): Call => ['delete_node', { node: ref }];
  const move = (ref: string, parent: string, index?: number): Call => [
    'move_node',
    { node: ref, parent, ...(index === undefined ? {} : { index }) },
  ];

  it.each<[string, Call[], Call]>([
    ['Unknown alias', [], update('n99')],
    ['a bracketed alias (never repaired)', [], update('[n2]')],
    ['a node id instead of an alias', [], update('a')],
    ['a temporary id not yet introduced', [], add('t1', ['t2'])],
    ['Deleted node referenced', [remove('n2')], update('n2')],
    ['a descendant of a deleted node', [remove('n2')], update('n3')],
    ['a deleted temporary id', [add('n5', ['t1']), remove('t1')], update('t1')],
    [
      'a descendant of a deleted temporary node',
      [add('n5', ['t1']), add('t1', ['t2']), remove('t1')],
      move('t2', 'n1'),
    ],
    ['Duplicate chat temporary id', [add('n1', ['t1'])], add('n5', ['t1'])],
    ['a temporary id repeated within one call', [], add('n1', ['t1', 't1'])],
    ['a temporary id equal to an alias', [], add('n1', ['n2'])],
    ['a temporary id equal to a deleted alias', [remove('n5')], add('n1', ['n5'])],
    ['a reused deleted temporary id', [add('n5', ['t1']), remove('t1')], add('n5', ['t1'])],
    ['an add_children index beyond the child count', [], add('n5', [undefined], 1)],
    ['a move index beyond the child count', [], move('n5', 'n2', 3)],
    ['an index beyond the count left by a delete', [remove('n3')], add('n2', [undefined], 2)],
    ['an index beyond the count left by a move', [move('n3', 'n5')], add('n2', [undefined], 2)],
    ['a same-parent move index equal to the child count', [], move('n3', 'n2', 2)],
    ['Primary root protected: delete', [], remove('n1')],
    ['Primary root protected: move', [], move('n1', 'n5')],
    ['Move under itself', [], move('n2', 'n2')],
    ['Move under a descendant', [], move('n2', 'n3')],
    ['Move under a descendant created this attempt', [add('n3', ['t1'])], move('n2', 't1')],
    ['Move under a node moved below it earlier', [move('n5', 'n3')], move('n2', 'n5')],
    ['Hidden note protected: set', [], update('n2', { note: 'x' })],
    ['Hidden note protected: clear', [], update('n2', { note: null })],
    ['Unknown colour token', [], update('n5', { color: 'pink' })],
    ['Empty update rejected', [], update('n5', {})],
    ['an unknown field', [], ['delete_node', { node: 'n5', index: 0 }]],
    ['an empty children list', [], ['add_children', { parent: 'n1', children: [] }]],
    ['empty text', [], update('n5', { text: '' })],
    ['another tool', [], ['replace_children', { parentId: 'n1', children: [] }]],
  ])('%s is invalid output', (_label, prior, [name, input]) => {
    const { assembler, call } = setup();
    for (const priorCall of prior) call(...priorCall);

    expect(() => assembler.assemble({ name, input })).toThrow(ProviderOutputError);
    expect(assembler.accepted).toBe(prior.length);
  });

  it('a rejected call changes no state: no id issued, no temporary id introduced, no detach', () => {
    const { assembler, call, map } = setup();

    expect(() => call(...add('n1', ['t1', 't1']))).toThrow(ProviderOutputError);
    expect(() => call(...add('n5', ['t1'], 1))).toThrow(ProviderOutputError);
    expect(() => call(...move('n3', 'n5', 1))).toThrow(ProviderOutputError);
    expect(call(...add('n5', ['t1']))).toStrictEqual([
      { op: 'add_children', parentId: 'b', children: [{ id: 's1', text: 'X' }] },
    ]);
    call(...move('n3', 'n5', 1));
    expect(childIds(map(), 'b')).toStrictEqual(['s1', 'a1']);
    expect(assembler.accepted).toBe(2);
  });

  it('uses a fixed message, never echoing model output', () => {
    const { assembler } = setup();
    const messages = [update('n99'), update('n5', { color: 'pink' })].map(([name, input]) => {
      try {
        assembler.assemble({ name, input });
      } catch (error) {
        return (error as Error).message;
      }
      return '';
    });

    expect(messages.join()).not.toMatch(/n99|pink/);
  });
});
