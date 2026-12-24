import { type NewNode, type NodeId, parseTreeOp, type TreeOp } from '../acl/map';
import type { GrowAction } from '../domain/ai-mode';
import { ProviderOutputError } from '../domain/errors';
import { growChildrenToolInputSchema, keepChildrenToolInputSchema } from '../domain/grow-tool';
import type { CappedAssembler } from './op-assembler';
import { encodeOutlineText } from './outline';

export interface GrowCurrentChild {
  id: NodeId;
  text: string;
}

interface GrowAssemblerOptions {
  action: GrowAction;
  toolName: string;
  targetId: NodeId;
  currentChildren: readonly GrowCurrentChild[];
  idFactory: () => NodeId;
}

function invalidInput(message: string): ProviderOutputError {
  return new ProviderOutputError(message);
}

function assembleChildren(
  action: Exclude<GrowAction, 'condense'>,
  input: unknown,
  targetId: NodeId,
  idFactory: () => NodeId,
): { ops: TreeOp[]; truncated: boolean } {
  const parsed = growChildrenToolInputSchema.safeParse(input);
  if (!parsed.success) throw invalidInput('tool input does not match the Grow children schema');

  // Parse the complete call before slicing or allocating ids: malformed overflow is invalid too.
  const cap = action === 'examples' ? 4 : 7;
  const children: NewNode[] = parsed.data.children.slice(0, cap).map((child) => ({
    id: idFactory(),
    text: child.text,
  }));
  const op = action === 'reframe' ? 'replace_children' : 'add_children';
  return {
    ops: [parseTreeOp({ op, parentId: targetId, children })],
    truncated: parsed.data.children.length > children.length,
  };
}

function assembleCondense(input: unknown, currentChildren: readonly GrowCurrentChild[]): TreeOp[] {
  const parsed = keepChildrenToolInputSchema.safeParse(input);
  if (!parsed.success) throw invalidInput('tool input does not match the keep_children schema');

  const knownAliases = new Set(currentChildren.map((_, index) => `c${String(index + 1)}`));
  const keptTextByAlias = new Map<string, string | undefined>();
  for (const kept of parsed.data.keep) {
    if (!knownAliases.has(kept.id)) throw invalidInput('keep_children names an unknown alias');
    if (keptTextByAlias.has(kept.id)) throw invalidInput('keep_children repeats an alias');
    keptTextByAlias.set(kept.id, kept.text);
  }

  const updates: TreeOp[] = [];
  const deletions: TreeOp[] = [];
  for (const [index, child] of currentChildren.entries()) {
    const alias = `c${String(index + 1)}`;
    if (!keptTextByAlias.has(alias)) {
      deletions.push(parseTreeOp({ op: 'delete_node', id: child.id }));
      continue;
    }
    const text = keptTextByAlias.get(alias);
    if (text !== undefined && text !== child.text && text !== encodeOutlineText(child.text)) {
      updates.push(parseTreeOp({ op: 'update_node', id: child.id, text }));
    }
  }
  return [...updates, ...deletions];
}

// One assembler judges one attempt. A call naming another tool is rejected before judgement. The
// first call is marked judged before validation, so no later call can rescue an invalid first call;
// after success, later inputs are ignored without parsing.
export function createGrowAssembler({
  action,
  toolName,
  targetId,
  currentChildren,
  idFactory,
}: GrowAssemblerOptions): CappedAssembler {
  let judged = false;
  let accepted = 0;
  let truncated = false;

  return {
    assemble({ name, input }) {
      if (name !== toolName) throw invalidInput('tool call names another tool');
      if (judged) return [];
      judged = true;
      const result =
        action === 'condense'
          ? { ops: assembleCondense(input, currentChildren), truncated: false }
          : assembleChildren(action, input, targetId, idFactory);
      accepted = 1;
      truncated = result.truncated;
      return result.ops;
    },
    get accepted() {
      return accepted;
    },
    get truncated() {
      return truncated;
    },
    get complete() {
      return judged;
    },
  };
}
