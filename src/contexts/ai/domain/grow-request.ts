import { z } from 'zod';
import type { GrowAction } from './ai-mode';
import { walkForest } from './forest-walk';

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

// Only shallow shapes use Zod; walkForest checks the nesting iteratively.
const outlineNodeSchema = z.strictObject({
  id: z.string().min(1),
  text: z.string(),
  children: z.array(z.unknown()),
});

// The walk and target checks Grow and Import share. Adds one issue and returns undefined when the
// forest is malformed (path `roots`) or lacks the target (path `targetId`); otherwise returns the
// target's children.
export function outlineTargetChildren(
  request: { targetId: string; roots: readonly unknown[] },
  context: z.core.$RefinementCtx,
): unknown[] | undefined {
  let targetChildren: unknown[] | undefined;
  const walk = walkForest(request.roots, outlineNodeSchema, (node) => {
    if (node.id === request.targetId) targetChildren = node.children;
  });
  if (!walk.ok) {
    context.addIssue({
      code: 'custom',
      path: ['roots'],
      message:
        walk.reason === 'node'
          ? 'Each outline node must contain exactly a non-empty id, text and children'
          : 'Outline node ids must be unique across the forest',
    });
    return undefined;
  }

  if (targetChildren === undefined) {
    context.addIssue({
      code: 'custom',
      path: ['targetId'],
      message: 'The target must name a node in the forest',
    });
  }
  return targetChildren;
}

export const growRequestSchema = z
  .strictObject({
    action: z.enum(['expand', 'reframe', 'condense', 'examples']) satisfies z.ZodType<GrowAction>,
    targetId: z.string(),
    title: z.string(),
    roots: z.array(z.custom<OutlineNode>()).min(1),
  })
  .superRefine((request, context) => {
    const targetChildren = outlineTargetChildren(request, context);
    if (targetChildren === undefined) return;

    if (request.action === 'condense' && targetChildren.length < 2) {
      context.addIssue({
        code: 'custom',
        path: ['roots'],
        message: 'A condense target must have at least two children',
      });
    }
  }) satisfies z.ZodType<GrowRequest>;
