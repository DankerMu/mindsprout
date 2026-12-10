import { describe, expect, it } from 'vitest';
import { textBlock, toolUse } from '../../../../../tests/support/anthropic-sse';
import {
  attempt,
  call,
  counterIds,
  request,
  sequence,
} from '../../../../../tests/support/provider-transport';
import type { AiTask } from '../../application/provider';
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
const turn = (said: string) => [
  { type: 'message_start', message: { id: 'msg_text', type: 'message', role: 'assistant' } },
  ...textBlock(0, said),
  { type: 'content_block_start', index: 1, content_block: FALLBACK },
  { type: 'content_block_stop', index: 1 },
  ...toolUse(2, 'toolu_after', call('root', 'a')),
  { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: {} },
  { type: 'message_stop' },
];

// One `text` attempt over a single turn that says `said`, falls back, then calls the tool.
async function attemptOver(said: string, text: AiTask['text']) {
  const body = turn(said).map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  const wire = sequence([body.join('')], (answer) => new Response(answer));
  const provider = createAnthropicProvider({
    ...{ apiKey: 'fixture-credential-538', model: 'claude-fixture' },
    ...{ idFactory: counterIds('srv-'), fetch: wire.fetch },
  });
  const [task, signal] = request('回答');
  const result = await attempt(provider.streamEvents({ ...task, text }, signal));
  const events = result.emitted.filter((event) => event.type !== 'activity');
  return { events, error: result.error, sent: wire.sent.length };
}

describe('Claude adapter: fallback after reply text', () => {
  it.each(['stream', 'collect'] as const)(
    'a %s task ends with a transport error at a fallback after forwarded text',
    async (text) => {
      const result = await attemptOver('先说', text);

      expect(result.events).toStrictEqual([{ type: 'text', delta: '先说' }]);
      expect(result.error).toBeInstanceOf(ProviderTransportError);
      expect(result.sent).toBe(1);
    },
  );

  it('an empty text delta is no forwarded text, so the fallback hop continues', async () => {
    const result = await attemptOver('', 'collect');

    expect(result.events.map((event) => event.type)).toStrictEqual(['op']);
    expect(result.error).toBeUndefined();
    expect(result.sent).toBe(1);
  });
});
