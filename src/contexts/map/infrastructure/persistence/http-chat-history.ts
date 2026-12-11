import { z } from 'zod';
import type { ChatEntry, ChatHistory } from '../../domain/chat-history';
import { parseChatEntry } from '../../domain/parse-chat-entry';
import type { MindMap } from '../../domain/types';
import { mapPath, readJson, requireSuccess, sendBound } from './http-request';

const historySchema = z.object({ entries: z.array(z.unknown()) });

// Browser adapter of the ChatHistory port over /api/maps/{id}/chat. No request queue: the port
// has no ordering contract between list and clear.
export class HttpChatHistory implements ChatHistory {
  constructor(
    private readonly fetchHistory: typeof fetch = globalThis.fetch.bind(globalThis),
    private readonly binding?: string,
  ) {}

  async list(mapId: MindMap['id']): Promise<ChatEntry[]> {
    const path = `${mapPath(mapId, 'GET')}/chat`;
    const operation = `GET ${path}`;
    const response = await sendBound(this.fetchHistory, this.binding, path, { method: 'GET' });
    requireSuccess(response, operation);
    try {
      const { entries } = historySchema.parse(await readJson(response, operation));
      return entries.map(parseChatEntry);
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
