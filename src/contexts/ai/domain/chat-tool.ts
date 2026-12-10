import { z } from 'zod';
import { ProviderOutputError } from './errors';

// The map's six colour tokens (ai/acl/map.ts ColorToken; equality is proven in its test).
export const colorTokenSchema = z.enum(['red', 'orange', 'yellow', 'green', 'blue', 'purple']);

// A node of the forest a Chat request carries (design D6): notes and colours, no layout state.
export interface ChatNode {
  id: string;
  text: string;
  note?: string;
  color?: z.infer<typeof colorTokenSchema>;
  children: ChatNode[];
}

// References are bare outline aliases (`n2`) or temporary ids from earlier in the attempt; the
// assembler resolves them. Strict: an unknown field, an empty children list or empty text is
// invalid output, never repaired. Only update_node accepts null, which clears a note or colour.
const referenceSchema = z.string();
const textSchema = z.string().min(1);
const indexSchema = z.int().min(0).exactOptional();

const chatToolCallSchema = z.discriminatedUnion('name', [
  z.object({
    name: z.literal('add_children'),
    input: z.strictObject({
      parent: referenceSchema,
      children: z
        .array(
          z.strictObject({
            id: referenceSchema.exactOptional(),
            text: textSchema,
            note: z.string().exactOptional(),
            color: colorTokenSchema.exactOptional(),
          }),
        )
        .min(1),
      index: indexSchema,
    }),
  }),
  z.object({
    name: z.literal('update_node'),
    input: z
      .strictObject({
        node: referenceSchema,
        text: textSchema.exactOptional(),
        note: z.string().nullable().exactOptional(),
        color: colorTokenSchema.nullable().exactOptional(),
      })
      .refine(
        (input) =>
          input.text !== undefined || input.note !== undefined || input.color !== undefined,
      ),
  }),
  z.object({
    name: z.literal('delete_node'),
    input: z.strictObject({ node: referenceSchema }),
  }),
  z.object({
    name: z.literal('move_node'),
    input: z.strictObject({ node: referenceSchema, parent: referenceSchema, index: indexSchema }),
  }),
]);

export type ChatToolCall = z.infer<typeof chatToolCallSchema>;

// A call naming another tool, or input off its tool's schema, is invalid output.
export function parseChatToolCall(call: { name: string; input: unknown }): ChatToolCall {
  const result = chatToolCallSchema.safeParse(call);
  if (!result.success) throw new ProviderOutputError('tool call does not match a Chat tool schema');
  return result.data;
}
