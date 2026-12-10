import type { NewNode, TreeOp } from '../acl/map';
import type { ChangeCounts } from '../domain/chat-turn';

const NONE: ChangeCounts = { added: 0, updated: 0, deleted: 0, moved: 0 };

// Every node an add_children payload creates, nested children included. An explicit stack keeps
// a deep payload from exhausting the call stack.
function countCreated(children: readonly NewNode[]): number {
  const stack = [...children];
  let count = 0;
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    count += 1;
    stack.push(...(next.children ?? []));
  }
  return count;
}

// Every case returns, so a TreeOp kind added later fails typecheck here until it is counted.
function changeOf(op: TreeOp): ChangeCounts {
  switch (op.op) {
    case 'add_children':
      return { ...NONE, added: countCreated(op.children) };
    case 'update_node':
      return { ...NONE, updated: 1 };
    case 'delete_node':
      return { ...NONE, deleted: 1 };
    case 'move_node':
      return { ...NONE, moved: 1 };
    case 'add_root':
    case 'set_root_position':
    case 'replace_children':
      return NONE;
  }
}

// The one change summary of a Chat turn (spec ai-provider "Chat changes are counted once").
// delete_node counts once however many descendants go with it; add_root, set_root_position and
// replace_children are outside the chat vocabulary and count nothing.
export function countChanges(ops: readonly TreeOp[]): ChangeCounts {
  return ops.map(changeOf).reduce(
    (sum, change) => ({
      added: sum.added + change.added,
      updated: sum.updated + change.updated,
      deleted: sum.deleted + change.deleted,
      moved: sum.moved + change.moved,
    }),
    // A fresh seed: reduce over no ops returns the seed itself, and callers may mutate the result.
    { ...NONE },
  );
}
