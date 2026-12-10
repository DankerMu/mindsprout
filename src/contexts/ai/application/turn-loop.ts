import type { NodeId, TreeOp } from '../acl/map';
import { ProviderOutputError } from '../domain/errors';
import type { OpAssembler } from './op-assembler';
import type { ToolDefinition } from './provider';

// How a model turn ended, after the adapter applied the D3 turn-end mapping.
export type TurnEnd = 'natural' | 'tool-use';

// One completed tool call of a turn: the tool it names and its input, JSON-parsed by the adapter.
export interface TurnItem {
  type: 'tool-input';
  name: string;
  input: unknown;
}

interface TurnLoopOptions {
  signal: AbortSignal;
  idFactory: () => NodeId;
  createAssembler: (idFactory: () => NodeId) => OpAssembler;
  // Sends turn n (1-based) and streams its tool inputs; the adapter owns transport and history.
  runTurn: (turn: number) => AsyncIterator<TurnItem, TurnEnd>;
  maxTurns: number;
  // The task's tools: a call naming any other tool is invalid output.
  tools: readonly ToolDefinition[];
}

// Drains one turn, yielding each op as soon as its input is assembled. `open` is true only while
// the turn is suspended on an item being processed: an assembler error, an abort or a consumer
// stop then closes it, while a turn that finished or whose next() rejected is left alone (as for
// await does). The abort check runs on each handed-over item and again when the consumer resumes.
async function* drainTurn(
  turn: AsyncIterator<TurnItem, TurnEnd>,
  assembler: OpAssembler,
  offered: ReadonlySet<string>,
  signal: AbortSignal,
): AsyncGenerator<TreeOp, TurnEnd, undefined> {
  let open = false;
  try {
    for (;;) {
      open = false;
      const step = await turn.next();
      if (step.done === true) return step.value;
      open = true;
      signal.throwIfAborted();
      const { name, input } = step.value;
      if (!offered.has(name)) throw new ProviderOutputError('tool call names an unoffered tool');
      for (const op of assembler.assemble({ name, input })) {
        yield op;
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
}: TurnLoopOptions): AsyncGenerator<TreeOp, void, undefined> {
  const assembler = createAssembler(idFactory);
  const offered = new Set(tools.map((tool) => tool.name));
  try {
    for (let turn = 1; turn <= maxTurns; turn += 1) {
      signal.throwIfAborted();
      const end = yield* drainTurn(runTurn(turn), assembler, offered, signal);
      if (end !== 'tool-use' || assembler.complete) break;
    }
  } catch (error) {
    // An abort-induced transport or assembler error surfaces as signal.reason, never retryable.
    signal.throwIfAborted();
    throw error;
  }
  // An abort during the last turn wins over both normal completion and invalid output.
  signal.throwIfAborted();
  if (assembler.accepted === 0) {
    throw new ProviderOutputError('attempt ended without emitting any op');
  }
}
