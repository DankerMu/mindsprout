import { type NodeId, parseTreeOp, type TreeOp } from '../acl/map';
import type { ImportScope } from '../domain/ai-mode';
import { ProviderOutputError } from '../domain/errors';
import { IMPORT_CAPS, SET_TITLE_TOOL_NAME, setTitleToolInputSchema } from '../domain/import-tool';
import { createOpAssembler, type CappedAssembler } from './op-assembler';

interface ImportAssemblerOptions {
  scope: ImportScope;
  // The primary root in map scope; the node imported under in node scope.
  targetId: NodeId;
  idFactory: () => NodeId;
}

// Created per attempt (design D5). add_children runs through the Generate assembler seeded at the
// target with IMPORT_CAPS, so bounds count from the target over new nodes only. set_title is
// checked here before any state changes, so a rejected call leaves the assembler as it was.
// Import never reports complete: it ends at maxTurns or when the model stops.
export function createImportAssembler({
  scope,
  targetId,
  idFactory,
}: ImportAssemblerOptions): CappedAssembler {
  const inner = createOpAssembler({ rootId: targetId, idFactory, caps: IMPORT_CAPS });
  let titled = false;

  function setTitle(input: unknown): TreeOp[] {
    const result = setTitleToolInputSchema.safeParse(input);
    if (!result.success) {
      throw new ProviderOutputError('tool input does not match the set_title schema');
    }
    if (scope === 'node')
      throw new ProviderOutputError('set_title is invalid output in node scope');
    if (titled) throw new ProviderOutputError('set_title was already called in this attempt');
    const op = parseTreeOp({ op: 'update_node', id: targetId, text: result.data.text });
    titled = true;
    return [op];
  }

  return {
    assemble(call) {
      return call.name === SET_TITLE_TOOL_NAME ? setTitle(call.input) : inner.assemble(call);
    },
    get accepted() {
      return inner.accepted + (titled ? 1 : 0);
    },
    get truncated() {
      return inner.truncated;
    },
    get complete() {
      return false;
    },
  };
}
