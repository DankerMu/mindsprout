import { z } from 'zod';

// Grow targets are implicit in the task: the model never supplies a parent id or a child id.
// The same strict shape serves add_children and replace_children.
export const growChildrenToolInputSchema = z.strictObject({
  children: z
    .array(
      z.strictObject({
        text: z.string().min(1),
      }),
    )
    .min(1),
});

// An omitted text preserves the child's current text. Unknown aliases and duplicate aliases are
// semantic errors checked by the Grow assembler after this wire-shape validation.
export const keepChildrenToolInputSchema = z.strictObject({
  keep: z
    .array(
      z.strictObject({
        id: z.string(),
        text: z.string().min(1).exactOptional(),
      }),
    )
    .min(1),
});
