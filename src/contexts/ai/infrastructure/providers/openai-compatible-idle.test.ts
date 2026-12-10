import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chatRequest,
  counterIds,
  ROOT_ID,
  sequence,
} from '../../../../../tests/support/provider-transport';
import { generate } from '../../application/generate';
import type { AiEvent } from '../../application/provider';
import { createOpenAICompatibleProvider } from './openai-compatible';

// ai-provider "Buffered turn restarts the idle limit": the OpenAI-compatible adapter buffers a
// turn's tool calls until the turn completes, so on a slow turn only each raw chunk's `activity`
// keeps the Chat idle limit from firing. The turn carries no text, which would restart it too.
const MODEL = 'fixture-model';
const ARGS = JSON.stringify({ parent: 'n1', children: [{ text: '慢慢来' }] });

function data(delta: object, finishReason: string | null = null): string {
  const choices = [{ index: 0, delta, finish_reason: finishReason }];
  const chunk = { id: 'chatcmpl-idle', object: 'chat.completion.chunk', model: MODEL, choices };
  return `data: ${JSON.stringify(chunk)}\n\n`;
}

const callDelta = (fn: object, head = {}) => ({
  tool_calls: [{ index: 0, ...head, function: fn }],
});

// One turn arriving 30 s apart over 200 s: the role, the call's name, its arguments in five
// fragments, then the natural finish. The op is yielded only after the last chunk.
const STEP = Math.ceil(ARGS.length / 5);
const fragments = Array.from({ length: 5 }, (_, i) => ARGS.slice(i * STEP, (i + 1) * STEP));
const PACED: readonly (readonly [atMs: number, sse: string])[] = [
  [0, data({ role: 'assistant' })],
  [
    30_000,
    data(callDelta({ name: 'add_children', arguments: '' }, { id: 'call_1', type: 'function' })),
  ],
  ...fragments.map(
    (fragment, i) => [60_000 + i * 30_000, data(callDelta({ arguments: fragment }))] as const,
  ),
  [200_000, `${data({}, 'stop')}data: [DONE]\n\n`],
];

function pacedResponse(): Response {
  let index = 0;
  let now = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = PACED[index];
      if (next === undefined) {
        controller.close();
        return;
      }
      const [at, sse] = next;
      await new Promise((resolve) => setTimeout(resolve, at - now));
      [now, index] = [at, index + 1];
      controller.enqueue(new TextEncoder().encode(sse));
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('OpenAI-compatible adapter: Chat idle limit', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // `total` overrides the real Chat task's limit for the negative control.
  async function timed(settleAt: number, limit?: 'total') {
    vi.useFakeTimers();
    const wire = sequence([pacedResponse()], (answer) => answer);
    const provider = createOpenAICompatibleProvider({
      ...{
        apiKey: 'fixture-credential-562',
        model: MODEL,
        baseURL: 'https://idle.example.test/v1',
      },
      ...{ idFactory: counterIds('srv-'), fetch: wire.fetch },
    });
    const [task, signal] = chatRequest('慢慢回答');
    const said: AiEvent[] = [];
    let outcome: unknown = 'pending';
    const events = generate(provider, limit === undefined ? task : { ...task, limit }, signal, {
      ...{ providerId: 'openai-compatible', model: MODEL, log: { info: vi.fn() } },
    });
    const running = (async () => {
      for await (const event of events) if (event.type === 'op') said.push(event);
    })().then(
      () => (outcome = 'done'),
      (error: unknown) => (outcome = error),
    );
    await vi.advanceTimersByTimeAsync(settleAt - 1);
    expect({ outcome, said }).toStrictEqual({ outcome: 'pending', said: [] });
    await vi.advanceTimersByTimeAsync(1);
    await running;
    expect(wire.sent).toHaveLength(1);
    return { outcome, said };
  }

  it('Buffered turn restarts the idle limit: chunks 30 s apart over 200 s end normally', async () => {
    const result = await timed(200_000);

    const op = {
      op: 'add_children',
      parentId: ROOT_ID,
      children: [{ id: 'srv-1', text: '慢慢来' }],
    };
    expect(result).toStrictEqual({ outcome: 'done', said: [{ type: 'op', op }] });
  });

  it('the same turn under a total limit times out at 120 s with no op', async () => {
    const result = await timed(120_000, 'total');

    expect(result.said).toStrictEqual([]);
    expect(result.outcome).toMatchObject({ code: 'timeout' });
  });
});
