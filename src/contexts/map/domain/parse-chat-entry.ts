import { z } from 'zod';
import type { ChatChanges, ChatEntry } from './chat-history';

const countSchema = z.number().int().nonnegative();

export const chatChangesSchema = z.strictObject({
  added: countSchema,
  updated: countSchema,
  deleted: countSchema,
  moved: countSchema,
}) satisfies z.ZodType<ChatChanges>;

const chatEntrySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    id: z.string(),
    kind: z.literal('turn'),
    userText: z.string(),
    assistantText: z.string(),
    changes: chatChangesSchema,
    status: z.enum(['completed', 'stopped', 'failed']),
    createdAt: z.string(),
  }),
  z.strictObject({
    id: z.string(),
    kind: z.literal('summary'),
    createdAt: z.string(),
  }),
]) satisfies z.ZodType<ChatEntry>;

// A plain Error, not TreeOpError: callers treat TreeOpError as a reducer rejection.
export function parseChatEntry(input: unknown): ChatEntry {
  const result = chatEntrySchema.safeParse(input);
  if (!result.success) {
    const summary = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(entry)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid chat entry — ${summary}`);
  }
  return result.data;
}
