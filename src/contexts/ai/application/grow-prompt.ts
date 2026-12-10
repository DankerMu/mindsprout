import type { GrowAction } from '../domain/ai-mode';
import type { GrowRequest } from '../domain/grow-request';
import { createGrowAssembler } from './grow-assembler';
import { renderOutline } from './outline';
import type { AiTask, ToolDefinition } from './provider';

const ADD_CHILDREN_TOOL_DEFINITION = {
  name: 'add_children',
  description: 'Add a flat list of children under the target node of the mind map.',
  inputSchema: {
    type: 'object',
    properties: {
      children: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          properties: { text: { type: 'string' } },
          required: ['text'],
          additionalProperties: false,
        },
      },
    },
    required: ['children'],
    additionalProperties: false,
  },
} as const;

// Literal wire schemas mirror the strict Zod schemas without minLength, which Claude strict tools
// reject. Counts and the 40-character limit live only in the instructions.
export const GROW_TOOL_DEFINITIONS = {
  expand: ADD_CHILDREN_TOOL_DEFINITION,
  reframe: {
    name: 'replace_children',
    description: 'Replace all children of the target node with a flat list of new children.',
    inputSchema: ADD_CHILDREN_TOOL_DEFINITION.inputSchema,
  },
  condense: {
    name: 'keep_children',
    description: 'Keep selected direct children of the target, optionally replacing their text.',
    inputSchema: {
      type: 'object',
      properties: {
        keep: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: { id: { type: 'string' }, text: { type: 'string' } },
            required: ['id'],
            additionalProperties: false,
          },
        },
      },
      required: ['keep'],
      additionalProperties: false,
    },
  },
  examples: ADD_CHILDREN_TOOL_DEFINITION,
} as const satisfies Record<GrowAction, ToolDefinition>;

function growInstruction(toolName: string, contentRule: string): string {
  return `You grow one target node in the mind map outlined in the user's message.

Protocol:
- Make changes only through the \`${toolName}\` tool.
- Call the tool exactly once.
- Keep each child at most 40 characters: a short phrase, with no paragraphs.
- Write every child in the language of the map.
- Do not repeat a node that already exists anywhere in the outline.
- Read the outline as \`<depth> [cN] <text>\`: depth is a decimal number, cN aliases name only the target's direct children, and \`<<TARGET>>\` marks the target. The first line names the map title and the Legend line defines text encoding.
- Tool \`text\` arguments are unencoded plain text; when copying outline text, restore the original characters instead of copying outline escape sequences.

Content:
- ${contentRule}`;
}

// Four fixed instructions, selected only by action. Request map text never enters these strings, so
// every real adapter can share the same byte-stable system prefix for an action.
export const GROW_SYSTEM_PROMPTS = {
  expand: growInstruction(
    'add_children',
    'Give the target 3–7 mutually exclusive children that break down the target.',
  ),
  reframe: growInstruction(
    'replace_children',
    'Give the target 3–7 children that break down the target along a different dimension from its current children.',
  ),
  condense: growInstruction(
    'keep_children',
    'Keep the essential children, drop redundant or overlapping ones, and optionally shorten kept texts. Refer to children only by their `[cN]` alias: outline `[c1]` maps to wire `"id":"c1"` without brackets.',
  ),
  examples: growInstruction('add_children', 'Give 2–4 concrete, specific examples of the target.'),
} as const satisfies Record<GrowAction, string>;

export function growTask(action: GrowAction, input: GrowRequest): AiTask {
  const targetId = input.targetId;
  const outline = renderOutline(input.title, input.roots, { form: 'target', targetId });
  const target = outline.target;
  if (target === undefined) throw new Error('Grow target must exist in the outline');

  return {
    mode: 'grow',
    action,
    system: GROW_SYSTEM_PROMPTS[action],
    user: outline.text,
    tools: [GROW_TOOL_DEFINITIONS[action]],
    createAssembler: (idFactory) =>
      createGrowAssembler({
        action,
        toolName: GROW_TOOL_DEFINITIONS[action].name,
        targetId,
        currentChildren: target.children,
        idFactory,
      }),
    maxTurns: 1,
    effort: 'low',
    subject: target.text,
    aliases: outline.aliases,
    text: 'none',
    limit: 'total',
  };
}
