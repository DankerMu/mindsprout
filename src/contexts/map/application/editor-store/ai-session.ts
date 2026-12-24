import { GenerateError, TreeOpError, type GenerateErrorCode } from '../../domain/errors';
import type {
  AiSource,
  AiSourceEvent,
  ChatInput,
  GenerateInput,
  GrowInput,
  ImportInput,
} from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap, NodeId } from '../../domain/types';
import type { History } from '../history/history';
import type { ChatFlags, ChatOutcome, ChatSettling } from './chat';
import { chatNotice } from './chat-notice';
import { GENERATION_INTERRUPTED, generationNotice } from './generation-notice';
import { growNotice } from './grow-notice';
import { importNotice } from './import-notice';
import {
  NO_NOTICE,
  raisedNotice,
  SESSION_EXPIRED_NOTICE,
  UNDO_RETRY,
  type NoticeSlice,
} from './notice';
import { findNode } from './selection';
import { NEW_MAP_TITLE } from '../untouched-map';

export interface AiSessionFlags extends ChatFlags, Partial<NoticeSlice> {
  readonly generating?: boolean;
  readonly aiUnavailable?: boolean;
  // A chat failure that happened while the panel was open (design D7); the panel shows it.
  readonly chatPanelNotice?: string | null;
}

// What 撤销并重试 restores after a Generate session failed past its first op (design D9): the
// topic goes back to the form, `renamed` is the default-title rename that session made.
export interface RetryOffer {
  readonly topic: string;
  readonly renamed: { readonly from: string; readonly to: string } | null;
}

interface AiSessionHost {
  requireMap(action: string): MindMap;
  getHistory(): History;
  apply(map: MindMap, mutate: (current: MindMap) => MindMap): void;
  commit(map: MindMap, flags?: AiSessionFlags): void;
  setFlags(flags: AiSessionFlags): void;
  rename(title: string): void;
  currentNotice(): string | null;
  // The chat panel's open flag at this moment: where a chat failure shows is read from it.
  chatOpen(): boolean;
  // The chat flags that settle the pending turn, read against the live entries at the end.
  settleChat(turn: ChatSettling, outcome: ChatOutcome): ChatFlags;
  // Called after the session's group closed and before the notice is published.
  offerRetry(offer: RetryOffer): void;
}

// The title MapLibrary gives a new map; only this title is replaced (by the topic or the
// map-scope import root text).
const DEFAULT_TITLE = NEW_MAP_TITLE;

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
  // Source ops dispatched; Generate's root text, the Grow / Import target expansion and Chat's
  // destination expansions are not counted.
  opsApplied: number;
  // The default-title rename this session made (Generate, map-scope Import); null while none. Grow
  // and Chat never rename. A reducer rejection restores `from` while the title still reads `to`.
  renamed: { readonly from: string; readonly to: string } | null;
}

interface GenerationSession extends SessionBase {
  readonly mode: 'generate';
  readonly input: GenerateInput;
}

interface GrowSession extends SessionBase, GrowSessionBehavior {
  readonly mode: 'grow';
  readonly input: GrowInput;
}

interface ImportSession extends SessionBase {
  readonly mode: 'import';
  readonly input: ImportInput;
  // Node scope only: the target was collapsed when Import was admitted.
  readonly expandTarget: boolean;
}

interface ChatSession extends SessionBase {
  readonly mode: 'chat';
  readonly input: ChatInput;
  // The reply received so far; `arrived` once any text or op was received.
  reply: string;
  arrived: boolean;
}

type AiSession = GenerationSession | GrowSession | ImportSession | ChatSession;

const STOPPED: ChatOutcome = { status: 'stopped', changes: null };
const FAILED: ChatOutcome = { status: 'failed', changes: null };

// A failure notice is an error; session expiry is a warning with 重新登录 (design D11). A code the
// mode has no notice for (Generate's too-large) clears the notice.
function failedNotice(code: GenerateErrorCode, text: string | null): NoticeSlice {
  if (text === null) return NO_NOTICE;
  return code === 'unauthenticated' ? SESSION_EXPIRED_NOTICE : raisedNotice(text, 'error');
}

function openStream(active: AiSession, source: AiSource): AsyncIterable<AiSourceEvent> {
  switch (active.mode) {
    case 'generate':
      return source.generate(active.input, active.controller.signal);
    case 'grow':
      return source.grow(active.input, active.controller.signal);
    case 'import':
      return source.importText(active.input, active.controller.signal);
    case 'chat':
      return source.chat(active.input, active.controller.signal);
  }
}

// The parent that receives an op's nodes: chat expands it first when it is collapsed (design D11).
function destinationOf(op: TreeOp): NodeId | null {
  if (op.op === 'add_children') return op.parentId;
  if (op.op === 'move_node') return op.newParentId;
  return null;
}

// A map-scope Import op that sets the primary root's text; collapse-only updates do not count.
function importRootText(active: AiSession, op: TreeOp): string | undefined {
  if (active.mode !== 'import' || active.input.scope !== 'map') return undefined;
  if (op.op !== 'update_node' || op.id !== active.input.targetId) return undefined;
  return op.text;
}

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

  // A chat session settles its pending turn in the same publication that clears the lock.
  const settle = (active: AiSession, outcome: ChatOutcome): AiSessionFlags =>
    active.mode === 'chat'
      ? host.settleChat(
          { message: active.input.message, reply: active.reply, arrived: active.arrived },
          outcome,
        )
      : {};

  // Ends the active session: closes its group and clears the lock in one publication. `outcome`
  // applies to chat only; Stop and a stream that ends without the changes event both stop it.
  // `retry` is offered once the group has become its undo step.
  const endSession = (
    active: AiSession,
    flags: AiSessionFlags = {},
    outcome: ChatOutcome = STOPPED,
    retry: RetryOffer | null = null,
  ): void => {
    if (session !== active) return;
    if (flags.notice !== undefined) aiNoticeShown = flags.notice;
    session = null;
    host.getHistory().endGroup();
    if (retry !== null) host.offerRetry(retry);
    host.commit(host.requireMap(active.mode), {
      generating: false,
      ...settle(active, outcome),
      ...flags,
    });
  };

  // Where a failure shows (design D7, chat-panel "Where the notice shows"), decided when it happens:
  // `raised`, the editor flags it would publish, unless it is a chat failure while the panel is
  // open. Then the text goes to the panel instead, and ai-unavailable shows only the panel's
  // unavailable state. Session expiry is always the editor notice. Panel flags carry no `notice`,
  // so the editor notice and aiNoticeShown are left as they are.
  const placedFailure = (
    active: AiSession,
    code: GenerateErrorCode,
    text: string | null,
    raised: AiSessionFlags = failedNotice(code, text),
  ): AiSessionFlags => {
    if (active.mode !== 'chat' || code === 'unauthenticated' || !host.chatOpen()) return raised;
    return code === 'ai-unavailable' ? {} : { chatPanelNotice: text };
  };

  // History has already reverted and closed the group, so no endGroup. Abort first: the loop
  // leaves (and the source's return() runs) only after this returns. A rolled-back chat turn reads
  // the fixed 对话失败 text even though text or ops arrived, and its reply is listed as stopped.
  const rejectSession = (active: AiSession): void => {
    if (session !== active) return;
    active.controller.abort();
    session = null;
    const { renamed } = active;
    if (renamed !== null && host.requireMap(active.mode).title === renamed.to) {
      host.rename(renamed.from);
    }
    const text =
      active.mode === 'chat'
        ? chatNotice('invalid-output', false)
        : active.failureNotice('invalid-output', 0);
    const flags = placedFailure(active, 'invalid-output', text);
    if (flags.notice !== undefined) aiNoticeShown = flags.notice;
    host.setFlags({ generating: false, ...flags, ...settle(active, STOPPED) });
  };

  // Replaces the default title (metadata, not an undo step) and records it for rejectSession.
  const renameDefault = (active: AiSession, title: string): void => {
    if (host.requireMap(active.mode).title !== DEFAULT_TITLE) return;
    active.renamed = { from: DEFAULT_TITLE, to: title };
    host.rename(title);
  };

  // Before the first source op: Generate sets the root text and title; Grow and node-scope Import
  // expand a collapsed target. Both land inside the session's group. Chat prepares nothing.
  const prepare = (active: AiSession): void => {
    if (active.mode === 'generate') {
      const { rootId, topic } = active.input;
      sessionDispatch(active, { op: 'update_node', id: rootId, text: topic });
      renameDefault(active, topic);
    } else if (active.mode !== 'chat' && active.expandTarget) {
      sessionDispatch(active, { op: 'update_node', id: active.input.targetId, collapsed: false });
    }
  };

  // Chat, before every op: expand the op's destination parent when it is collapsed in the live
  // map, inside the group. Never an ancestor, another op's node or a missing node (the reducer
  // then rejects the op itself).
  const expandDestination = (active: AiSession, op: TreeOp): void => {
    if (active.mode !== 'chat') return;
    const destination = destinationOf(op);
    if (destination === null) return;
    if (findNode(host.requireMap(active.mode), destination)?.collapsed !== true) return;
    sessionDispatch(active, { op: 'update_node', id: destination, collapsed: false });
  };

  // Returns false when the reducer rejected the op and the session ended.
  const receive = (active: AiSession, op: TreeOp): boolean => {
    try {
      if (active.opsApplied === 0) prepare(active);
      expandDestination(active, op);
      sessionDispatch(active, op);
      const rootText = importRootText(active, op);
      if (rootText !== undefined) renameDefault(active, rootText);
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
      endSession(active, {}, FAILED);
      throw error;
    }
    if (error.code === 'ai-unavailable') {
      const flags = placedFailure(active, error.code, null, active.unavailableFlags);
      endSession(active, { aiUnavailable: true, ...flags }, FAILED);
      return;
    }
    const text = active.failureNotice(error.code, active.opsApplied, error.source);
    // Only a 生成中断 notice offers 撤销并重试: Generate kept its partial result as one undo step.
    if (active.mode === 'generate' && text?.startsWith(GENERATION_INTERRUPTED) === true) {
      const retry = { topic: active.input.topic, renamed: active.renamed };
      endSession(active, raisedNotice(text, 'error', UNDO_RETRY), FAILED, retry);
      return;
    }
    endSession(active, placedFailure(active, error.code, text), FAILED);
  };

  const completionFlags = (active: AiSession, truncated: boolean): AiSessionFlags => {
    if (active.mode === 'grow' && active.opsApplied === 0 && active.emptyNotice !== null) {
      return raisedNotice(active.emptyNotice, 'info');
    }
    if (truncated && active.mode !== 'chat') {
      return raisedNotice('AI 输出超出上限，超出的部分未加入导图', 'info');
    }
    return {};
  };

  // Returns false when the session is no longer active or has just ended. Text and changes
  // events act only in Chat; elsewhere they are ignored (the adapter rejects them outside Chat).
  const handleEvent = (active: AiSession, event: AiSourceEvent): boolean => {
    if (session !== active) return false;
    if (event.type === 'op') {
      if (active.mode === 'chat') active.arrived = true;
      return receive(active, event.op);
    }
    // Non-chat streams settle on iterator completion. Their done event is never a Chat result.
    if (event.type === 'done' || active.mode !== 'chat') return true;
    if (event.type === 'text') {
      active.reply += event.delta;
      active.arrived = true;
      host.setFlags({ chatPending: { message: active.input.message, reply: active.reply } });
      return true;
    }
    endSession(active, {}, { status: 'completed', changes: event.changes });
    return false;
  };

  // Every path acts only while `active` is still the session: after Stop, load or a newer
  // session, late events, returns and errors are ignored (leaving the loop runs the source's
  // return()).
  const runSession = async (active: AiSession, source: AiSource): Promise<void> => {
    // A done frame can precede Stop or a map switch. Publish only on normal completion.
    let truncated = false;
    try {
      for await (const event of openStream(active, source)) {
        if (!handleEvent(active, event)) return;
        if (event.type === 'done') truncated = event.truncated;
      }
    } catch (error) {
      if (session === active) failSession(active, error);
      return;
    }
    if (session !== active) return;
    endSession(active, completionFlags(active, truncated));
  };

  // The group opens before any state changes, so a group-open refusal leaves no lock behind.
  // `flags` joins the lock's publication (Chat: the pending turn and the emptied input).
  const start = (
    map: MindMap,
    active: AiSession,
    source: AiSource,
    flags: AiSessionFlags = {},
  ): Promise<void> => {
    host.getHistory().beginGroup(active.mode);
    session = active;
    // A notice no AI session raised is left as it is, level and action included.
    const shown = host.currentNotice();
    host.commit(map, {
      generating: true,
      ...(shown === aiNoticeShown ? NO_NOTICE : {}),
      ...flags,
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
          renamed: null,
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
          unavailableFlags: raisedNotice(growNotice('ai-unavailable', 0), 'error'),
          input,
          ...behavior,
          opsApplied: 0,
          renamed: null,
        },
        source,
      );
    },

    importText(
      map: MindMap,
      source: AiSource,
      input: ImportInput,
      expandTarget: boolean,
    ): Promise<void> {
      return start(
        map,
        {
          mode: 'import',
          controller: new AbortController(),
          failureNotice: importNotice,
          unavailableFlags: raisedNotice(importNotice('ai-unavailable', 0), 'error'),
          input,
          expandTarget,
          opsApplied: 0,
          renamed: null,
        },
        source,
      );
    },

    chat(map: MindMap, source: AiSource, input: ChatInput): Promise<void> {
      const active: ChatSession = {
        mode: 'chat',
        controller: new AbortController(),
        failureNotice: (code, _opsApplied, errorSource) =>
          chatNotice(code, active.arrived, errorSource),
        unavailableFlags: raisedNotice(chatNotice('ai-unavailable', false), 'error'),
        input,
        opsApplied: 0,
        renamed: null,
        reply: '',
        arrived: false,
      };
      // Sending clears the panel's failure notice in the publication that starts the turn.
      return start(map, active, source, {
        chatPending: { message: input.message, reply: '' },
        chatDraft: '',
        chatPanelNotice: null,
      });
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
