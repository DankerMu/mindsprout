import { inspect } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import type { TreeOp } from '../../src/contexts/ai/acl/map';
import { CHAT_SYSTEM_PROMPT } from '../../src/contexts/ai/application/chat-prompt';
import { generate } from '../../src/contexts/ai/application/generate';
import type { AiEvent, AiTask } from '../../src/contexts/ai/application/provider';
import {
  attempt,
  type CanonicalTurn,
  chatRequest,
  type ProviderHarness,
  ROOT_ID,
} from './provider-transport';

// The Chat block of the shared Provider contract (ai-provider "Every adapter honours the same
// provider contract", "A task carries its tools and prior messages", "A text task may answer in
// words only", "Chat turns are bounded"). It runs the real chatTask over CHAT_ROOTS (n1 the
// primary root, n2 节点甲, n3 节点乙, n4 节点丙, n5 floating); provider-contract.ts spreads its
// scenarios in and calls it, passing its own wire check in, so this file never imports it.

export type ChatScenarioName =
  | 'chat-all'
  | 'chat-endless'
  | 'chat-unoffered'
  | 'chat-text-only'
  | 'chat-empty'
  | 'chat-hidden-note';

const MESSAGE = '私密问题';
const PRIOR_MESSAGES = [
  { role: 'user', text: '先前提问' },
  { role: 'assistant', text: '私密回答' },
  { role: 'user', text: '再次提问' },
  { role: 'assistant', text: '再次回答' },
] as const;
const CHAT_TOOLS = ['add_children', 'update_node', 'delete_node', 'move_node'];

function addUnderRoot(text: string): Exclude<CanonicalTurn, 'stall'> {
  return {
    names: ['add_children'],
    calls: [{ parent: 'n1', children: [{ text }] }],
    end: 'tool-use',
  };
}

// Each scenario ends with a valid turn past its expected stop, so an adapter that overruns shows
// an extra event and request. A turn whose attempt must be retried carries no text.
export const CHAT_SCENARIOS: Record<ChatScenarioName, readonly CanonicalTurn[]> = {
  // Reply text, then one call to each tool: a new child of n2 under a temporary id, a rename of
  // n4, a delete of n3 and a move of the new child to the front of n1.
  'chat-all': [
    {
      texts: ['好的', '，马上改'],
      names: CHAT_TOOLS,
      calls: [
        { parent: 'n2', children: [{ id: 't1', text: '新子节点' }] },
        { node: 'n4', text: '改名' },
        { node: 'n3' },
        { node: 't1', parent: 'n1', index: 0 },
      ],
      end: 'tool-use',
    },
    { texts: ['完成了'], calls: [], end: 'natural' },
    addUnderRoot('越界'),
  ],
  // Nine tool-use turns of text and a call: only the 8-turn limit stops it.
  'chat-endless': Array.from({ length: 9 }, (_, i): CanonicalTurn => {
    return { ...addUnderRoot(`子 ${String(i + 1)}`), texts: [`第 ${String(i + 1)} 轮`] };
  }),
  'chat-unoffered': [
    { names: ['set_title'], calls: [{ text: '新标题' }], end: 'tool-use' },
    { ...addUnderRoot('补上'), texts: ['重试成功'], end: 'natural' },
  ],
  'chat-text-only': [{ texts: ['只回答文字'], calls: [], end: 'natural' }, addUnderRoot('越界')],
  'chat-empty': [
    { calls: [], end: 'natural' },
    { calls: [], end: 'natural' },
    addUnderRoot('越界'),
  ],
  // n2's note is hidden when nothing is selected: changing it is invalid output on both attempts.
  'chat-hidden-note': [
    { names: ['update_node'], calls: [{ node: 'n2', note: '新备注' }], end: 'natural' },
    { names: ['update_node'], calls: [{ node: 'n2', note: '新备注' }], end: 'natural' },
    addUnderRoot('越界'),
  ],
};

const text = (delta: string): AiEvent => ({ type: 'text', delta });
const op = (treeOp: TreeOp): AiEvent => ({ type: 'op', op: treeOp });

// The text and op events of chat-all with the harness's `srv-` ids, the same for every adapter.
const CHAT_ALL_SAID: AiEvent[] = [
  text('好的'),
  text('，马上改'),
  op({ op: 'add_children', parentId: 'chat-a', children: [{ id: 'srv-1', text: '新子节点' }] }),
  op({ op: 'update_node', id: 'chat-c', text: '改名' }),
  op({ op: 'delete_node', id: 'chat-b' }),
  op({ op: 'move_node', id: 'srv-1', newParentId: ROOT_ID, index: 0 }),
  text('完成了'),
];

// Drains an attempt, keeping only its text and op events.
async function said(events: AsyncIterable<AiEvent>) {
  const { emitted, error } = await attempt(events);
  return { said: emitted.filter((event) => event.type === 'text' || event.type === 'op'), error };
}

type Wire = ProviderHarness['wire'];

type Body = Record<string, unknown>;
const messagesOf = (body: Body) => body.messages as { role: string; content: unknown }[];

// One request of a real adapter: the four Chat tools, the Chat instruction, the message, the
// outline and each prior message exactly once, the opening messages of the first request, and on
// Claude effort `medium`.
function expectChatRequest(body: Body, claude: boolean, opening: readonly unknown[]): void {
  const tools = body.tools as { name?: string; function?: { name: string } }[];
  expect(tools.map((tool) => tool.name ?? tool.function?.name)).toStrictEqual(CHAT_TOOLS);
  const messages = messagesOf(body);
  const system = claude ? (body.system as { text: string }[])[0]?.text : messages[0]?.content;
  expect(system).toBe(CHAT_SYSTEM_PROMPT);
  for (const once of [MESSAGE, '节点甲', ...PRIOR_MESSAGES.map((prior) => prior.text)]) {
    expect(JSON.stringify(body).split(once)).toHaveLength(2);
  }
  expect(messages.slice(0, opening.length)).toStrictEqual(opening);
  if (claude) expect(body.output_config).toStrictEqual({ effort: 'medium' });
}

// Every request of a real adapter opens with the prior messages in order, then the user turn
// holding the message and the outline; they appear nowhere else.
function expectChatWire(wire: Wire): void {
  if (wire === 'script') return;
  const claude = wire.protocol === 'claude';
  const head = claude ? 0 : 1;
  const opening = messagesOf(wire.sent[0]?.body ?? {}).slice(0, head + 5);
  expect(opening.slice(head).map((message) => message.role)).toStrictEqual([
    ...PRIOR_MESSAGES.map((prior) => prior.role),
    'user',
  ]);
  const user = JSON.stringify(opening[head + 4]);
  for (const part of [MESSAGE, '节点甲', '0 [n1] 契约根']) expect(user).toContain(part);
  for (const { body } of wire.sent) expectChatRequest(body, claude, opening);
}

function chatInput() {
  return chatRequest(MESSAGE, { messages: PRIOR_MESSAGES });
}

export function describeChatContract(
  name: string,
  makeHarness: (scenario: ChatScenarioName) => ProviderHarness,
  expectTaskWire: (wire: Wire, task: AiTask) => void,
): void {
  const options = (log = { info: vi.fn() }) => ({ providerId: name, model: 'fixture', log });
  async function generated(scenario: ChatScenarioName, input = chatInput()) {
    const harness = makeHarness(scenario);
    return { harness, ...(await said(generate(harness.provider, ...input, options()))) };
  }

  describe(`${name} satisfies the Chat Provider contract`, () => {
    it('Same Chat contract: text in arrival order, one op per tool, after the prior messages', async () => {
      const harness = makeHarness('chat-all');
      const input = chatInput();

      const result = await said(harness.provider.streamEvents(...input));

      expect(result).toStrictEqual({ said: CHAT_ALL_SAID, error: undefined });
      expect(harness.turnsRequested()).toBe(2);
      expectTaskWire(harness.wire, input[0]);
      expectChatWire(harness.wire);
    });

    it('Chat turn limit: no ninth turn, the 8 texts and 8 ops kept', async () => {
      const harness = makeHarness('chat-endless');

      const result = await said(harness.provider.streamEvents(...chatInput()));

      expect(result.error).toBeUndefined();
      expect(result.said.map((event) => event.type)).toStrictEqual(
        Array.from({ length: 8 }, () => ['text', 'op']).flat(),
      );
      expect(harness.turnsRequested()).toBe(8);
    });

    it('Call to an unoffered tool: set_title is invalid output, and the retry succeeds', async () => {
      const result = await generated('chat-unoffered');

      expect(result.said).toStrictEqual([
        text('重试成功'),
        op({ op: 'add_children', parentId: ROOT_ID, children: [{ id: 'srv-1', text: '补上' }] }),
      ]);
      expect(result.error).toBeUndefined();
      expect(result.harness.turnsRequested()).toBe(2);
    });

    it('Text-only chat attempt accepted: the text, no op, no retry', async () => {
      const result = await generated('chat-text-only');

      expect(result.said).toStrictEqual([text('只回答文字')]);
      expect(result.error).toBeUndefined();
      expect(result.harness.turnsRequested()).toBe(1);
    });

    it('Empty chat attempt is invalid output: nothing said, retried once', async () => {
      const result = await generated('chat-empty', chatRequest(MESSAGE));

      expect(result.said).toStrictEqual([]);
      expect(result.error).toMatchObject({ code: 'invalid-output' });
      expect(result.harness.turnsRequested()).toBe(2);
    });

    it('a hidden note change is invalid output, retried once, and no note reaches the wire', async () => {
      const result = await generated('chat-hidden-note', chatRequest(MESSAGE, { hideNotes: true }));

      expect(result.said).toStrictEqual([]);
      expect(result.error).toMatchObject({ code: 'invalid-output' });
      expect(result.harness.turnsRequested()).toBe(2);
      const { wire } = result.harness;
      const sent = wire === 'script' ? [] : wire.sent.map((request) => request.text);
      expect(sent.filter((body) => /私密备注|隐藏备注/.test(body))).toStrictEqual([]);
    });

    it('Chat logged without content: mode chat, and no message, note, prior or reply text', async () => {
      const harness = makeHarness('chat-all');
      const log = { info: vi.fn() };

      const result = await said(generate(harness.provider, ...chatInput(), options(log)));

      expect(result).toStrictEqual({ said: CHAT_ALL_SAID, error: undefined });
      expect(log.info).toHaveBeenCalledOnce();
      expect(log.info.mock.calls[0]?.[0]).toMatchObject({
        ...{ event: 'ai.generate', mode: 'chat', attempts: 1, ops: 4, outcome: 'done' },
      });
      const logged = inspect(log.info.mock.calls, { depth: null });
      const content = [MESSAGE, '私密备注', '私密回答', '好的', '，马上改', '完成了', '节点甲'];
      for (const secret of [...content, '私密导图']) expect(logged).not.toContain(secret);
    });
  });
}
