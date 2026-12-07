import { GenerateError, TreeOpError } from '../../domain/errors';
import type { GenerateInput, AiSource } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap } from '../../domain/types';
import type { History } from '../history/history';
import { generationNotice } from './generation-notice';

export interface AiSessionFlags {
  readonly generating?: boolean;
  readonly aiUnavailable?: boolean;
  readonly notice?: string | null;
}

interface AiSessionHost {
  requireMap(action: string): MindMap;
  getHistory(): History;
  apply(map: MindMap, mutate: (current: MindMap) => MindMap): void;
  commit(map: MindMap, flags?: AiSessionFlags): void;
  setFlags(flags: AiSessionFlags): void;
  rename(title: string): void;
  currentNotice(): string | null;
}

const GENERATE_LABEL = 'generate';
// The title MapLibrary gives a new map; only this title is replaced by the topic.
const DEFAULT_TITLE = '新导图';

// One generation. The object itself is the session token.
interface GenerationSession extends GenerateInput {
  readonly controller: AbortController;
  // Source ops dispatched; the root-text update_node is not counted.
  opsApplied: number;
  // The title this session replaced with the topic; null while it replaced none.
  renamedFrom: string | null;
}

// Generate owns one AI session at a time. The host supplies the current History because load
// replaces it, and keeps generic GroupCancelledError translation in the editor store's apply.
export function createAiSession(host: AiSessionHost) {
  // The active generation session; null while none runs.
  let session: GenerationSession | null = null;
  // The last notice a generation set: the next generation clears it at start, never a save notice.
  let generationNoticeShown: string | null = null;

  const generationFlags = (notice: string | null): AiSessionFlags => {
    generationNoticeShown = notice;
    return { notice };
  };

  // The session's own dispatch: the same apply and current History as dispatch, without the lock.
  const sessionDispatch = (op: TreeOp): void => {
    host.apply(host.requireMap('generate'), (current) => host.getHistory().dispatch(current, op));
  };

  // Ends the active session: closes its group and clears the lock in one publication.
  const endSession = (active: GenerationSession, flags: AiSessionFlags = {}): void => {
    if (session !== active) return;
    session = null;
    host.getHistory().endGroup();
    host.commit(host.requireMap('generate'), { generating: false, ...flags });
  };

  // History has already reverted and closed the group, so no endGroup. Abort first: the loop
  // leaves (and the source's return() runs) only after this returns.
  const rejectSession = (active: GenerationSession): void => {
    if (session !== active) return;
    active.controller.abort();
    session = null;
    const { renamedFrom, topic } = active;
    if (renamedFrom !== null && host.requireMap('generate').title === topic) {
      host.rename(renamedFrom);
    }
    host.setFlags({ generating: false, ...generationFlags(generationNotice('invalid-output', 0)) });
  };

  // First op: the root text, then the default title (metadata, not an undo step), inside the group.
  const growRoot = (active: GenerationSession): void => {
    sessionDispatch({ op: 'update_node', id: active.rootId, text: active.topic });
    if (host.requireMap('generate').title !== DEFAULT_TITLE) return;
    active.renamedFrom = DEFAULT_TITLE;
    host.rename(active.topic);
  };

  // Returns false when the reducer rejected the op and the session ended.
  const receive = (active: GenerationSession, op: TreeOp): boolean => {
    try {
      if (active.opsApplied === 0) growRoot(active);
      sessionDispatch(op);
    } catch (error) {
      if (!(error instanceof TreeOpError)) throw error;
      rejectSession(active);
      return false;
    }
    active.opsApplied += 1;
    return true;
  };

  // A GenerateError picks the notice; anything else is a defect and is rethrown.
  const failSession = (active: GenerationSession, error: unknown): void => {
    if (!(error instanceof GenerateError)) {
      endSession(active);
      throw error;
    }
    if (error.code === 'ai-unavailable') endSession(active, { aiUnavailable: true });
    else {
      endSession(
        active,
        generationFlags(generationNotice(error.code, active.opsApplied, error.source)),
      );
    }
  };

  // Every path acts only while `active` is still the session: after Stop, load or a newer
  // session, late ops, returns and errors are ignored (leaving the loop runs the source's return()).
  const runSession = async (
    active: GenerationSession,
    source: AiSource,
    input: GenerateInput,
  ): Promise<void> => {
    try {
      for await (const op of source.generate(input, active.controller.signal)) {
        if (session !== active || !receive(active, op)) return;
      }
    } catch (error) {
      if (session === active) failSession(active, error);
      return;
    }
    if (session === active) endSession(active);
  };

  return {
    // The group opens before any state changes, so a group-open refusal leaves no lock behind.
    generate(map: MindMap, source: AiSource, input: GenerateInput): Promise<void> {
      host.getHistory().beginGroup(GENERATE_LABEL);
      const active: GenerationSession = {
        controller: new AbortController(),
        ...input,
        opsApplied: 0,
        renamedFrom: null,
      };
      session = active;
      const notice = host.currentNotice();
      host.commit(map, {
        generating: true,
        notice: notice === generationNoticeShown ? null : notice,
      });
      return runSession(active, source, input);
    },

    // Synchronous, so unmount and pagehide can stop and then flush the stable partial map.
    stop(): void {
      const active = session;
      if (active === null) return;
      active.controller.abort();
      endSession(active);
    },

    // load aborts and invalidates before replacing History; aiUnavailable is kept by the store.
    invalidate(): void {
      session?.controller.abort();
      session = null;
    },
  };
}
