import { colorTokenSchema } from '../domain/chat-tool';
import type { ToolDefinition } from './provider';

// Wire schemas mirror the strict Zod schemas in domain/chat-tool.ts without minLength or minimum,
// which Claude strict tools reject; Zod still enforces non-empty text and a non-negative index.
const REFERENCE = {
  type: 'string',
  description: 'An outline alias without brackets, or a temporary id',
};
const TEXT = { type: 'string' };
const INDEX = { type: 'integer', description: "Final index in the destination's children" };
const COLOR = { type: 'string', enum: colorTokenSchema.options };

function strictObject(properties: Record<string, unknown>, required: string[]) {
  return { type: 'object', properties, required, additionalProperties: false } as const;
}

export const CHAT_TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  {
    name: 'add_children',
    description: 'Add children under a node; a child id declares a temporary id for later calls.',
    inputSchema: strictObject(
      {
        parent: REFERENCE,
        children: {
          type: 'array',
          minItems: 1,
          items: strictObject({ id: TEXT, text: TEXT, note: TEXT, color: COLOR }, ['text']),
        },
        index: INDEX,
      },
      ['parent', 'children'],
    ),
  },
  {
    name: 'update_node',
    description: "Change a node's text, note or colour; null clears the note or colour.",
    inputSchema: strictObject(
      {
        node: REFERENCE,
        text: TEXT,
        note: { anyOf: [TEXT, { type: 'null' }] },
        color: { anyOf: [COLOR, { type: 'null' }] },
      },
      ['node'],
    ),
  },
  {
    name: 'delete_node',
    description: 'Delete a node and its whole subtree.',
    inputSchema: strictObject({ node: REFERENCE }, ['node']),
  },
  {
    name: 'move_node',
    description: 'Move a node with its subtree under a parent; the same parent reorders.',
    inputSchema: strictObject({ node: REFERENCE, parent: REFERENCE, index: INDEX }, [
      'node',
      'parent',
    ]),
  },
];
