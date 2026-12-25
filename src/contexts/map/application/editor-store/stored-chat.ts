import type { ChatHistory, ChatHistoryPage } from '../../domain/chat-history';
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
  readonly chatHasMore: boolean;
  readonly chatOlderStatus: 'idle' | 'loading' | 'failed';
  readonly chatClearing: boolean;
  readonly chatHistoryNotice: string | null;
}

export const STORED_CHAT_RESET: StoredChatSlice = Object.freeze({
  chatHistoryStatus: 'idle',
  chatHasMore: false,
  chatOlderStatus: 'idle',
  chatClearing: false,
  chatHistoryNotice: null,
});

interface StoredChatView extends StoredChatSlice {
  readonly map: MindMap | null;
  readonly chatOpen: boolean;
  readonly chatEntries: readonly ChatPanelEntry[];
  readonly chatPending: ChatPending | null;
}

interface StoredChatFlags extends Partial<StoredChatSlice>, Partial<NoticeSlice> {
  readonly chatOpen?: boolean;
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

// Only turns appended after the old tail settled locally. An older page prepended during a
// clear belongs to the cleared history, even though it was absent when the clear started.
function settledSince(
  entries: readonly ChatPanelEntry[],
  before: readonly ChatPanelEntry[],
): ChatPanelEntry[] {
  const tail = before.at(-1);
  return tail === undefined ? [...entries] : entries.slice(entries.lastIndexOf(tail) + 1);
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
  // Closing cancels older pages without discarding a first read or a pending clear.
  let olderToken = {};

  const loaded =
    (current: object, before: readonly ChatPanelEntry[]) =>
    ({ entries, hasMore }: ChatHistoryPage) => {
      if (current !== token) return;
      host.set({
        chatEntries: [...entries, ...settledSince(host.state().chatEntries, before)],
        chatHasMore: hasMore,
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
    olderToken = {};
    host.set({
      chatEntries: settledSince(host.state().chatEntries, before),
      chatHasMore: false,
      chatOlderStatus: 'idle',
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

  // Only a first read or clear in flight is busy. An older page may overlap a clear.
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

    readOlder: (): void => {
      const state = host.state();
      const { port } = host;
      const oldest = state.chatEntries[0];
      if (
        !state.chatOpen ||
        !state.chatHasMore ||
        state.chatOlderStatus === 'loading' ||
        state.chatPending !== null ||
        state.chatClearing ||
        !state.map ||
        !port ||
        !oldest
      )
        return;
      const current = olderToken;
      host.set({ chatOlderStatus: 'loading' });
      void port.list(state.map.id, oldest.id).then(
        ({ entries, hasMore }) => {
          if (current !== olderToken) return;
          host.set({
            chatEntries: [...entries, ...host.state().chatEntries],
            chatHasMore: hasMore,
            chatOlderStatus: 'idle',
          });
        },
        (error: unknown) => {
          if (current !== olderToken) return;
          host.set(
            error instanceof StorageUnauthorizedError
              ? { chatOlderStatus: 'idle', ...SESSION_EXPIRED_NOTICE }
              : { chatOlderStatus: 'failed' },
          );
        },
      );
    },

    close(): void {
      olderToken = {};
      host.set({ chatOpen: false, chatOlderStatus: 'idle' });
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
      olderToken = {};
    },
  };
}
