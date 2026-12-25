import { z } from 'zod';
import type { ChatEntry, ChatHistory, ChatHistoryPage } from '../../domain/chat-history';
import { parseChatEntry } from '../../domain/parse-chat-entry';
import type { MindMap } from '../../domain/types';
import { mapPath, readJson, requireSuccess, sendBound } from './http-request';

const historySchema = z.strictObject({ entries: z.array(z.unknown()), hasMore: z.boolean() });
const decimalId = /^\d+$/;

// Browser adapter of the ChatHistory port over /api/maps/{id}/chat. No request queue: the port
// has no ordering contract between list and clear.
export class HttpChatHistory implements ChatHistory {
  constructor(
    private readonly fetchHistory: typeof fetch = globalThis.fetch.bind(globalThis),
    private readonly binding?: string,
  ) {}

  async list(mapId: MindMap['id'], before?: string): Promise<ChatHistoryPage> {
    if (before !== undefined) {
      if (!decimalId.test(before)) throw new Error('Invalid history cursor');
      return this.readPage(mapId, before);
    }
    // Keep the panel's whole-history contract until it can request older pages.
    const pages: ChatEntry[][] = [];
    for (;;) {
      const { entries, hasMore } = await this.readPage(mapId, before);
      // Another tab may have cleared the history after hasMore promised an older turn.
      if (pages.length > 0 && !entries.some((entry) => entry.kind === 'turn')) {
        throw new Error('Missing older turn');
      }
      pages.push(entries);
      if (!hasMore) return { entries: pages.reverse().flat(), hasMore };
      before = entries[0]?.id;
    }
  }

  private async readPage(mapId: MindMap['id'], before?: string) {
    const query = before === undefined ? '' : '?before=' + before;
    const path = `${mapPath(mapId, 'GET')}/chat${query}`;
    const operation = `GET ${path}`;
    const response = await sendBound(this.fetchHistory, this.binding, path, { method: 'GET' });
    requireSuccess(response, operation);
    try {
      const page = historySchema.parse(await readJson(response, operation));
      const entries = page.entries.map(parseChatEntry);
      if (page.hasMore && !entries.length) throw new Error('Missing history cursor');
      // Require strict progress even across summary markers and ids beyond Number precision.
      let previous = -1n;
      for (const { id } of entries) {
        if (!decimalId.test(id) || BigInt(id) <= previous) throw new Error('Invalid history order');
        previous = BigInt(id);
      }
      if (before !== undefined && previous >= BigInt(before))
        throw new Error('Overlapping history');
      return { entries, hasMore: page.hasMore };
    } catch (cause) {
      throw new Error(
        `${operation} returned an unreadable history (HTTP ${String(response.status)})`,
        { cause },
      );
    }
  }

  async clear(mapId: MindMap['id']): Promise<void> {
    const path = `${mapPath(mapId, 'DELETE')}/chat`;
    const response = await sendBound(this.fetchHistory, this.binding, path, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    requireSuccess(response, `DELETE ${path}`);
  }
}
