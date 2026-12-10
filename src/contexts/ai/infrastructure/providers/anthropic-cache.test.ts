import { describe, expect, it } from 'vitest';
import { toolUse } from '../../../../../tests/support/anthropic-sse';
import { cachedUser } from '../../../../../tests/support/provider-contract';
import {
  attempt,
  call,
  collectOps,
  counterIds,
  importRequest,
  request,
  sentAt,
  sequence,
} from '../../../../../tests/support/provider-transport';
import type { AiTask } from '../../application/provider';
import { GENERATE_SYSTEM_PROMPT } from '../../application/generate-prompt';
import { IMPORT_SYSTEM_PROMPTS } from '../../application/import-prompt';
import { createAnthropicProvider } from './anthropic';

// The Claude cache breakpoints (TECH §5.2, ai-provider "A task carries its tools and prior
// messages"): the system block and the first user message carry one each, on every turn of an
// attempt; a continuation's tool_result message carries none.
const TOPIC = '学习 TypeScript';
const SYSTEM = [
  { type: 'text', text: GENERATE_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
];

// One turn holding a single tool call, ending with `stopReason`.
function turn(id: string, input: unknown, stopReason: 'tool_use' | 'end_turn'): string {
  const events = [
    { type: 'message_start', message: { id: 'msg_cache', type: 'message', role: 'assistant' } },
    ...toolUse(0, id, input),
    { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: {} },
    { type: 'message_stop' },
  ];
  return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}
// A two-turn attempt: the root call asks for a continuation, the second turn ends naturally.
const TWO_TURNS = [
  turn('toolu_root', call('root', 'a', 'b'), 'tool_use'),
  turn('toolu_a', call('a', 'a1'), 'end_turn'),
];

function wireOver(replies: readonly string[]) {
  const wire = sequence(replies, (answer) => new Response(answer));
  const provider = createAnthropicProvider({
    ...{ apiKey: 'fixture-credential-541', model: 'claude-fixture' },
    ...{ idFactory: counterIds('srv-'), fetch: wire.fetch },
  });
  return { provider, sent: wire.sent };
}

async function twoTurnsOf(messages?: AiTask['messages']) {
  const { provider, sent } = wireOver(TWO_TURNS);
  const [base, signal] = request(TOPIC);
  const task = messages === undefined ? base : { ...base, messages };
  const result = await attempt(collectOps(provider, [task, signal]));
  expect(result.error).toBeUndefined();
  expect(sent).toHaveLength(2);
  return sent;
}

// The request text holds `"cache_control"` once per breakpoint.
const breakpointsIn = (text: string) => text.split('"cache_control"').length - 1;

describe('Claude adapter: cache breakpoints', () => {
  it('keeps the system breakpoint and marks the first user message on both turns of a two-turn task', async () => {
    const sent = await twoTurnsOf();

    for (const { body, text } of sent) {
      expect(body.system).toStrictEqual(SYSTEM);
      expect((body.messages as unknown[])[0]).toStrictEqual(cachedUser(TOPIC));
      expect(breakpointsIn(text)).toBe(2);
    }
    const continuation = (sentAt(sent, 2).body.messages as unknown[]).at(-1);
    expect(continuation).toStrictEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_root', content: 'ok' }],
    });
  });

  it.each([
    {
      opening: 'a user message',
      messages: [
        { role: 'user', text: '先前提问甲' },
        { role: 'assistant', text: '先前回答乙' },
        { role: 'user', text: '先前提问丙' },
      ],
      expected: [
        cachedUser('先前提问甲'),
        { role: 'assistant', content: '先前回答乙' },
        { role: 'user', content: '先前提问丙' },
        { role: 'user', content: TOPIC },
      ],
    },
    {
      opening: 'an assistant message',
      messages: [
        { role: 'assistant', text: '先前回答乙' },
        { role: 'user', text: '先前提问丙' },
      ],
      expected: [
        { role: 'assistant', content: '先前回答乙' },
        cachedUser('先前提问丙'),
        { role: 'user', content: TOPIC },
      ],
    },
  ] as const)(
    'with prior messages opening with $opening, marks only the first user message on both turns',
    async ({ messages, expected }) => {
      const sent = await twoTurnsOf(messages);

      for (const { body, text } of sent) {
        expect(body.system).toStrictEqual(SYSTEM);
        expect((body.messages as unknown[]).slice(0, expected.length)).toStrictEqual(expected);
        expect(breakpointsIn(text)).toBe(2);
      }
    },
  );

  it.each(['map', 'node'] as const)(
    'Claude cache breakpoint: the second turn of a %s-scope Import attempt marks the first user message',
    async (scope) => {
      const { provider, sent } = wireOver(TWO_TURNS);
      const [task, signal] = importRequest(scope, '读书笔记');

      const result = await attempt(collectOps(provider, [task, signal]));

      expect(result.error).toBeUndefined();
      expect(sent).toHaveLength(2);
      const { body, text } = sentAt(sent, 2);
      expect(body.system).toStrictEqual([
        { type: 'text', text: IMPORT_SYSTEM_PROMPTS[scope], cache_control: { type: 'ephemeral' } },
      ]);
      expect((body.messages as unknown[])[0]).toStrictEqual(cachedUser(task.user));
      expect(breakpointsIn(text)).toBe(2);
    },
  );

  it('starts every attempt from the topic alone', async () => {
    const { provider, sent } = wireOver([...TWO_TURNS, ...TWO_TURNS]);

    const one = await attempt(collectOps(provider, request(TOPIC)));
    const two = await attempt(collectOps(provider, request(TOPIC)));

    expect(one.emitted).toHaveLength(2);
    expect(two.emitted).toHaveLength(2);
    expect(sentAt(sent, 3).body.messages).toStrictEqual([cachedUser(TOPIC)]);
  });
});
