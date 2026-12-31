import { type NewNode, type NodeId, parseTreeOp, type TreeOp } from '../acl/map';
import { ProviderOutputError } from '../domain/errors';
import {
  GENERATE_TOOL_NAME,
  type GenerationCaps,
  generateToolInputSchema,
} from '../domain/generate-tool';

// The model's name for the primary root (design D2).
const ROOT_ALIAS = 'root';

export interface OpAssembler {
  // Some decoded calls violate a stronger rule than the ordinary unknown-tool error.
  checkUnoffered?(name: string): void;
  // Validate required evidence at the end of an otherwise successful turn loop.
  validateEnd?(): void;
  // Only generate calls this, after the provider finishes and the final abort check passes.
  publish?(): void;
  // A valid call of an offered tool can emit zero or more ops. Invalid input throws
  // ProviderOutputError or a terminal MaterialError.
  assemble(call: { name: string; input: unknown }): TreeOp[];
  // Number of validated calls, including ones that emitted nothing.
  readonly accepted: number;
  // No further model turn is needed after the current one.
  readonly complete: boolean;
  // Only Generate, Import and Grow report cap drops. Chat and Summary omit this field.
  readonly truncated?: boolean;
}

export interface CappedAssembler extends OpAssembler {
  readonly truncated: boolean;
}

interface OpAssemblerOptions {
  rootId: NodeId;
  idFactory: () => NodeId;
  caps: GenerationCaps;
}

interface EmittedNode {
  serverId: NodeId;
  depth: number;
  childCount: number;
}

// Created per attempt (design D2). Every check runs before any state changes, so a rejected
// call leaves the assembler as it was.
export function createOpAssembler({
  rootId,
  idFactory,
  caps,
}: OpAssemblerOptions): CappedAssembler {
  const emitted = new Map<string, EmittedNode>([
    [ROOT_ALIAS, { serverId: rootId, depth: 0, childCount: 0 }],
  ]);
  // A dropped node's descendants are dropped too, so this set alone answers "under a dropped id".
  const dropped = new Set<string>();
  let total = 0;
  let accepted = 0;

  function parseCall(name: string, input: unknown) {
    if (name !== GENERATE_TOOL_NAME) throw new ProviderOutputError('tool call names another tool');
    const result = generateToolInputSchema.safeParse(input);
    if (!result.success) {
      throw new ProviderOutputError('tool input does not match the add_children schema');
    }
    return result.data;
  }

  function resolveParent(parentId: string): EmittedNode | undefined {
    const parent = emitted.get(parentId);
    if (parent === undefined && !dropped.has(parentId)) {
      throw new ProviderOutputError('tool call names a parent that was never introduced');
    }
    return parent;
  }

  function assertFresh(ids: readonly string[]): void {
    const seen = new Set<string>();
    for (const id of ids) {
      if (emitted.has(id) || dropped.has(id) || seen.has(id)) {
        throw new ProviderOutputError('tool call reuses a temporary id');
      }
      seen.add(id);
    }
  }

  function admits(parent: EmittedNode): boolean {
    return parent.depth < caps.depth && parent.childCount < caps.perParent && total < caps.total;
  }

  function admit(parent: EmittedNode, child: { id: string; text: string }): NewNode | undefined {
    if (!admits(parent)) {
      dropped.add(child.id);
      return undefined;
    }
    const serverId = idFactory();
    emitted.set(child.id, { serverId, depth: parent.depth + 1, childCount: 0 });
    parent.childCount += 1;
    total += 1;
    return { id: serverId, text: child.text };
  }

  return {
    assemble({ name, input }) {
      const call = parseCall(name, input);
      const parent = resolveParent(call.parentId);
      assertFresh(call.children.map((child) => child.id));
      const ops: TreeOp[] = [];
      if (parent === undefined) {
        for (const child of call.children) dropped.add(child.id);
      } else {
        const children = call.children
          .map((child) => admit(parent, child))
          .filter((child) => child !== undefined);
        if (children.length > 0) {
          ops.push(parseTreeOp({ op: 'add_children', parentId: parent.serverId, children }));
        }
      }
      accepted += 1;
      return ops;
    },
    get accepted() {
      return accepted;
    },
    get truncated() {
      return dropped.size > 0;
    },
    get complete() {
      const firstLevel = [...emitted.values()].filter((node) => node.depth === 1);
      return firstLevel.length > 0 && firstLevel.every((node) => node.childCount > 0);
    },
  };
}
