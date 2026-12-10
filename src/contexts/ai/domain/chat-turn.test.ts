import { expectTypeOf, it } from 'vitest';
import type { CalibrationPair, ChangeCounts, ChatHistoryItem, ChatTurnText } from './chat-turn';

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

it('defines a history item as a turn with its texts and counts, or a summary', () => {
  expectTypeOf<Extract<ChatHistoryItem, { kind: 'turn' }>>().toEqualTypeOf<
    { kind: 'turn' } & ChatTurnText & { changes: ChangeCounts }
  >();
  expectTypeOf<Extract<ChatHistoryItem, { kind: 'summary' }>>().toEqualTypeOf<{
    kind: 'summary';
  }>();
  expectTypeOf<ChatHistoryItem['kind']>().toEqualTypeOf<'turn' | 'summary'>();
});

it('defines a calibration pair as the reported input tokens and the estimate', () => {
  expectTypeOf<CalibrationPair>().toEqualTypeOf<{ inputTokens: number; estimatedTokens: number }>();
});
