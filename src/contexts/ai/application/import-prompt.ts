import { SET_TITLE_TOOL_NAME } from '../domain/import-tool';

// The map-scope title tool every real adapter sends beside GENERATE_TOOL_DEFINITION (design D5).
// A literal JSON Schema mirroring setTitleToolInputSchema without `minLength` (Claude strict tools
// reject it with 400); the assembler's zod parse stays the enforcement point.
export const SET_TITLE_TOOL_DEFINITION = {
  name: SET_TITLE_TOOL_NAME,
  description: 'Set the title of the mind map, which is the text of its primary root.',
  inputSchema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: false,
  },
} as const;
