import { expectTypeOf, it } from 'vitest';
import type { ChangeCounts, ChatTurnText } from './chat-turn';

it('defines a turn as its user text and its reply text', () => {
  expectTypeOf<ChatTurnText>().toEqualTypeOf<{ userText: string; assistantText: string }>();
});

it('defines change counts as added, updated, deleted and moved', () => {
  expectTypeOf<ChangeCounts>().toEqualTypeOf<{
    added: number;
    updated: number;
    deleted: number;
    moved: number;
  }>();
});
