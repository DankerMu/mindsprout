import type { NodeId } from '../../acl/map';
import { GROW_TOOL_DEFINITIONS } from '../../application/grow-prompt';
import type { MaterialTask } from '../../application/import-prompt';
import { RECORD_SEGMENT_TOOL, RECORD_VISUALS_TOOL } from '../../application/material-evidence';
import type { AiTask, ConnectionCheck, Provider } from '../../application/provider';
import type { GrowAction } from '../../domain/ai-mode';
import {
  runTurnLoop,
  type ToolInput,
  type TurnEnd,
  type TurnItem,
} from '../../application/turn-loop';
import { ProviderRefusedError, ProviderTransportError } from '../../domain/errors';
import { GENERATE_TOOL_NAME } from '../../domain/generate-tool';
import { SET_TITLE_TOOL_NAME } from '../../domain/import-tool';

// The deterministic mock adapter (design D11). Every scenario, reserved or injected, is a turn
// script played by the same `runTurn` through `runTurnLoop` with the task's assembler, so its output
// passes the same assembler validation, id replacement and stopping as a real provider.

// One step of a scripted model turn: a completed tool input or a reply text delta; a wait that
// starts with `onWait` and settles only when the request's signal aborts; or a failure of the turn.
type MockStep =
  | ToolInput
  | { type: 'text'; delta: string }
  | { type: 'wait'; onWait: () => void }
  | { type: 'error'; error: Error };

interface MockTurn {
  steps: readonly MockStep[];
  end: TurnEnd;
}

// Turn n (1-based) of an attempt. Called once per turn the loop requests.
export type MockScript = (turn: number) => MockTurn;

interface MockProviderOptions {
  idFactory: () => NodeId;
  // Awaited before each emitted op; composition sets the pacing.
  delayMs: number;
  // Test seam: replaces the task-selected script. Composition never passes it.
  script?: MockScript;
}

// The fixed input token count the mock reports at the start of every model turn (design D3).
const MOCK_INPUT_TOKENS = 1200;

const FIRST_LEVEL = ['p1', 'p2', 'p3', 'p4'];
const SECOND_LEVEL = ['1', '2', '3'];

function call(parentId: string, ids: readonly string[], text: (id: string) => string): MockStep {
  return {
    type: 'tool-input',
    name: GENERATE_TOOL_NAME,
    input: { parentId, children: ids.map((id) => ({ id, text: text(id) })) },
  };
}

function rootCall(ids: readonly string[]): MockStep {
  return call('root', ids, (id) => `要点 ${id.slice(1)}`);
}

const ROOT_CALL = rootCall(FIRST_LEVEL);

function firstLevelCall(parent: string): MockStep {
  return call(
    parent,
    SECOND_LEVEL.map((id) => `${parent}-${id}`),
    (id) => `要点 ${id.slice(1).replace('-', '.')}`,
  );
}

// Past its last turn a script's model answers naturally without calling the tool.
const NATURAL_END: MockTurn = { steps: [], end: 'natural' };

function scriptOf(turns: readonly MockTurn[]): MockScript {
  return (turn) => turns[turn - 1] ?? NATURAL_END;
}

// Turn 2 completes the skeleton and still ends on tool use, so the loop's `complete` stop (not
// the script) ends the attempt after 5 ops and 16 nodes.
const SKELETON = scriptOf([
  { steps: [ROOT_CALL], end: 'tool-use' },
  { steps: FIRST_LEVEL.map(firstLevelCall), end: 'tool-use' },
]);

// The assembler caps the nine offered children. The second turn leaves time
// to stop the stream after the capped root op (design D11).
const OVER_CAP = scriptOf([
  { steps: [rootCall([...FIRST_LEVEL, 'p5', 'p6', 'p7', 'p8', 'p9'])], end: 'tool-use' },
  { steps: FIRST_LEVEL.map(firstLevelCall), end: 'natural' },
]);

const GROW_CHILDREN = {
  expand: [{ text: '展开 1' }, { text: '展开 2' }, { text: '展开 3' }],
  examples: [{ text: '例子 1' }, { text: '例子 2' }],
  reframe: [{ text: '角度 1' }, { text: '角度 2' }, { text: '角度 3' }],
} as const;

function transportFailure(): MockStep {
  return { type: 'error', error: new ProviderTransportError('mock transport failed') };
}

const TITLE: MockStep = {
  type: 'tool-input',
  name: SET_TITLE_TOOL_NAME,
  input: { text: '导入示例' },
};
const THIRD_LEVEL_CALL = call(
  'p1-1',
  ['p1-1-1', 'p1-1-2'],
  (id) => `要点 ${id.slice(1).split('-').join('.')}`,
);

type Task = AiTask | MaterialTask;

function observations(task: Task) {
  if (typeof task.user === 'string') return [];
  return task.user.flatMap((block) =>
    block.kind === 'image'
      ? [{ id: block.id, observation: `图像尺寸 ${String(block.width)} × ${String(block.height)}` }]
      : [],
  );
}

// Import (design D13): a title only where set_title is offered (map scope), then a tree three
// levels deep over two turns, the second ending naturally. error-after-1 emits one op, as for Grow.
function importScript(task: Task): MockScript {
  if (task.subject === 'mock:error-after-1') {
    return scriptOf([{ steps: [ROOT_CALL, transportFailure()], end: 'tool-use' }]);
  }
  const steps: MockStep[] = [];
  const visuals = observations(task);
  if (visuals.length)
    steps.push({ type: 'tool-input', name: RECORD_VISUALS_TOOL.name, input: { visuals } });
  if (task.tools.some((tool) => tool.name === SET_TITLE_TOOL_NAME)) steps.push(TITLE);
  steps.push(ROOT_CALL);
  return scriptOf([
    { steps, end: 'tool-use' },
    { steps: [...FIRST_LEVEL.map(firstLevelCall), THIRD_LEVEL_CALL], end: 'natural' },
  ]);
}

// Chat (design D13). The task carries no selection order, so the mock reads its outline: the
// node lines are the last `count` lines before the message, one per alias in outline order.
function chatOutline(user: string, subject: string, count: number) {
  const lines = user.slice(0, user.length - `\n\n用户消息：\n${subject}`.length).split('\n');
  const nodes = lines.slice(-count);
  const alias = (index: number) => `n${String(index + 1)}`;
  const selected = nodes.findIndex((line) => line.endsWith(' <<SELECTED>>'));
  // The primary tree is the first; its first-level lines precede the next depth-0 line.
  const floating = nodes.findIndex((line, index) => index > 0 && line.startsWith('0 '));
  const firstLevel = nodes
    .slice(0, floating === -1 ? undefined : floating)
    .flatMap((line, index) => (line.startsWith('1 ') ? [alias(index)] : []));
  return { target: selected === -1 ? 'n1' : alias(selected), firstLevel };
}

function chatCall(name: string, input: object): MockStep {
  return { type: 'tool-input', name, input };
}

const CHAT_REPLY: MockStep = { type: 'text', delta: '好的，已按你的要求调整导图。' };
const CHAT_TEXT_ONLY: MockStep = { type: 'text', delta: '这是一条只用文字的回答。' };

// The default replies and adds one child under the first selected node in outline order, or
// under the primary root; edit-all needs three first-level nodes and otherwise plays the default.
// wait-after-1 replies, adds one child under the primary root's first first-level node (or the
// primary root), then waits for the request's signal to abort, so its attempt never ends normally.
function chatScript(subject: string, user: string, aliases: readonly string[]): MockScript {
  if (subject === 'mock:text-only') return scriptOf([{ steps: [CHAT_TEXT_ONLY], end: 'natural' }]);
  const { target, firstLevel } = chatOutline(user, subject, aliases.length);
  const add = (parent: string | undefined) =>
    chatCall('add_children', { parent, children: [{ text: '新想法' }] });
  if (subject === 'mock:error-after-1') {
    return scriptOf([{ steps: [add(target), transportFailure()], end: 'tool-use' }]);
  }
  const [first, second, third] = firstLevel;
  if (subject === 'mock:wait-after-1') {
    const wait: MockStep = { type: 'wait', onWait: () => undefined };
    return scriptOf([{ steps: [CHAT_REPLY, add(first ?? 'n1'), wait], end: 'tool-use' }]);
  }
  const steps =
    subject === 'mock:edit-all' && third !== undefined
      ? [
          add(first),
          chatCall('update_node', { node: second, text: '改写的想法' }),
          chatCall('delete_node', { node: third }),
          chatCall('move_node', { node: second, parent: 'n1', index: 0 }),
        ]
      : [add(target)];
  return scriptOf([{ steps: [CHAT_REPLY, ...steps], end: 'tool-use' }]);
}

const SUMMARY_TEXT: MockStep = { type: 'text', delta: '这是此前对话的摘要。' };

// Summary (design D13): one turn of fixed text. The reserved subjects of Import and Chat do not
// apply; a condensed turn whose user text is a marker fails every attempt. The subject joins the
// user texts with newlines, so a marker line inside a multi-line user text also triggers it.
function summaryScript(subject: string): MockScript {
  const lines = subject.split('\n');
  if (lines.includes('mock:summary-fails')) {
    return scriptOf([{ steps: [transportFailure()], end: 'natural' }]);
  }
  const late = lines.includes('mock:summary-fails-late') ? [transportFailure()] : [];
  return scriptOf([{ steps: [SUMMARY_TEXT, ...late], end: 'natural' }]);
}

// The scripted model calls only the tools its task offers.
export function mockScriptFor(task: Task): MockScript {
  if ('segment' in task) {
    const input = {
      segment: task.segment,
      summary: `第 ${String(task.segment)} 段摘要`,
      visuals: observations(task),
    };
    return scriptOf([
      { steps: [{ type: 'tool-input', name: RECORD_SEGMENT_TOOL.name, input }], end: 'natural' },
    ]);
  }
  const { mode, subject, action, aliases } = task;
  if (mode === 'summary') return summaryScript(subject);
  const name = action === undefined ? GENERATE_TOOL_NAME : GROW_TOOL_DEFINITIONS[action].name;
  if (subject === 'mock:invalid-first') {
    return scriptOf([{ steps: [{ type: 'tool-input', name, input: {} }], end: 'natural' }]);
  }
  if (subject === 'mock:refused') {
    const refusal: MockStep = { type: 'error', error: new ProviderRefusedError('mock refused') };
    return scriptOf([{ steps: [refusal], end: 'natural' }]);
  }
  if (mode === 'import') return importScript(task);
  if (mode === 'chat' && typeof task.user === 'string')
    return chatScript(subject, task.user, aliases);
  return action === undefined
    ? generateScript(subject)
    : growScript(name, action, subject, aliases);
}

function generateScript(subject: string): MockScript {
  if (subject === 'mock:over-cap') return OVER_CAP;
  if (subject !== 'mock:error-after-2') return SKELETON;
  return scriptOf([
    { steps: [ROOT_CALL], end: 'tool-use' },
    { steps: [firstLevelCall('p1'), transportFailure()], end: 'tool-use' },
  ]);
}

function growScript(
  name: string,
  action: GrowAction,
  subject: string,
  aliases: readonly string[],
): MockScript {
  const fail = subject === 'mock:error-after-1';
  let input: unknown;
  if (action === 'condense') {
    const keepAll = subject === 'mock:keep-all';
    const kept = keepAll || fail ? aliases : aliases.slice(0, 1);
    input = {
      keep: kept.map((id, index) => (!keepAll && index === 0 ? { id, text: '精简 1' } : { id })),
    };
  } else {
    input = { children: GROW_CHILDREN[action] };
  }
  const steps: MockStep[] = [{ type: 'tool-input', name, input }];
  if (fail) steps.push(transportFailure());
  return scriptOf([{ steps, end: 'tool-use' }]);
}

// Waits ms, or less when the signal aborts first; then rejects with signal.reason if it did.
// Leaves no timer or listener behind either way.
async function pause(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
  signal.throwIfAborted();
}

// Settles only when the signal aborts, rejecting with signal.reason. onWait fires after the
// listener is armed, so an abort it triggers is not missed.
async function waitForAbort(signal: AbortSignal, onWait: () => void): Promise<void> {
  signal.throwIfAborted();
  await new Promise<void>((resolve) => {
    signal.addEventListener(
      'abort',
      () => {
        resolve();
      },
      { once: true },
    );
    onWait();
  });
  signal.throwIfAborted();
}

async function* playTurn(
  turn: MockTurn,
  signal: AbortSignal,
): AsyncGenerator<TurnItem, TurnEnd, undefined> {
  yield { type: 'usage', inputTokens: MOCK_INPUT_TOKENS };
  for (const step of turn.steps) {
    if (step.type === 'tool-input' || step.type === 'text') {
      yield step;
    } else if (step.type === 'wait') {
      await waitForAbort(signal, step.onWait);
    } else {
      throw step.error;
    }
  }
  return turn.end;
}

export function createMockConnectionCheck(): ConnectionCheck {
  return () => Promise.resolve({ result: 'ok' });
}

export function createMockProvider({
  idFactory,
  delayMs,
  script,
}: MockProviderOptions): Provider<Task> {
  return {
    async *streamEvents(task, signal) {
      const turns = script ?? mockScriptFor(task);
      const events = runTurnLoop({
        signal,
        idFactory,
        createAssembler: task.createAssembler,
        maxTurns: task.maxTurns,
        tools: task.tools,
        text: task.text,
        runTurn: (turn) => playTurn(turns(turn), signal),
      });
      // The paced "chunk" of each op or text delta arrives just before it.
      for await (const event of events) {
        if (event.type === 'op' || event.type === 'text') {
          await pause(delayMs, signal);
          yield { type: 'activity' };
        }
        yield event;
      }
    },
  };
}
