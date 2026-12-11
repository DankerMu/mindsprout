import type {
  ChatChanges,
  ChatSummaryMarker,
  ChatTurn,
  ChatTurnStatus,
} from '../../domain/chat-history';
import type { AiSource, ChatInput } from '../../domain/generate-source';
import type { MindMap, NodeId } from '../../domain/types';

// A listed entry of the panel. A turn settled locally without a `changes` event (stopped, failed)
// carries null counts instead of invented zeros; the stored history (10.6) assigns as is.
export type ChatPanelEntry =
  ChatSummaryMarker | (Omit<ChatTurn, 'changes'> & { readonly changes: ChatChanges | null });

// The turn of the running chat session: the message as sent and the reply received so far.
export interface ChatPending {
  readonly message: string;
  readonly reply: string;
}

export interface ChatFlags {
  readonly chatEntries?: readonly ChatPanelEntry[];
  readonly chatPending?: ChatPending | null;
  readonly chatDraft?: string;
}

// How a chat session ended: `completed` only on the changes event, with its counts.
export interface ChatOutcome {
  readonly status: ChatTurnStatus;
  readonly changes: ChatChanges | null;
}

// The chat session's own view of its turn; `arrived` once any text or op was received.
export interface ChatSettling {
  readonly message: string;
  readonly reply: string;
  readonly arrived: boolean;
}

interface ChatHost {
  requireMap(action: string): MindMap;
  source(): AiSource | undefined;
  requireNotGenerating(action: string): void;
  requireIdle(action: string): void;
  refuse(code: 'no-source' | 'blank-message', message: string): never;
  draft(): string;
  selection(): readonly NodeId[];
  start(map: MindMap, source: AiSource, input: ChatInput): Promise<void>;
}

const ACTION = 'sendChat';

// Settles the pending turn when the session ends (design D11). A completed turn is always listed;
// otherwise a turn with anything received is listed with its status and no counts, and a turn with
// nothing received is dropped and its message goes back to the input. `entry` is called only when
// an entry is listed, so an entry id is never spent on a dropped turn.
export function settleChat(
  entries: readonly ChatPanelEntry[],
  turn: ChatSettling,
  outcome: ChatOutcome,
  entry: () => { id: string; createdAt: string },
): ChatFlags {
  if (outcome.status !== 'completed' && !turn.arrived) {
    return { chatPending: null, chatDraft: turn.message };
  }
  const listed: ChatPanelEntry = {
    ...entry(),
    kind: 'turn',
    userText: turn.message,
    assistantText: turn.reply,
    changes: outcome.changes,
    status: outcome.status,
  };
  return { chatPending: null, chatEntries: [...entries, listed] };
}

// Ordered chat admission and input construction (design D11). ai-session owns the token, group,
// lock, stream, expansion and end paths; this module supplies the message and the selection taken
// at send time. The draft is sent as typed: only its blankness is decided on the trimmed text.
export function createChat(host: ChatHost) {
  return (): Promise<void> => {
    const map = host.requireMap(ACTION);
    const source = host.source();
    if (source === undefined) host.refuse('no-source', `${ACTION} needs a generate source`);
    host.requireNotGenerating(ACTION);
    host.requireIdle(ACTION);
    const message = host.draft();
    if (message.trim() === '') host.refuse('blank-message', `${ACTION} needs a non-blank message`);

    return host.start(map, source, {
      mapId: map.id,
      message,
      title: map.title,
      roots: map.roots,
      selectedIds: host.selection(),
    });
  };
}
