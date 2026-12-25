import type { MindMap } from './types';

// Chat history port of the map context (design D7). Type-only: adapters live outside domain/.

/** Node changes of one chat turn, as counted and streamed by the server. */
export interface ChatChanges {
  added: number;
  updated: number;
  deleted: number;
  moved: number;
}

export type ChatTurnStatus = 'completed' | 'stopped' | 'failed';

/** One user message and its streamed reply. `createdAt` is an ISO-8601 timestamp. */
export interface ChatTurn {
  id: string;
  kind: 'turn';
  userText: string;
  assistantText: string;
  changes: ChatChanges;
  status: ChatTurnStatus;
  createdAt: string;
}

/** Where a summary took over the model's view. Not a ChatTurn: the summary text never leaves the server. */
export interface ChatSummaryMarker {
  id: string;
  kind: 'summary';
  createdAt: string;
}

export type ChatEntry = ChatTurn | ChatSummaryMarker;

export interface ChatHistoryPage {
  entries: ChatEntry[];
  hasMore: boolean;
}

/**
 * Reads and clears the chat history of one MindMap of the signed-in user. `list` returns turns
 * and summary markers oldest first, strictly before the decimal entry id when given. `hasMore`
 * means an older turn exists. A map with no history returns an empty page. `clear` removes every
 * entry of the map and leaves the map itself unchanged; clearing an empty history succeeds.
 *
 * Error contract:
 * - `StorageUnauthorizedError` identifies an ended session; the editor shows the session-expiry
 *   notice without navigating.
 * - Any other failure, including a map the user does not own or that does not exist, rejects
 *   with the underlying error. `list` never resolves an empty page for a missing map.
 */
export interface ChatHistory {
  list(mapId: MindMap['id'], before?: string): Promise<ChatHistoryPage>;
  clear(mapId: MindMap['id']): Promise<void>;
}
