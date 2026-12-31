import type { NodeId } from '../acl/map';
import { GENERATE_TOOL_NAME, PRODUCTION_CAPS } from '../domain/generate-tool';
import { createOpAssembler } from './op-assembler';
import type { AiTask } from './provider';

// The one Generate instruction (design D6). A module constant with no per-request text, so the
// Claude cache prefix (tools, then system) stays byte-stable; adapters send it unchanged.
export const GENERATE_SYSTEM_PROMPT = `You grow a mind map from the topic in the user's message.

Protocol:
- Make changes only through the \`${GENERATE_TOOL_NAME}\` tool.
- Use one parent per call: \`parentId\` names the parent and \`children\` is a flat list of children. Never nest children inside a child.
- Give each child a short temporary id, such as \`a1\`, unique across the whole map. The primary root is \`root\`.
- Call for the root first. Then make every first-level call in parallel in one turn, one call per first-level child.

Content:
- Build exactly two levels below the root: the first-level children and their children.
- Give each parent 3–7 children.
- Keep each child at most 40 characters: a short phrase, with no paragraphs.
- Choose one grouping principle per set of siblings. Make siblings mutually exclusive, and together let them cover their parent.
- Use the first level to cover every major aspect of the topic. Under each category, give concrete names, actions or examples.
- Do not repeat the heading, list synonyms as separate children or use generic filler.
- Write every child in the language of the topic.`;

// The one wire tool definition every real adapter sends (design D6). A literal JSON Schema
// mirroring generateToolInputSchema without `minLength` (Claude strict tools reject it with 400)
// and without `$schema`; the assembler's zod parse stays the enforcement point.
export const GENERATE_TOOL_DEFINITION = {
  name: GENERATE_TOOL_NAME,
  description: 'Add a flat list of children under one parent node of the mind map.',
  inputSchema: {
    type: 'object',
    properties: {
      parentId: { type: 'string' },
      children: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['id', 'text'],
          additionalProperties: false,
        },
      },
    },
    required: ['parentId', 'children'],
    additionalProperties: false,
  },
} as const;

const NO_ALIASES: readonly string[] = [];

// The topic travels only in the user turn; the system text never varies per request.
export function generateTask(topic: string, rootId: NodeId): AiTask {
  return {
    mode: 'generate',
    system: GENERATE_SYSTEM_PROMPT,
    user: topic,
    tools: [GENERATE_TOOL_DEFINITION],
    createAssembler: (idFactory) => createOpAssembler({ rootId, idFactory, caps: PRODUCTION_CAPS }),
    maxTurns: 4,
    effort: 'medium',
    subject: topic,
    aliases: NO_ALIASES,
    text: 'none',
    limit: 'total',
  };
}
