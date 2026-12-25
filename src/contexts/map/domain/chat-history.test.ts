import { describe, expectTypeOf, it } from 'vitest';
import type {
  ChatChanges,
  ChatEntry,
  ChatHistory,
  ChatSummaryMarker,
  ChatTurn,
  ChatTurnStatus,
} from './chat-history';
import type { MindMap } from './types';

// chat-history.ts is type-only; these assertions are checked by `pnpm typecheck` (tsc), not at runtime.
describe('chat history port', () => {
  it('ChatChanges counts added, updated, deleted and moved nodes', () => {
    expectTypeOf<ChatChanges>().toEqualTypeOf<{
      added: number;
      updated: number;
      deleted: number;
      moved: number;
    }>();
  });

  it('ChatTurnStatus is completed, stopped or failed', () => {
    expectTypeOf<ChatTurnStatus>().toEqualTypeOf<'completed' | 'stopped' | 'failed'>();
  });

  it('ChatTurn holds the user text, the reply, the change counts and the status', () => {
    expectTypeOf<ChatTurn>().toEqualTypeOf<{
      id: string;
      kind: 'turn';
      userText: string;
      assistantText: string;
      changes: ChatChanges;
      status: ChatTurnStatus;
      createdAt: string;
    }>();
  });

  it('ChatSummaryMarker carries only id, kind and createdAt, never summary text', () => {
    expectTypeOf<ChatSummaryMarker>().toEqualTypeOf<{
      id: string;
      kind: 'summary';
      createdAt: string;
    }>();
  });

  it('ChatEntry is a turn or a summary marker', () => {
    expectTypeOf<ChatEntry>().toEqualTypeOf<ChatTurn | ChatSummaryMarker>();
  });

  it('ChatHistory exposes list and clear keyed by the MindMap id', () => {
    expectTypeOf<keyof ChatHistory>().toEqualTypeOf<'list' | 'clear'>();
    expectTypeOf<ChatHistory['list']>().toEqualTypeOf<
      (mapId: MindMap['id'], before?: string) => Promise<{ entries: ChatEntry[]; hasMore: boolean }>
    >();
    expectTypeOf<ChatHistory['clear']>().toEqualTypeOf<(mapId: MindMap['id']) => Promise<void>>();
  });
});
