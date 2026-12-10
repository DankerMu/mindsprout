import { type NodeId, parseTreeOp, type TreeOp } from '../acl/map';
import { type ChatNode, type ChatToolCall, parseChatToolCall } from '../domain/chat-tool';
import { ProviderOutputError } from '../domain/errors';
import type { OpAssembler } from './op-assembler';

interface ChatAssemblerOptions {
  // roots[0] is the primary root.
  roots: readonly ChatNode[];
  // The outline's aliases (`n2` → node id); the assembler never renumbers.
  aliasToId: ReadonlyMap<string, NodeId>;
  // Nodes whose note the model never saw; nodes created in the attempt are never hidden.
  hiddenNoteIds: ReadonlySet<NodeId>;
  idFactory: () => NodeId;
}

// The shadow forest holds structure only. Child order is irrelevant to every check (counts,
// membership, ancestry), so children are a set.
interface ShadowNode {
  id: NodeId;
  parent: ShadowNode | null;
  children: Set<ShadowNode>;
}

type InputOf<K extends ChatToolCall['name']> = Extract<ChatToolCall, { name: K }>['input'];

// Iterative: forest depth never consumes the JavaScript stack.
function indexForest(roots: readonly ChatNode[]): Map<NodeId, ShadowNode> {
  const shadow = new Map<NodeId, ShadowNode>();
  const pending: [ChatNode, ShadowNode | null][] = roots.map((root) => [root, null]);
  for (let item = pending.pop(); item !== undefined; item = pending.pop()) {
    const [source, parent] = item;
    const node: ShadowNode = { id: source.id, parent, children: new Set() };
    shadow.set(node.id, node);
    parent?.children.add(node);
    for (const child of source.children) pending.push([child, node]);
  }
  return shadow;
}

function assertIndex(index: number | undefined, count: number): void {
  if (index !== undefined && index > count) {
    throw new ProviderOutputError('tool call index is beyond the child count');
  }
}

// Created per attempt (design D6). Every check runs before any state changes, so a rejected call
// leaves the assembler as it was. Chat never reports complete: it ends at maxTurns or naturally.
export function createChatAssembler({
  roots,
  aliasToId,
  hiddenNoteIds,
  idFactory,
}: ChatAssemblerOptions): OpAssembler {
  const shadow = indexForest(roots);
  const primaryRootId = roots[0]?.id;
  // Every reference ever introduced: aliases and temporary ids, alive or deleted.
  const references = new Map(aliasToId);
  let accepted = 0;

  function resolve(reference: string, primary: 'allowed' | 'protected' = 'allowed'): ShadowNode {
    const id = references.get(reference);
    const node = id === undefined ? undefined : shadow.get(id);
    if (node === undefined) throw new ProviderOutputError('tool call names an unknown node');
    if (primary === 'protected' && node.id === primaryRootId) {
      throw new ProviderOutputError('tool call deletes or moves the primary root');
    }
    return node;
  }

  function addChildren({ parent: reference, children, ...placement }: InputOf<'add_children'>) {
    const parent = resolve(reference);
    assertIndex(placement.index, parent.children.size);
    const fresh = new Set<string>();
    for (const { id } of children) {
      if (id === undefined) continue;
      if (references.has(id) || fresh.has(id)) {
        throw new ProviderOutputError('tool call reuses a temporary id');
      }
      fresh.add(id);
    }
    const created = children.map(({ id: temporaryId, ...fields }) => {
      const id = idFactory();
      if (temporaryId !== undefined) references.set(temporaryId, id);
      const node: ShadowNode = { id, parent, children: new Set() };
      shadow.set(id, node);
      parent.children.add(node);
      return { id, ...fields };
    });
    return parseTreeOp({
      op: 'add_children',
      parentId: parent.id,
      children: created,
      ...placement,
    });
  }

  function updateNode({ node: reference, ...fields }: InputOf<'update_node'>) {
    const node = resolve(reference);
    if (fields.note !== undefined && hiddenNoteIds.has(node.id)) {
      throw new ProviderOutputError('tool call changes a hidden note');
    }
    return parseTreeOp({ op: 'update_node', id: node.id, ...fields });
  }

  function deleteNode({ node: reference }: InputOf<'delete_node'>) {
    const node = resolve(reference, 'protected');
    node.parent?.children.delete(node);
    const pending = [node];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      shadow.delete(next.id);
      for (const child of next.children) pending.push(child);
    }
    return parseTreeOp({ op: 'delete_node', id: node.id });
  }

  function moveNode({ node: reference, parent: destination, ...placement }: InputOf<'move_node'>) {
    const node = resolve(reference, 'protected');
    const parent = resolve(destination);
    for (let at: ShadowNode | null = parent; at !== null; at = at.parent) {
      if (at === node) throw new ProviderOutputError('tool call moves a node under itself');
    }
    // The reducer's index is the final one, counted without the moved node.
    assertIndex(placement.index, parent.children.size - (node.parent === parent ? 1 : 0));
    node.parent?.children.delete(node);
    node.parent = parent;
    parent.children.add(node);
    return parseTreeOp({ op: 'move_node', id: node.id, newParentId: parent.id, ...placement });
  }

  function assembleCall(call: ChatToolCall): TreeOp {
    switch (call.name) {
      case 'add_children':
        return addChildren(call.input);
      case 'update_node':
        return updateNode(call.input);
      case 'delete_node':
        return deleteNode(call.input);
      case 'move_node':
        return moveNode(call.input);
    }
  }

  return {
    assemble(call) {
      const op = assembleCall(parseChatToolCall(call));
      accepted += 1;
      return [op];
    },
    get accepted() {
      return accepted;
    },
    get complete() {
      return false;
    },
  };
}
