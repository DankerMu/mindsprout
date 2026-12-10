import { describe, expect, it } from 'vitest';
import { toolUse } from '../../../../../tests/support/anthropic-sse';
import {
  call,
  counterIds,
  request,
  sequence,
} from '../../../../../tests/support/provider-transport';
import type { AiEvent } from '../../application/provider';
import { createAnthropicProvider } from './anthropic';

// Usage and activity of the Claude adapter (design D3, ai-provider "Claude usage includes cached
// input"). Hand-authored Messages SSE: message_start carries the turn's input usage; the
// message_delta usage is cumulative and carries a decoy input count the adapter must ignore.

const SSE_INIT = { status: 200, headers: { 'content-type': 'text/event-stream' } };

function messageStart(usage: object | undefined) {
  const message = { id: 'msg_usage', type: 'message', role: 'assistant', model: 'claude-fixture' };
  return {
    type: 'message_start',
    message: {
      ...message,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      ...(usage === undefined ? {} : { usage }),
    },
  };
}

// Seven SSE events: message_start, one tool_use block (start, two deltas, stop), message_delta
// with a decoy input count, message_stop.
function turn(usage: object | undefined): string {
  const events = [
    messageStart(usage),
    ...toolUse(0, 'toolu_usage', call('root', 'a')),
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { input_tokens: 7777, output_tokens: 42 },
    },
    { type: 'message_stop' },
  ];
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}

async function eventsOf(reply: string): Promise<(AiEvent | 'op')[]> {
  const wire = sequence([reply], (answer) => new Response(answer, SSE_INIT));
  const provider = createAnthropicProvider({
    apiKey: 'fixture-credential-539',
    model: 'claude-fixture',
    idFactory: counterIds('srv-'),
    fetch: wire.fetch,
  });
  const out: (AiEvent | 'op')[] = [];
  for await (const event of provider.streamEvents(...request('用量'))) {
    out.push(event.type === 'op' ? 'op' : event);
  }
  return out;
}

const ACTIVITY = { type: 'activity' };

describe('Claude adapter: usage and activity', () => {
  it('reports input plus cache-creation plus cache-read tokens once, at message_start', async () => {
    const usage = {
      input_tokens: 100,
      cache_creation_input_tokens: 50,
      cache_read_input_tokens: 900,
      output_tokens: 1,
    };

    const events = await eventsOf(turn(usage));

    expect(events).toStrictEqual([
      ACTIVITY,
      { type: 'usage', inputTokens: 1050 },
      ...[ACTIVITY, ACTIVITY, ACTIVITY, ACTIVITY],
      'op',
      ACTIVITY,
      ACTIVITY,
    ]);
  });

  it.each([
    ['a message_start without usage', undefined],
    ['usage without input_tokens', { cache_read_input_tokens: 900, output_tokens: 1 }],
    ['zero input tokens', { input_tokens: 0, cache_read_input_tokens: null, output_tokens: 1 }],
  ])('emits no usage for %s and one activity per event', async (_, usage) => {
    const events = await eventsOf(turn(usage));

    expect(events).toStrictEqual([...Array<object>(5).fill(ACTIVITY), 'op', ACTIVITY, ACTIVITY]);
  });
});
