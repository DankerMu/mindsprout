import { expectTypeOf, it } from 'vitest';
import type { ChatTurnText } from './chat-turn';

it('defines a turn as its user text and its reply text', () => {
  expectTypeOf<ChatTurnText>().toEqualTypeOf<{ userText: string; assistantText: string }>();
});
