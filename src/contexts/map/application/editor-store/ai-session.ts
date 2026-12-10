import { GenerateError, TreeOpError } from '../../domain/errors';
import type { GenerateInput, GrowInput, AiSource } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap } from '../../domain/types';
import type { History } from '../history/history';
import { generationNotice } from './generation-notice';
import { growNotice } from './grow-notice';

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

// The title MapLibrary gives a new map; only this title is replaced by the topic.
const DEFAULT_TITLE = '新导图';

export interface GrowSessionBehavior {
  // Expand a target that was collapsed when Grow was admitted, before its first source op.
  readonly expandTarget: boolean;
  // Condense supplies its keep-all text; a successful empty session for other actions has none.
  readonly emptyNotice: string | null;
}

interface SessionBase {
  readonly controller: AbortController;
  readonly failureNotice: typeof generationNotice;
  readonly unavailableFlags: AiSessionFlags;
  // Source ops dispatched; Generate's root-text and Grow's collapsed update are not counted.
  opsApplied: number;
}

interface GenerationSession extends SessionBase {
  readonly mode: 'generate';
  readonly input: GenerateInput;
  // The title this session replaced with the topic; null while it replaced none.
  renamedFrom: string | null;
}

interface GrowSession extends SessionBase, GrowSessionBehavior {
  readonly mode: 'grow';
  readonly input: GrowInput;
}

type AiSession = GenerationSession | GrowSession;

// One AI session at a time. The object itself is the token. The host supplies the current History
// because load replaces it, and keeps generic GroupCancelledError translation in the editor store.
export function createAiSession(host: AiSessionHost) {
  let session: AiSession | null = null;
  // The next AI session clears only a notice set by an earlier AI session, never a save notice.
  let aiNoticeShown: string | null = null;

  // The session's own dispatch: the same apply and current History as dispatch, without the lock.
  const sessionDispatch = (active: AiSession, op: TreeOp): void => {
    host.apply(host.requireMap(active.mode), (current) => host.getHistory().dispatch(current, op));
  };

  // Ends the active session: closes its group and clears the lock in one publication.
  const endSession = (active: AiSession, flags: AiSessionFlags = {}): void => {
    if (session !== active) return;
    if (flags.notice !== undefined) aiNoticeShown = flags.notice;
    session = null;
    host.getHistory().endGroup();
    host.commit(host.requireMap(active.mode), { generating: false, ...flags });
  };

  // History has already reverted and closed the group, so no endGroup. Abort first: the loop
  // leaves (and the source's return() runs) only after this returns.
  const rejectSession = (active: AiSession): void => {
    if (session !== active) return;
    active.controller.abort();
    session = null;
    if (active.mode === 'generate') {
      const { renamedFrom, input } = active;
      if (renamedFrom !== null && host.requireMap(active.mode).title === input.topic) {
        host.rename(renamedFrom);
      }
    }
    const notice = active.failureNotice('invalid-output', 0);
    aiNoticeShown = notice;
    host.setFlags({ generating: false, notice });
  };

  // Generate's first op: root text, then the default title (metadata, not an undo step).
  const prepareGenerate = (active: GenerationSession): void => {
    const { rootId, topic } = active.input;
    sessionDispatch(active, { op: 'update_node', id: rootId, text: topic });
    if (host.requireMap(active.mode).title !== DEFAULT_TITLE) return;
    active.renamedFrom = DEFAULT_TITLE;
    host.rename(topic);
  };

  // Returns false when the reducer rejected the op and the session ended.
  const receive = (active: AiSession, op: TreeOp): boolean => {
    try {
      if (active.opsApplied === 0) {
        if (active.mode === 'generate') prepareGenerate(active);
        else if (active.expandTarget) {
          sessionDispatch(active, {
            op: 'update_node',
            id: active.input.targetId,
            collapsed: false,
          });
        }
      }
      sessionDispatch(active, op);
    } catch (error) {
      if (!(error instanceof TreeOpError)) throw error;
      rejectSession(active);
      return false;
    }
    active.opsApplied += 1;
    return true;
  };

  // A GenerateError picks the mode's notice; anything else is a defect and is rethrown.
  const failSession = (active: AiSession, error: unknown): void => {
    if (!(error instanceof GenerateError)) {
      endSession(active);
      throw error;
    }
    if (error.code === 'ai-unavailable') {
      endSession(active, { aiUnavailable: true, ...active.unavailableFlags });
      return;
    }
    endSession(active, {
      notice: active.failureNotice(error.code, active.opsApplied, error.source),
    });
  };

  const completionFlags = (active: AiSession): AiSessionFlags => {
    if (active.mode === 'grow' && active.opsApplied === 0 && active.emptyNotice !== null) {
      return { notice: active.emptyNotice };
    }
    return {};
  };

  // Every path acts only while `active` is still the session: after Stop, load or a newer
  // session, late ops, returns and errors are ignored (leaving the loop runs the source's return()).
  const runSession = async (active: AiSession, source: AiSource): Promise<void> => {
    try {
      const events =
        active.mode === 'generate'
          ? source.generate(active.input, active.controller.signal)
          : source.grow(active.input, active.controller.signal);
      for await (const event of events) {
        if (session !== active || !receive(active, event.op)) return;
      }
    } catch (error) {
      if (session === active) failSession(active, error);
      return;
    }
    if (session !== active) return;
    endSession(active, completionFlags(active));
  };

  // The group opens before any state changes, so a group-open refusal leaves no lock behind.
  const start = (map: MindMap, active: AiSession, source: AiSource): Promise<void> => {
    host.getHistory().beginGroup(active.mode);
    session = active;
    const notice = host.currentNotice();
    host.commit(map, {
      generating: true,
      notice: notice === aiNoticeShown ? null : notice,
    });
    return runSession(active, source);
  };

  return {
    generate(map: MindMap, source: AiSource, input: GenerateInput): Promise<void> {
      return start(
        map,
        {
          mode: 'generate',
          controller: new AbortController(),
          failureNotice: generationNotice,
          unavailableFlags: {},
          input,
          opsApplied: 0,
          renamedFrom: null,
        },
        source,
      );
    },

    grow(
      map: MindMap,
      source: AiSource,
      input: GrowInput,
      behavior: GrowSessionBehavior,
    ): Promise<void> {
      return start(
        map,
        {
          mode: 'grow',
          controller: new AbortController(),
          failureNotice: growNotice,
          unavailableFlags: { notice: growNotice('ai-unavailable', 0) },
          input,
          ...behavior,
          opsApplied: 0,
        },
        source,
      );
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
