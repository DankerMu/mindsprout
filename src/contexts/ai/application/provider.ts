import type { NodeId, TreeOp } from '../acl/map';
import type { AiMode, GrowAction } from '../domain/ai-mode';
import type { OpAssembler } from './op-assembler';

// One tool offered to the model; adapters send each tool of a task in list order.
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: { type: 'object'; [keyword: string]: unknown };
}

export interface AiTask {
  mode: AiMode;
  action?: GrowAction;
  system: string;
  user: string;
  tools: readonly ToolDefinition[];
  createAssembler: (idFactory: () => NodeId) => OpAssembler;
  maxTurns: number;
  effort: 'low' | 'medium';
  subject: string;
  aliases: readonly string[];
}

// One event of an attempt: a validated op with server ids (design D3).
export interface AiEvent {
  type: 'op';
  op: TreeOp;
}

// One attempt: its events in emission order.
export interface Provider {
  streamEvents(task: AiTask, signal: AbortSignal): AsyncIterable<AiEvent>;
}

export type ConnectionCheck = (signal: AbortSignal) => Promise<ConnectionResult>;

export type ConnectionResult =
  | { result: 'ok' | 'auth-failed' | 'unreachable' | 'timeout' }
  | { result: 'http-error'; status: number };
