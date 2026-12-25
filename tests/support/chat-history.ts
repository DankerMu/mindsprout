import type {
  ChatEntry,
  ChatHistory,
  ChatHistoryPage,
} from '../../src/contexts/map/domain/chat-history';

// ChatHistory fake for the editor store's history tests (#581 triage Revision 1 item 7): records
// every list and clear call with its map id, in call order, and keeps each one pending until the
// test settles it through the returned handle.

export interface HeldCall<T> {
  readonly mapId: string;
  resolve(value: T): void;
  reject(error: Error): void;
}

interface ListCall extends HeldCall<ChatEntry[]> {
  readonly before: string | undefined;
  resolve(entries: ChatEntry[], hasMore?: boolean): void;
}

function nth<T>(calls: readonly T[], index: number, name: string): T {
  const call = calls[index];
  if (call === undefined) throw new Error(`expected ${name} call #${String(index)}`);
  return call;
}

export class FakeChatHistory implements ChatHistory {
  readonly lists: ListCall[] = [];
  readonly clears: HeldCall<void>[] = [];

  list(mapId: string, before?: string): Promise<ChatHistoryPage> {
    return new Promise((resolve, reject) => {
      this.lists.push({
        mapId,
        before,
        reject,
        resolve(entries, hasMore = false) {
          resolve({ entries, hasMore });
        },
      });
    });
  }

  clear(mapId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.clears.push({ mapId, resolve, reject });
    });
  }

  listCall(index: number): ListCall {
    return nth(this.lists, index, 'list');
  }

  clearCall(index: number): HeldCall<void> {
    return nth(this.clears, index, 'clear');
  }
}
