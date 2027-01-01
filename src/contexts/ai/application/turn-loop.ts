import type { NodeId } from '../acl/map';
import { MaterialError, ProviderOutputError } from '../domain/errors';
import type { OpAssembler } from './op-assembler';
import type { AiEvent, AiTask, ToolDefinition } from './provider';

// How a model turn ended, after the adapter applied the D3 turn-end mapping.
export type TurnEnd = 'natural' | 'tool-use';

// One completed tool call of a turn: the tool it names and its input, JSON-parsed by the adapter.
export interface ToolInput {
  type: 'tool-input';
  name: string;
  input: unknown;
  // A streaming adapter can still receive a refusal after an invalid call.
  deferFailure?: (error: ProviderOutputError | MaterialError) => void;
}

// One item of a turn: a tool call, or a text delta, usage or activity passed through to the caller.
// Adapters always yield model text; this loop is the one place that drops it (`none`, or empty).
export type TurnItem = ToolInput | Exclude<AiEvent, { type: 'op' }>;

interface TurnLoopOptions {
  signal: AbortSignal;
  idFactory: () => NodeId;
  createAssembler: (idFactory: () => NodeId) => OpAssembler;
  // Sends turn n (1-based) and streams its tool inputs; the adapter owns transport and history.
  runTurn: (turn: number) => AsyncIterator<TurnItem, TurnEnd>;
  maxTurns: number;
  // The task's tools: a call naming any other tool is invalid output.
  tools: readonly ToolDefinition[];
  text: AiTask['text'];
}

// Whether text items reach the caller, and whether one did in this attempt.
interface Reply {
  forward: boolean;
  said: boolean;
}

function checkOffered(name: string, offered: ReadonlySet<string>, assembler: OpAssembler) {
  if (offered.has(name)) return;
  assembler.checkUnoffered?.(name);
  throw new ProviderOutputError('tool call names an unoffered tool');
}

function assemble(item: ToolInput, offered: ReadonlySet<string>, assembler: OpAssembler) {
  const { name, input } = item;
  try {
    checkOffered(name, offered, assembler);
    return assembler.assemble({ name, input });
  } catch (error) {
    if (
      !item.deferFailure ||
      !(error instanceof ProviderOutputError || error instanceof MaterialError)
    )
      throw error;
    item.deferFailure(error);
    return [];
  }
}

// Drains one turn, yielding each op once its input is assembled and each text, usage or activity
// item as it arrives; those never reach the assembler. `open` is true only while
// the turn is suspended on an item being processed: an assembler error, an abort or a consumer
// stop then closes it, while a turn that finished or whose next() rejected is left alone (as for
// await does). The abort check runs on each handed-over item and again when the consumer resumes.
async function* drainTurn(
  turn: AsyncIterator<TurnItem, TurnEnd>,
  assembler: OpAssembler,
  offered: ReadonlySet<string>,
  signal: AbortSignal,
  reply: Reply,
): AsyncGenerator<AiEvent, TurnEnd, undefined> {
  let open = false;
  try {
    for (;;) {
      open = false;
      const step = await turn.next();
      if (step.done === true) return step.value;
      open = true;
      signal.throwIfAborted();
      const item = step.value;
      if (item.type === 'text') {
        if (!reply.forward || item.delta === '') continue;
        reply.said = true;
      }
      if (item.type !== 'tool-input') {
        yield item;
        signal.throwIfAborted();
        continue;
      }
      for (const op of assemble(item, offered, assembler)) {
        yield { type: 'op', op };
        signal.throwIfAborted();
      }
    }
  } finally {
    if (open) await closeTurn(turn);
  }
}

async function closeTurn(turn: AsyncIterator<TurnItem, TurnEnd>): Promise<void> {
  try {
    await turn.return?.();
  } catch {
    // Swallows the adapter's cleanup rejection so it never replaces the error or stop in flight.
  }
}

// Once the signal is aborted the attempt always rejects with signal.reason, even when the
// current turn ends naturally or its transport reports a different error.
export async function* runTurnLoop({
  signal,
  idFactory,
  createAssembler,
  runTurn,
  maxTurns,
  tools,
  text,
}: TurnLoopOptions): AsyncGenerator<AiEvent, void, undefined> {
  const assembler = createAssembler(idFactory);
  const offered = new Set(tools.map((tool) => tool.name));
  const reply: Reply = { forward: text !== 'none', said: false };
  try {
    for (let turn = 1; turn <= maxTurns; turn += 1) {
      signal.throwIfAborted();
      const end = yield* drainTurn(runTurn(turn), assembler, offered, signal, reply);
      if (end !== 'tool-use' || assembler.complete) break;
    }
  } catch (error) {
    // An abort-induced transport or assembler error surfaces as signal.reason, never retryable.
    signal.throwIfAborted();
    throw error;
  }
  // An abort during the last turn wins over both normal completion and invalid output.
  signal.throwIfAborted();
  assembler.validateEnd?.();
  // A text task may answer in words only; any other task needs an accepted call.
  if (assembler.accepted === 0 && !reply.said) {
    throw new ProviderOutputError('attempt ended without an accepted call or reply text');
  }
}
