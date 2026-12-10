import { describe, expect, it, vi } from 'vitest';
import { parseTreeOp, type TreeOp } from '../../src/contexts/ai/acl/map';
import { GenerationError, generate } from '../../src/contexts/ai/application/generate';
import { generateTask } from '../../src/contexts/ai/application/generate-prompt';
import type { AiTask, Provider, ToolDefinition } from '../../src/contexts/ai/application/provider';
import type { TurnEnd } from '../../src/contexts/ai/application/turn-loop';
import type { GrowAction } from '../../src/contexts/ai/domain/ai-mode';
import { ProviderOutputError } from '../../src/contexts/ai/domain/errors';
import {
  attempt,
  call,
  collectOps,
  growRequest,
  request as providerRequest,
  sentAt,
  opsOf,
  sequence,
  trackAttemptRequests,
  transport,
  type Respond,
  type SentRequest,
  type ToolCall,
} from './provider-transport';

// Shared Provider contract (design "Sketch seams under test", proposal "Issue #300 Fixture
// Triage"). Every adapter runs it unchanged: its harness encodes the canonical per-turn inputs
// below into its own wire format, counts the turn requests its transport receives and resolves
// `waiting` once a stalled turn's transport is waiting. A stalled transport settles only through
// the signal the adapter passed to it, so a dropped signal fails as a hang.

// One model turn: text deltas `texts`, then completed tool inputs in order, each named by `names`
// at its index (`add_children` when absent), then how the turn ended. `stall` is a turn whose
// request never answers until its own signal aborts.
type CanonicalTurn<Input = unknown> =
  { texts?: readonly string[]; names?: readonly string[]; calls: Input[]; end: TurnEnd } | 'stall';

type GenerateProviderScenarioName = 'skeleton' | 'endless' | 'natural' | 'stalled';
type ToolsScenarioName = 'two-tools' | 'zero-tools' | 'unoffered-first' | 'text-call' | 'text-only';
const GROW_ACTIONS = ['expand', 'examples', 'reframe', 'condense'] as const;
type GrowProviderScenarioName = `grow-${GrowAction}`;
export type ProviderScenarioName =
  GenerateProviderScenarioName | GrowProviderScenarioName | ToolsScenarioName;

export interface ProviderHarness {
  provider: Provider;
  // Turn requests the transport has received so far.
  turnsRequested(): number;
  // Resolves once a stalled turn's transport is waiting on the signal.
  waiting: Promise<void>;
  wire: 'script' | { protocol: 'claude' | 'openai'; model: string; sent: readonly SentRequest[] };
}

// A Claude user message carrying the cache breakpoint (ai-provider "A task carries its tools and
// prior messages"): one text block with an ephemeral cache_control.
export function cachedUser(text: string) {
  return { role: 'user', content: [{ type: 'text', text, cache_control: { type: 'ephemeral' } }] };
}

// The first request carries exactly the task's tools, in order, and no tool keys for none; its
// messages are the prior messages in order, then the task's user message, each a plain string
// except that on Claude the first user message among them carries the cache breakpoint.
function expectTaskWire(wire: ProviderHarness['wire'], task: AiTask): void {
  if (wire === 'script') return;
  const { body } = sentAt(wire.sent, 1);
  const common = { model: wire.model, max_tokens: 8000, stream: true };
  const opening = [...(task.messages ?? []), { role: 'user', text: task.user }];
  const turns = opening.map(({ role, text }) => ({ role, content: text }));
  const marked = opening.findIndex(({ role }) => role === 'user');
  const offered = (tools: unknown[], choice: unknown) =>
    task.tools.length === 0 ? {} : { tools, tool_choice: choice };
  if (wire.protocol === 'claude') {
    const tools = task.tools.map(({ name, description, inputSchema }) => ({
      name,
      description,
      input_schema: inputSchema,
      strict: true,
      eager_input_streaming: true,
    }));
    expect(body).toStrictEqual({
      ...common,
      fallbacks: 'default',
      output_config: { effort: task.effort },
      system: [{ type: 'text', text: task.system, cache_control: { type: 'ephemeral' } }],
      ...offered(tools, { type: 'auto' }),
      messages: turns.map((turn, index) => (index === marked ? cachedUser(turn.content) : turn)),
    });
  } else {
    const tools = task.tools.map(({ name, description, inputSchema }) => ({
      type: 'function',
      function: { name, description, parameters: inputSchema },
    }));
    expect(body).toStrictEqual({
      ...common,
      messages: [{ role: 'system', content: task.system }, ...turns],
      ...offered(tools, 'auto'),
      stream_options: { include_usage: true },
    });
  }
}

const TOOL_A: ToolDefinition = {
  name: 'tool_a',
  description: 'Contract tool A.',
  inputSchema: { type: 'object', properties: { a: { type: 'string' } } },
};
const TOOL_B: ToolDefinition = { ...TOOL_A, name: 'tool_b', description: 'Contract tool B.' };

// A task offering `tools`, whose assembler records each call and emits one op naming its tool.
function toolTask(tools: readonly ToolDefinition[], seen: unknown[] = []): AiTask {
  return {
    ...generateTask('多工具契约', ROOT_ID),
    tools,
    createAssembler: (idFactory) => ({
      assemble(call) {
        seen.push(call);
        const child = { id: idFactory(), text: call.name };
        return [{ op: 'add_children', parentId: ROOT_ID, children: [child] }];
      },
      get accepted() {
        return seen.length;
      },
      complete: false,
    }),
  };
}

const TOOLS_SCENARIOS: Record<ToolsScenarioName, readonly CanonicalTurn[]> = {
  'two-tools': [{ names: ['tool_b', 'tool_a'], calls: [{ a: 'b1' }, { a: 'a1' }], end: 'natural' }],
  'zero-tools': [{ calls: [], end: 'natural' }],
  'unoffered-first': [
    { names: ['tool_b'], calls: [{ a: 'b1' }], end: 'tool-use' },
    { names: ['tool_a'], calls: [{ a: 'a1' }], end: 'natural' },
  ],
  'text-call': [
    { texts: ['好的', '，马上改'], names: ['tool_a'], calls: [{ a: 'a1' }], end: 'natural' },
  ],
  'text-only': [{ texts: ['只回答'], calls: [], end: 'natural' }],
};

const ROOT_ID = 'contract-root';
const SETTLE_MS = 1000;

function growTurn(toolName: string, input: unknown): CanonicalTurn[] {
  return [{ names: [toolName], calls: [input], end: 'tool-use' }];
}

const FIRST_LEVEL = ['n1', 'n2', 'n3', 'n4'];
const SKELETON_ROOT_TURN: CanonicalTurn<ToolCall> = {
  calls: [call('root', ...FIRST_LEVEL)],
  end: 'tool-use',
};

// Each turn after the expected stop is a valid call, so an adapter that overruns shows an extra
// op and an extra turn request instead of a script error. Grow uses the same canonical transport
// path, with one complete first call and no model-selected child ids.
const GENERATE_SCENARIOS: Record<GenerateProviderScenarioName, readonly CanonicalTurn<ToolCall>[]> =
  {
    // Turn 2 completes the skeleton on a tool-use end: only the `complete` stop prevents turn 3.
    skeleton: [
      SKELETON_ROOT_TURN,
      {
        calls: FIRST_LEVEL.map((parent) => call(parent, `${parent}a`, `${parent}b`, `${parent}c`)),
        end: 'tool-use',
      },
      { calls: [call('root', 'n5')], end: 'tool-use' },
    ],
    // b never gets a child, so the skeleton never completes and only the turn limit stops it.
    endless: [
      { calls: [call('root', 'a', 'b')], end: 'tool-use' },
      { calls: [call('a', 'a1')], end: 'tool-use' },
      { calls: [call('a', 'a2')], end: 'tool-use' },
      { calls: [call('a', 'a3')], end: 'tool-use' },
      { calls: [call('b', 'b1')], end: 'tool-use' },
    ],
    // Turn 1 ends naturally with the skeleton incomplete: only the natural end prevents turn 2.
    natural: [
      { calls: [call('root', 'a', 'b')], end: 'natural' },
      { calls: [call('a', 'a1')], end: 'tool-use' },
    ],
    stalled: [SKELETON_ROOT_TURN, 'stall'],
  };

export const PROVIDER_SCENARIOS: Record<ProviderScenarioName, readonly CanonicalTurn[]> = {
  ...GENERATE_SCENARIOS,
  ...TOOLS_SCENARIOS,
  'grow-expand': growTurn('add_children', { children: [{ text: '扩展一' }, { text: '扩展二' }] }),
  'grow-examples': growTurn('add_children', { children: [{ text: '例子一' }, { text: '例子二' }] }),
  'grow-reframe': growTurn('replace_children', {
    children: [{ text: '重构一' }, { text: '重构二' }],
  }),
  'grow-condense': growTurn('keep_children', {
    keep: [
      { id: 'c3', text: '新 3' },
      { id: 'c1', text: '新 1' },
    ],
  }),
};

function expectedPair(
  op: 'add_children' | 'replace_children',
  first: string,
  second: string,
): TreeOp[] {
  return [
    {
      op,
      parentId: 'grow-target',
      children: [
        { id: 'srv-1', text: first },
        { id: 'srv-2', text: second },
      ],
    },
  ];
}

const GROW_EXPECTED: Readonly<Record<GrowAction, readonly TreeOp[]>> = {
  expand: expectedPair('add_children', '扩展一', '扩展二'),
  examples: expectedPair('add_children', '例子一', '例子二'),
  reframe: expectedPair('replace_children', '重构一', '重构二'),
  condense: [
    { op: 'update_node', id: 'n1', text: '新 1' },
    { op: 'update_node', id: 'n3', text: '新 3' },
    { op: 'delete_node', id: 'n2' },
    { op: 'delete_node', id: 'n4' },
  ],
};

function temporaryIds(scenario: GenerateProviderScenarioName): Set<string> {
  const ids = new Set(['root']);
  for (const turn of GENERATE_SCENARIOS[scenario]) {
    if (turn === 'stall') continue;
    for (const { children } of turn.calls) for (const child of children) ids.add(child.id);
  }
  return ids;
}

function request(signal?: AbortSignal) {
  return providerRequest('契约测试', signal, ROOT_ID);
}

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of items) out.push(item);
  return out;
}

function nodeIds(ops: readonly TreeOp[]): string[] {
  return ops.flatMap((op) =>
    op.op === 'add_children' ? op.children.map((child) => child.id) : [],
  );
}

// Settles like `promise`, or rejects with a named failure after SETTLE_MS; never leaves a timer.
async function within<T>(promise: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${what} did not settle within ${String(SETTLE_MS)} ms`));
    }, SETTLE_MS);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function describeProviderContract(
  name: string,
  makeHarness: (scenario: ProviderScenarioName) => ProviderHarness,
): void {
  describe(`${name} satisfies the Provider contract`, () => {
    it('skeleton: 5 valid ops with fresh distinct ids, stopped by `complete` after 2 turns', async () => {
      const harness = makeHarness('skeleton');

      const ops = await collect(collectOps(harness.provider, request()));

      expect(ops).toHaveLength(5);
      for (const op of ops) expect(parseTreeOp(op)).toStrictEqual(op);
      const ids = nodeIds(ops);
      const temporary = temporaryIds('skeleton');
      expect(ids).toHaveLength(16);
      expect(ids.filter((id) => temporary.has(id))).toStrictEqual([]);
      expect(new Set(ids).size).toBe(ids.length);
      const [first, ...rest] = ops;
      expect(first).toMatchObject({ op: 'add_children', parentId: ROOT_ID });
      // The second turn's calls land under the server ids the first op introduced, in order.
      expect(rest.map((op) => (op.op === 'add_children' ? op.parentId : op.op))).toStrictEqual(
        ids.slice(0, 4),
      );
      expect(harness.turnsRequested()).toBe(2);
    });

    // Design D3: usage at most once per model turn, and bytes reported before the first op.
    it('event tags: only op, usage and activity; an activity precedes the first op', async () => {
      const harness = makeHarness('skeleton');

      const tags = (await collect(harness.provider.streamEvents(...request()))).map((e) => e.type);

      const known: readonly string[] = ['op', 'usage', 'activity'];
      expect(tags.filter((tag) => !known.includes(tag))).toStrictEqual([]);
      expect(tags.filter((tag) => tag === 'op')).toHaveLength(5);
      expect(tags.filter((tag) => tag === 'usage').length).toBeLessThanOrEqual(2);
      expect(tags.slice(0, tags.indexOf('op'))).toContain('activity');
    });

    it('endless: the turn limit stops after 4 turns, keeps 4 ops and ends normally', async () => {
      const harness = makeHarness('endless');

      const ops = await collect(collectOps(harness.provider, request()));

      expect(ops).toHaveLength(4);
      expect(harness.turnsRequested()).toBe(4);
    });

    it('natural: a natural end stops after 1 turn and keeps its op', async () => {
      const harness = makeHarness('natural');

      const ops = await collect(collectOps(harness.provider, request()));

      expect(ops).toHaveLength(1);
      expect(harness.turnsRequested()).toBe(1);
    });

    it('stalled: an abort while the transport waits rejects with signal.reason', async () => {
      const harness = makeHarness('stalled');
      const controller = new AbortController();
      const ops = collectOps(harness.provider, request(controller.signal))[Symbol.asyncIterator]();

      const first = await within(ops.next(), 'the first op');
      expect(first.done).toBe(false);
      const pending = ops.next();
      await within(harness.waiting, 'the stalled turn request');
      const reason = new Error('contract abort');
      controller.abort(reason);

      await expect(within(pending, 'the aborted attempt')).rejects.toBe(reason);
      expect(harness.turnsRequested()).toBe(2);
    });
  });

  describe(`${name} satisfies the Grow Provider contract`, () => {
    it.each(GROW_ACTIONS)('Same Grow contract for every adapter: %s', async (action) => {
      const scenario: GrowProviderScenarioName = `grow-${action}`;
      const harness = makeHarness(scenario);

      const input = growRequest(action);
      const ops = await collect(collectOps(harness.provider, input));

      for (const op of ops) expect(parseTreeOp(op)).toStrictEqual(op);
      expect(ops).toStrictEqual(GROW_EXPECTED[action]);
      expect(harness.turnsRequested()).toBe(1);
      expectTaskWire(harness.wire, input[0]);
    });
  });

  describe(`${name} satisfies the task tools contract`, () => {
    const signal = () => new AbortController().signal;
    it('two tools: both on the wire, and the calls reach the assembler by name in order', async () => {
      const harness = makeHarness('two-tools');
      const seen: unknown[] = [];
      const task = toolTask([TOOL_A, TOOL_B], seen);

      const ops = await collect(collectOps(harness.provider, [task, signal()]));

      expect(seen).toStrictEqual([
        { name: 'tool_b', input: { a: 'b1' } },
        { name: 'tool_a', input: { a: 'a1' } },
      ]);
      expect(ops).toMatchObject([
        { children: [{ text: 'tool_b' }] },
        { children: [{ text: 'tool_a' }] },
      ]);
      expectTaskWire(harness.wire, task);
    });

    it('zero tools: no tool definition on the wire; an attempt with no call is invalid', async () => {
      const harness = makeHarness('zero-tools');
      const task = toolTask([]);

      const result = await attempt(collectOps(harness.provider, [task, signal()]));

      expect(result.emitted).toStrictEqual([]);
      expect(result.error).toBeInstanceOf(ProviderOutputError);
      expectTaskWire(harness.wire, task);
    });

    it('unoffered first call: never assembled, nothing emitted, retried once', async () => {
      const harness = makeHarness('unoffered-first');
      const seen: unknown[] = [];

      const log = { info: vi.fn() };
      const events = generate(harness.provider, toolTask([TOOL_A], seen), signal(), {
        ...{ providerId: name, model: 'fixture', log },
      });
      const result = await attempt(opsOf(events));

      expect(result.error).toBeUndefined();
      expect(seen).toStrictEqual([{ name: 'tool_a', input: { a: 'a1' } }]);
      expect(result.emitted).toMatchObject([{ children: [{ text: 'tool_a' }] }]);
      expect(harness.turnsRequested()).toBe(2);
    });
  });

  // ai-provider "The provider port streams events" and "A text task may answer in words only".
  describe(`${name} satisfies the reply text contract`, () => {
    it.each([
      ['Text keeps arrival order (stream)', 'text-call', 'stream', ['好的', '，马上改', 'op']],
      ['Text keeps arrival order (collect)', 'text-call', 'collect', ['好的', '，马上改', 'op']],
      ['a none task discards the text and keeps the op', 'text-call', 'none', ['op']],
      ['a text-only attempt is accepted for a text task', 'text-only', 'stream', ['只回答']],
      ['a none task text-only attempt is invalid', 'text-only', 'none', [ProviderOutputError]],
    ] as const)('%s', async (_, scenario, text, expected) => {
      const task = { ...toolTask([TOOL_A]), text };
      const events = makeHarness(scenario).provider.streamEvents(
        task,
        new AbortController().signal,
      );

      const { emitted, error } = await attempt(events);

      const said = emitted.flatMap((event) =>
        event.type === 'text' ? [event.delta] : event.type === 'op' ? ['op'] : [],
      );
      expect([
        ...said,
        ...(error === undefined ? [] : [(error as Error).constructor]),
      ]).toStrictEqual(expected);
    });
  });
}

const PRIOR_MESSAGES = [
  { role: 'user', text: '先前提问甲' },
  { role: 'assistant', text: '先前回答乙' },
  { role: 'user', text: '先前提问丙' },
  { role: 'assistant', text: '先前回答丁' },
] as const;

// ai-provider "Prior messages precede the user turn". The skeleton runs two model turns, so the
// continuation turn proves the prior messages stay first and the tool replay follows the user
// message exactly as it does for a task without them.
function describePriorMessagesContract(
  name: string,
  protocol: 'claude' | 'openai',
  harnessFor: (scenario: ProviderScenarioName) => ProviderHarness,
): void {
  // The instruction is `system` on Claude and the leading system message on OpenAI.
  const head = protocol === 'openai' ? 1 : 0;
  async function run(messages?: AiTask['messages']) {
    const harness = harnessFor('skeleton');
    const [base, signal] = request();
    const task: AiTask = messages === undefined ? base : { ...base, messages };
    await collect(collectOps(harness.provider, [task, signal]));
    const sent = harness.wire === 'script' ? [] : harness.wire.sent;
    expect(sent).toHaveLength(2);
    return { task, wire: harness.wire, bodies: sent.map(({ body }) => body) };
  }
  const messagesOf = (body: Record<string, unknown>) => body.messages as unknown[];
  const withoutMessages = (body: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'messages'));

  describe(`${name} satisfies the prior messages contract`, () => {
    it('Prior messages precede the user turn on every turn; the instruction holds none', async () => {
      const plain = await run();
      const prior = await run(PRIOR_MESSAGES);

      expectTaskWire(prior.wire, prior.task);
      const second = messagesOf(prior.bodies[1] ?? {});
      expect(second.slice(head, head + 5)).toStrictEqual([
        protocol === 'claude' ? cachedUser('先前提问甲') : { role: 'user', content: '先前提问甲' },
        { role: 'assistant', content: '先前回答乙' },
        { role: 'user', content: '先前提问丙' },
        { role: 'assistant', content: '先前回答丁' },
        { role: 'user', content: prior.task.user },
      ]);
      const plainSecond = messagesOf(plain.bodies[1] ?? {});
      expect(second.slice(head + 5)).toStrictEqual(plainSecond.slice(head + 1));
      expect(second.slice(head + 5).length).toBeGreaterThan(0);
      for (const [index, body] of prior.bodies.entries()) {
        const plainBody = plain.bodies[index] ?? {};
        expect(withoutMessages(body)).toStrictEqual(withoutMessages(plainBody));
        const instructionOf = (of: Record<string, unknown>) =>
          JSON.stringify([of.system, messagesOf(of).slice(0, head)]);
        const instruction = instructionOf(body);
        expect(instruction).toBe(instructionOf(plainBody));
        for (const { text } of PRIOR_MESSAGES) expect(instruction).not.toContain(text);
      }
    });

    it('an empty prior message list sends the requests of a task without one', async () => {
      const plain = await run();
      const empty = await run([]);

      expectTaskWire(empty.wire, empty.task);
      expect(empty.bodies).toStrictEqual(plain.bodies);
    });
  });
}

interface RawCall {
  name: string;
  args: string;
}

type RawContent = RawCall | { text: string };
interface RawTurn {
  content: readonly RawContent[];
  end: TurnEnd | 'refusal';
}

function rawCall(input: unknown, name = 'add_children'): RawCall {
  return { name, args: JSON.stringify(input) };
}

function rawTurn(end: RawTurn['end'], ...content: RawContent[]): RawTurn {
  return { content, end };
}

const FIRST_RAW_OP: TreeOp = {
  op: 'add_children',
  parentId: 'grow-target',
  children: [{ id: 'srv-1', text: '首轮' }],
};
const RETRY_RAW_OP: TreeOp = {
  op: 'add_children',
  parentId: 'grow-target',
  children: [{ id: 'srv-1', text: '重试成功' }],
};

// Raw wire failures cannot be represented by the canonical completed-input script. Each real
// adapter supplies only its wire encoding and injected transport; these assertions and the
// generate() retry boundary stay shared.
function describeRawGrowContract(
  name: string,
  profile: 'buffered' | 'streaming',
  wire: (turns: readonly RawTurn[]) => { provider: Provider; sent: readonly SentRequest[] },
): void {
  const first = rawCall({ children: [{ text: '首轮' }] });
  const unknown = rawCall({ children: [{ text: '未知工具' }] }, 'unknown_tool');
  const retryTurn = rawTurn('tool-use', rawCall({ children: [{ text: '重试成功' }] }));
  async function run(action: GrowAction, ...turns: RawTurn[]) {
    const { provider, sent } = wire(turns);
    const tracked = trackAttemptRequests(provider, sent);
    const events = generate(tracked.provider, ...growRequest(action), {
      providerId: name,
      model: 'fixture',
      log: { info: vi.fn() },
    });
    const result = await attempt(opsOf(events));
    return { ...result, requests: tracked.requests() };
  }
  describe(`${name} satisfies the raw Grow later-call contract`, () => {
    it('ignores a complete later same-tool input with an unknown field', async () => {
      const result = await run(
        'expand',
        rawTurn('tool-use', first, rawCall({ children: [{ text: '忽略' }], unknown: true })),
      );

      expect(result.emitted).toStrictEqual([FIRST_RAW_OP]);
      expect(result.error).toBeUndefined();
      expect(result.requests).toStrictEqual([1]);
    });

    const invalid = rawCall({ keep: [{ id: 'c9' }] }, 'keep_children');
    const rescue = rawCall({ keep: [{ id: 'c1' }] }, 'keep_children');
    const retry = rawCall(
      { keep: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3', text: '重试成功' }, { id: 'c4' }] },
      'keep_children',
    );
    it.each([
      ['invalid-first', rawTurn('tool-use', invalid, rescue)],
      ['no-call', rawTurn('natural')],
    ] as const)(
      'One request per attempt: %s cannot be rescued and a fresh attempt succeeds',
      async (_, turn) => {
        const result = await run('condense', turn, rawTurn('tool-use', retry));

        expect(result.emitted).toStrictEqual([{ op: 'update_node', id: 'n3', text: '重试成功' }]);
        expect(result.error).toBeUndefined();
        expect(result.requests).toStrictEqual([1, 1]);
      },
    );

    it.each([
      ['truncated-later', { name: 'add_children', args: '{"children":[{"text":"截断"}' }],
      ['unknown-tool-later', unknown],
    ] as const)(
      'Unfinished later call: %s keeps the protocol-specific prefix and retry count',
      async (_, later) => {
        const badTurn = rawTurn('tool-use', first, later);
        const result = await run('expand', badTurn, badTurn);
        expect(result.emitted).toStrictEqual(profile === 'buffered' ? [] : [FIRST_RAW_OP]);
        expect(result.error).toBeInstanceOf(GenerationError);
        expect(result.error).toMatchObject({ code: 'invalid-output' });
        expect(result.requests).toStrictEqual(profile === 'buffered' ? [1, 1] : [1]);
      },
    );

    if (profile === 'streaming') {
      const hardMalformed: RawCall = {
        name: 'add_children',
        args: '{"children":[{"text":"leak-marker"}]}}',
      };
      const malformedUnknown: RawCall = {
        name: 'unknown_tool',
        args: '{"children":[{"text":"leak-marker"}]}}',
      };
      const balancedUnknown: RawCall = { name: 'unknown_tool', args: '{"children":truX}' };
      it.each([
        ['text', rawTurn('refusal', unknown, { text: '后续说明' })],
        [
          'recognized unfinished input',
          rawTurn('refusal', unknown, {
            name: 'add_children',
            args: '{"children":[{"text":"截断"}',
          }),
        ],
        ['recognized hard-malformed input', rawTurn('refusal', unknown, hardMalformed)],
        ['hard-malformed unknown tool', rawTurn('refusal', malformedUnknown)],
        ['balanced illegal unknown tool', rawTurn('refusal', balancedUnknown)],
      ] as const)(
        'unknown tool then %s then refusal emits nothing and never retries',
        async (_, turn) => {
          const result = await run('expand', turn, retryTurn);

          expect(result.emitted).toStrictEqual([]);
          expect(result.error).toBeInstanceOf(GenerationError);
          expect(result.error).toMatchObject({ code: 'refused' });
          expect(result.requests).toStrictEqual([1]);
        },
      );

      it.each([
        ['text', rawTurn('refusal', first, unknown, { text: '后续说明' })],
        ['hard-malformed input', rawTurn('refusal', first, unknown, hardMalformed)],
        ['balanced illegal unknown tool', rawTurn('refusal', first, balancedUnknown)],
      ])('valid op followed by %s then refusal preserves the prefix', async (_, turn) => {
        const result = await run('expand', turn, retryTurn);

        expect(result.emitted).toStrictEqual([FIRST_RAW_OP]);
        expect(result.error).toBeInstanceOf(GenerationError);
        expect(result.error).toMatchObject({ code: 'refused' });
        expect(result.requests).toStrictEqual([1]);
      });

      it('unknown tool suppresses a later valid input and a fresh retry succeeds', async () => {
        const result = await run(
          'expand',
          rawTurn('tool-use', unknown, rawCall({ children: [{ text: '不能补救' }] })),
          retryTurn,
        );

        expect(result.emitted).toStrictEqual([RETRY_RAW_OP]);
        expect(result.error).toBeUndefined();
        expect(result.requests).toStrictEqual([1, 1]);
      });
    }
  });
}

interface RealHarness<Reply> {
  name: string;
  protocol: 'claude' | 'openai';
  model: string;
  stall: Reply;
  respond: Respond<Reply>;
  providerOver: (fetch: typeof globalThis.fetch) => Provider;
  encode: (content: readonly RawContent[], end: RawTurn['end']) => Reply;
}

export function describeRealProviderContract<Reply>({
  name,
  protocol,
  model,
  stall,
  respond,
  providerOver,
  encode,
}: RealHarness<Reply>): void {
  const harnessFor = (scenario: ProviderScenarioName): ProviderHarness => {
    const wire = transport((n) => {
      const turn = PROVIDER_SCENARIOS[scenario][n - 1];
      if (turn === undefined) throw new Error(`turn ${String(n)} is not in ${scenario}`);
      if (turn === 'stall') return stall;
      const texts = (turn.texts ?? []).map((text) => ({ text }));
      const calls = turn.calls.map((input, index) => rawCall(input, turn.names?.[index]));
      return encode([...texts, ...calls], turn.end);
    }, respond);
    return {
      provider: providerOver(wire.fetch),
      turnsRequested: () => wire.sent.length,
      waiting: wire.waiting,
      wire: { protocol, model, sent: wire.sent },
    };
  };
  describeProviderContract(name, harnessFor);
  describePriorMessagesContract(name, protocol, harnessFor);
  describeRawGrowContract(name, protocol === 'claude' ? 'streaming' : 'buffered', (turns) => {
    const replies = turns.map(({ content, end }) => encode(content, end));
    const wire = sequence(replies, respond);
    return { provider: providerOver(wire.fetch), sent: wire.sent };
  });
}
