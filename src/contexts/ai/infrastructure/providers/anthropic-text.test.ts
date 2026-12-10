import { describe, expect, it } from 'vitest';
import { textBlock, toolUse } from '../../../../../tests/support/anthropic-sse';
import {
  attempt,
  call,
  counterIds,
  request,
  sequence,
} from '../../../../../tests/support/provider-transport';
import { ProviderTransportError } from '../../domain/errors';
import { createAnthropicProvider } from './anthropic';

// Triage #538 Decision 1: forwarded text cannot be withdrawn, so a fallback block after it ends a
// text task's attempt. A Generate task never forwards text and keeps falling back ("drops thinking
// blocks before the last fallback block" in anthropic.test.ts).
const FALLBACK = {
  type: 'fallback',
  from: { model: 'claude-fixture' },
  to: { model: 'claude-fallback-fixture' },
  trigger: { type: 'refusal', category: null },
};
const TURN = [
  { type: 'message_start', message: { id: 'msg_text', type: 'message', role: 'assistant' } },
  ...textBlock(0, '先说'),
  { type: 'content_block_start', index: 1, content_block: FALLBACK },
  { type: 'content_block_stop', index: 1 },
  ...toolUse(2, 'toolu_after', call('root', 'a')),
  { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: {} },
  { type: 'message_stop' },
];

describe('Claude adapter: fallback after reply text', () => {
  it.each(['stream', 'collect'] as const)(
    'a %s task ends with a transport error at a fallback after forwarded text',
    async (text) => {
      const body = TURN.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      const wire = sequence([body.join('')], (answer) => new Response(answer));
      const provider = createAnthropicProvider({
        ...{ apiKey: 'fixture-credential-538', model: 'claude-fixture' },
        ...{ idFactory: counterIds('srv-'), fetch: wire.fetch },
      });
      const [task, signal] = request('回答');

      const result = await attempt(provider.streamEvents({ ...task, text }, signal));

      expect(result.emitted.filter((event) => event.type !== 'activity')).toStrictEqual([
        { type: 'text', delta: '先说' },
      ]);
      expect(result.error).toBeInstanceOf(ProviderTransportError);
      expect(wire.sent).toHaveLength(1);
    },
  );
});
