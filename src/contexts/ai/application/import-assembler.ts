import { type NodeId, parseTreeOp, type TreeOp } from '../acl/map';
import type { ImportScope } from '../domain/ai-mode';
import { MaterialError, ProviderOutputError } from '../domain/errors';
import { GENERATE_TOOL_NAME } from '../domain/generate-tool';
import { IMPORT_CAPS, SET_TITLE_TOOL_NAME, setTitleToolInputSchema } from '../domain/import-tool';
import {
  RECORD_SEGMENT_TOOL,
  RECORD_VISUALS_TOOL,
  readVisualEvidence,
  readSegmentEvidence,
} from './material-evidence';
import type { MaterialInput } from './material-input';
import { createOpAssembler, type CappedAssembler } from './op-assembler';

type SegmentNote = Extract<MaterialInput, { kind: 'synthesis' }>['notes'][number];

interface ImportAssemblerOptions {
  evidence?:
    | { visuals: Extract<MaterialInput, { kind: 'whole' }> }
    | {
        segment: Extract<MaterialInput, { kind: 'segment' }>;
        onSegment: (note: SegmentNote) => void;
      };
  scope: ImportScope;
  // The primary root in map scope; the node imported under in node scope.
  targetId: NodeId;
  idFactory: () => NodeId;
}

// Created per attempt (design D5). add_children runs through the Generate assembler seeded at the
// target with IMPORT_CAPS, so bounds count from the target over new nodes only. set_title is
// checked here before any state changes, so a rejected call leaves the assembler as it was.
// Only segment extraction can finish early without another turn.
export function createImportAssembler({
  evidence,
  scope,
  targetId,
  idFactory,
}: ImportAssemblerOptions): CappedAssembler {
  const inner = createOpAssembler({ rootId: targetId, idFactory, caps: IMPORT_CAPS });
  let titled = false;
  let observed = false;
  let note: SegmentNote | undefined;
  let delivery: 'pending' | 'ready' | 'sent' = 'pending';
  const extraction = evidence && 'segment' in evidence ? evidence : undefined;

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

  function requireEvidenceFirst(name: string) {
    if (
      evidence &&
      !observed &&
      !note &&
      (name === GENERATE_TOOL_NAME || name === SET_TITLE_TOOL_NAME)
    )
      throw new MaterialError('material-incomplete');
  }

  return {
    checkUnoffered: requireEvidenceFirst,
    validateEnd() {
      if (extraction ? !note : evidence && inner.accepted === 0)
        throw new MaterialError('material-incomplete');
      if (delivery === 'pending') delivery = 'ready';
    },
    publish() {
      if (delivery === 'ready' && note && extraction) {
        delivery = 'sent';
        extraction.onSegment(note);
      }
    },
    assemble(call) {
      requireEvidenceFirst(call.name);
      if (extraction) {
        if (call.name !== RECORD_SEGMENT_TOOL.name)
          throw new ProviderOutputError('unexpected segment tool');
        if (note) throw new MaterialError('material-incomplete');
        note = readSegmentEvidence(extraction.segment, call.input);
        return [];
      }
      if (evidence && 'visuals' in evidence && call.name === RECORD_VISUALS_TOOL.name) {
        if (observed) throw new MaterialError('material-incomplete');
        readVisualEvidence(evidence.visuals, call.input);
        observed = true;
        return [];
      }
      return call.name === SET_TITLE_TOOL_NAME ? setTitle(call.input) : inner.assemble(call);
    },
    get accepted() {
      return inner.accepted + Number(titled) + Number(observed || note !== undefined);
    },
    get truncated() {
      return inner.truncated;
    },
    get complete() {
      return extraction !== undefined;
    },
  };
}
