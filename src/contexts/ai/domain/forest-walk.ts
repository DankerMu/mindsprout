import type { z } from 'zod';

// Walks a client-sent forest in document order with an explicit stack, so nesting depth never
// consumes the JavaScript stack. Each node is checked against a shallow node schema whose
// children stay unknown; ids must be unique across the whole forest. The walk stops at the
// first bad node or duplicate id; `visit` sees only nodes that passed both checks.
export function walkForest<Node extends { id: string; children: unknown[] }>(
  roots: readonly unknown[],
  nodeSchema: z.ZodType<Node>,
  visit?: (node: Node) => void,
): { ok: true; ids: ReadonlySet<string> } | { ok: false; reason: 'node' | 'duplicate' } {
  const pending: unknown[] = [...roots].reverse();
  const ids = new Set<string>();

  while (pending.length > 0) {
    const parsed = nodeSchema.safeParse(pending.pop());
    if (!parsed.success) return { ok: false, reason: 'node' };

    const node = parsed.data;
    if (ids.has(node.id)) return { ok: false, reason: 'duplicate' };
    ids.add(node.id);
    visit?.(node);

    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      pending.push(node.children[index]);
    }
  }

  return { ok: true, ids };
}
