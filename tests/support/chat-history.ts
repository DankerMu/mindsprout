import type { ChatEntry, ChatHistory } from '../../src/contexts/map/domain/chat-history';

// ChatHistory fake for the editor store's history tests (#581 triage Revision 1 item 7): records
// every list and clear call with its map id, in call order, and keeps each one pending until the
// test settles it through the returned handle.

export interface HeldCall<T> {
  readonly mapId: string;
  resolve(value: T): void;
  reject(error: Error): void;
}

function hold<T>(calls: HeldCall<T>[], mapId: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    calls.push({ mapId, resolve, reject });
  });
}

function nth<T>(calls: readonly HeldCall<T>[], index: number, name: string): HeldCall<T> {
  const call = calls[index];
  if (call === undefined) throw new Error(`expected ${name} call #${String(index)}`);
  return call;
}

export class FakeChatHistory implements ChatHistory {
  readonly lists: HeldCall<ChatEntry[]>[] = [];
  readonly clears: HeldCall<void>[] = [];

  list(mapId: string): Promise<ChatEntry[]> {
    return hold(this.lists, mapId);
  }

  clear(mapId: string): Promise<void> {
    return hold(this.clears, mapId);
  }

  listCall(index: number): HeldCall<ChatEntry[]> {
    return nth(this.lists, index, 'list');
  }

  clearCall(index: number): HeldCall<void> {
    return nth(this.clears, index, 'clear');
  }
}
