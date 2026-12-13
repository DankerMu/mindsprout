import type { ChatEntry, ChatHistory } from '../../domain/chat-history';
import { StorageUnauthorizedError } from '../../domain/errors';
import type { MindMap } from '../../domain/types';
import type { ChatPanelEntry, ChatPending } from './chat';
import { CHAT_CLEAR_FAILED, CHAT_LOAD_FAILED } from './chat-notice';
import { SESSION_EXPIRED_NOTICE, type NoticeSlice } from './notice';

type ChatHistoryStatus = 'idle' | 'loading' | 'loaded' | 'failed';

// The stored history of the loaded map in the chat panel (design D11). `idle` until the first
// read (again after a 401), `failed` until the next opening reads again. The panel shows
// chatHistoryNotice itself; the session-expiry notice goes to the editor's notice.
export interface StoredChatSlice {
  readonly chatHistoryStatus: ChatHistoryStatus;
  readonly chatClearing: boolean;
  readonly chatHistoryNotice: string | null;
}

export const STORED_CHAT_RESET: StoredChatSlice = Object.freeze({
  chatHistoryStatus: 'idle',
  chatClearing: false,
  chatHistoryNotice: null,
});

interface StoredChatView extends StoredChatSlice {
  readonly map: MindMap | null;
  readonly chatEntries: readonly ChatPanelEntry[];
  readonly chatPending: ChatPending | null;
}

interface StoredChatFlags extends Partial<StoredChatSlice>, Partial<NoticeSlice> {
  readonly chatEntries?: readonly ChatPanelEntry[];
}

interface StoredChatHost {
  readonly port: ChatHistory | undefined;
  state(): StoredChatView;
  set(flags: StoredChatFlags): void;
  requireMap(action: string): MindMap;
  requireNotGenerating(action: string): void;
  refuse(code: 'no-source' | 'history-busy', message: string): never;
}

const ACTION = 'clearChat';

// Entries listed after `before` was taken: the turns this visit settled while the port call ran.
function settledSince(
  entries: readonly ChatPanelEntry[],
  before: readonly ChatPanelEntry[],
): ChatPanelEntry[] {
  return entries.filter((entry) => !before.includes(entry));
}

// A read starts on an opening of a loaded map whose history is unread or failed, never while a chat
// session runs (reopening during a session reads nothing) or a clear runs. Grow and the other
// sessions do not stop a first read.
function readable({ chatHistoryStatus, chatPending, chatClearing }: StoredChatView): boolean {
  const unread = chatHistoryStatus === 'idle' || chatHistoryStatus === 'failed';
  return unread && chatPending === null && !chatClearing;
}

// Loading and clearing the stored history through the ChatHistory port (#581). The token is an
// object replaced by forget() on every map load: a late result of the previous map compares
// unequal and is dropped without a trace. Every outcome is handled, so no returned promise rejects.
export function createStoredChat(host: StoredChatHost) {
  let token = {};

  const loaded = (current: object, before: readonly ChatPanelEntry[]) => (entries: ChatEntry[]) => {
    if (current !== token) return;
    host.set({
      chatEntries: [...entries, ...settledSince(host.state().chatEntries, before)],
      chatHistoryStatus: 'loaded',
      chatHistoryNotice: null,
    });
  };

  const loadFailed = (current: object) => (error: unknown) => {
    if (current !== token) return;
    host.set(
      error instanceof StorageUnauthorizedError
        ? { chatHistoryStatus: 'idle', chatHistoryNotice: null, ...SESSION_EXPIRED_NOTICE }
        : { chatHistoryStatus: 'failed', chatHistoryNotice: CHAT_LOAD_FAILED },
    );
  };

  const cleared = (current: object, before: readonly ChatPanelEntry[]) => () => {
    if (current !== token) return;
    host.set({
      chatEntries: settledSince(host.state().chatEntries, before),
      chatHistoryStatus: 'loaded',
      chatClearing: false,
    });
  };

  const clearFailed = (current: object) => (error: unknown) => {
    if (current !== token) return;
    host.set(
      error instanceof StorageUnauthorizedError
        ? { chatClearing: false, ...SESSION_EXPIRED_NOTICE }
        : { chatClearing: false, chatHistoryNotice: CHAT_CLEAR_FAILED },
    );
  };

  // Refusals of clear, in order; none of them changes state. A read or clear in flight is busy.
  const admitClear = (): { map: MindMap; port: ChatHistory } => {
    const map = host.requireMap(ACTION);
    host.requireNotGenerating(ACTION);
    const { port } = host;
    if (port === undefined) host.refuse('no-source', `${ACTION} needs a chat history`);
    const { chatHistoryStatus, chatClearing } = host.state();
    if (chatHistoryStatus === 'loading' || chatClearing) {
      host.refuse('history-busy', `${ACTION} while the history is read or cleared`);
    }
    return { map, port };
  };

  return {
    // Called on every opening of the panel; reads only when readable().
    read(): void {
      const state = host.state();
      const { port } = host;
      if (state.map === null || port === undefined || !readable(state)) return;
      const current = token;
      host.set({ chatHistoryStatus: 'loading' });
      void port.list(state.map.id).then(loaded(current, state.chatEntries), loadFailed(current));
    },

    // A success empties the list but keeps turns settled meanwhile, and counts as a read.
    clear(): Promise<void> {
      const { map, port } = admitClear();
      const current = token;
      const before = host.state().chatEntries;
      host.set({ chatClearing: true, chatHistoryNotice: null });
      return port.clear(map.id).then(cleared(current, before), clearFailed(current));
    },

    forget(): void {
      token = {};
    },
  };
}
