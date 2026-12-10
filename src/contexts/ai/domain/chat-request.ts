import { z } from 'zod';
import { type ChatNode, colorTokenSchema } from './chat-tool';
import { walkForest } from './forest-walk';

export interface ChatRequest {
  mapId: string;
  message: string;
  title: string;
  roots: ChatNode[];
  selectedIds: string[];
}

// Only shallow shapes use Zod; walkForest checks the nesting iteratively. Notes and colours are
// allowed, layout state (collapsed, position) is not. No size limit applies besides the route's
// byte bound.
const chatNodeSchema = z.strictObject({
  id: z.string().min(1),
  text: z.string(),
  note: z.string().exactOptional(),
  color: colorTokenSchema.exactOptional(),
  children: z.array(z.unknown()),
});

export const chatRequestSchema = z
  .strictObject({
    mapId: z.string().min(1),
    message: z.string().refine((message) => message.trim() !== '', 'The message must not be blank'),
    title: z.string(),
    roots: z.array(z.custom<ChatNode>()).min(1),
    // Duplicates are kept as sent; each entry only has to name a node of the forest.
    selectedIds: z.array(z.string()),
  })
  .superRefine((request, context) => {
    const walk = walkForest(request.roots, chatNodeSchema);
    if (!walk.ok) {
      context.addIssue({
        code: 'custom',
        path: ['roots'],
        message:
          walk.reason === 'node'
            ? 'Each node must contain a non-empty id, text, children and only an optional note and colour token'
            : 'Node ids must be unique across the forest',
      });
      return;
    }

    request.selectedIds.forEach((id, index) => {
      if (!walk.ids.has(id)) {
        context.addIssue({
          code: 'custom',
          path: ['selectedIds', index],
          message: 'Each selected id must name a node in the forest',
        });
      }
    });
  }) satisfies z.ZodType<ChatRequest>;
