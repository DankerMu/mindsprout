import { z } from 'zod';
import type { GrowAction } from './ai-mode';

export interface OutlineNode {
  id: string;
  text: string;
  children: OutlineNode[];
}

export interface GrowRequest {
  action: GrowAction;
  targetId: string;
  title: string;
  roots: OutlineNode[];
}

// Only shallow shapes use Zod. The forest walk below is iterative so nesting depth never
// consumes the JavaScript stack.
const outlineNodeSchema = z.strictObject({
  id: z.string().min(1),
  text: z.string(),
  children: z.array(z.unknown()),
});

export const growRequestSchema = z
  .strictObject({
    action: z.enum(['expand', 'reframe', 'condense', 'examples']) satisfies z.ZodType<GrowAction>,
    targetId: z.string(),
    title: z.string(),
    roots: z.array(z.custom<OutlineNode>()).min(1),
  })
  .superRefine((request, context) => {
    const pending: unknown[] = [];
    for (let index = request.roots.length - 1; index >= 0; index -= 1) {
      pending.push(request.roots[index]);
    }

    const ids = new Set<string>();
    let targetChildren: unknown[] | undefined;

    while (pending.length > 0) {
      const candidate = pending.pop();
      const parsed = outlineNodeSchema.safeParse(candidate);
      if (!parsed.success) {
        context.addIssue({
          code: 'custom',
          path: ['roots'],
          message: 'Each outline node must contain exactly a non-empty id, text and children',
        });
        return;
      }

      const node = parsed.data;
      if (ids.has(node.id)) {
        context.addIssue({
          code: 'custom',
          path: ['roots'],
          message: 'Outline node ids must be unique across the forest',
        });
        return;
      }
      ids.add(node.id);
      if (node.id === request.targetId) targetChildren = node.children;

      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        pending.push(node.children[index]);
      }
    }

    if (targetChildren === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['targetId'],
        message: 'The target must name a node in the forest',
      });
      return;
    }

    if (request.action === 'condense' && targetChildren.length < 2) {
      context.addIssue({
        code: 'custom',
        path: ['roots'],
        message: 'A condense target must have at least two children',
      });
    }
  }) satisfies z.ZodType<GrowRequest>;
