import { z } from 'zod';
import type { ImportScope } from './ai-mode';
import { type OutlineNode, outlineTargetChildren } from './grow-request';

export interface ImportRequest {
  text: string;
  scope: ImportScope;
  targetId: string;
  title: string;
  roots: OutlineNode[];
}

// Grow's outline nodes and walk (design D5). The text is kept as typed: no trim, no length limit
// beyond the route's byte bound.
export const importRequestSchema = z
  .strictObject({
    text: z.string().refine((text) => text.trim() !== '', 'The text must not be blank'),
    scope: z.enum(['map', 'node']) satisfies z.ZodType<ImportScope>,
    targetId: z.string(),
    title: z.string(),
    roots: z.array(z.custom<OutlineNode>()).min(1),
  })
  .superRefine((request, context) => {
    const targetChildren = outlineTargetChildren(request, context);
    if (targetChildren === undefined) return;

    const onlyEmptyRoot =
      request.roots.length === 1 &&
      request.roots[0]?.id === request.targetId &&
      targetChildren.length === 0;
    if (request.scope === 'map' && !onlyEmptyRoot) {
      context.addIssue({
        code: 'custom',
        path: ['targetId'],
        message: 'A map-scope import must target the only root, which must have no children',
      });
    }
  }) satisfies z.ZodType<ImportRequest>;
