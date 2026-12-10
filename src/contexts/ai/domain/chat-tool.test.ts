import { describe, expect, it } from 'vitest';
import { parseChatToolCall } from './chat-tool';
import { ProviderOutputError } from './errors';

describe('Chat tool calls', () => {
  it.each([
    ['add_children', { parent: 'n1', children: [{ text: 'A' }] }],
    [
      'add_children',
      { parent: 't1', children: [{ id: 't2', text: 'A', note: '', color: 'red' }], index: 0 },
    ],
    ['update_node', { node: 'n2', text: 'B' }],
    ['update_node', { node: 'n2', note: null, color: null }],
    ['update_node', { node: 'n2', note: 'x', color: 'purple' }],
    ['delete_node', { node: 'n2' }],
    ['move_node', { node: 'n2', parent: 'n3' }],
    ['move_node', { node: 'n2', parent: 'n3', index: 2 }],
  ])('parses %s %j unchanged: absent keys stay absent, null clears', (name, input) => {
    expect(parseChatToolCall({ name, input })).toStrictEqual({ name, input });
  });

  it.each([
    ['another tool', 'replace_children', { parentId: 'n1', children: [] }],
    ['a non-object input', 'delete_node', '{"node":"n2"}'],
    ['an unknown field', 'delete_node', { node: 'n2', index: 0 }],
    ['an unknown child field', 'add_children', { parent: 'n1', children: [{ text: 'A', x: 1 }] }],
    ['an empty children list', 'add_children', { parent: 'n1', children: [] }],
    ['empty child text', 'add_children', { parent: 'n1', children: [{ text: '' }] }],
    ['empty update text', 'update_node', { node: 'n2', text: '' }],
    ['an update with no field', 'update_node', { node: 'n2' }],
    ['an unknown colour token', 'update_node', { node: 'n2', color: 'pink' }],
    [
      'an unknown child colour',
      'add_children',
      { parent: 'n1', children: [{ text: 'A', color: 'pink' }] },
    ],
    ['a null child note', 'add_children', { parent: 'n1', children: [{ text: 'A', note: null }] }],
    ['a null move parent', 'move_node', { node: 'n2', parent: null }],
    ['a negative index', 'move_node', { node: 'n2', parent: 'n3', index: -1 }],
    ['a fractional index', 'add_children', { parent: 'n1', children: [{ text: 'A' }], index: 0.5 }],
  ])('rejects %s as invalid output', (_label, name, input) => {
    expect(() => parseChatToolCall({ name, input })).toThrow(ProviderOutputError);
  });
});
