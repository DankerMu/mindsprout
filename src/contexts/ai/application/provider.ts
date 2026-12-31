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
  // Prior messages (design D3), sent in order before `user`; never part of `system`. Generate and
  // Grow carry none, and an empty list is sent as none.
  messages?: readonly { role: 'user' | 'assistant'; text: string }[];
  tools: readonly ToolDefinition[];
  createAssembler: (idFactory: () => NodeId) => OpAssembler;
  maxTurns: number;
  effort: 'low' | 'medium';
  subject: string;
  aliases: readonly string[];
  // Model reply text: discarded (`none`), or forwarded as `text` events in arrival order. `stream`
  // and `collect` differ only in generate(): a collect attempt's text waits for its normal end.
  text: 'none' | 'stream' | 'collect';
  // The time limit generate() applies (design D9): `total` runs from the start and spans the
  // retry; `idle` restarts on every adapter event. Both use the same 120 s constant.
  limit: 'total' | 'idle';
}

// One event of an attempt (design D3): a validated op with server ids; a reply text delta, only
// for a task whose text is not `none`; the input token count of one model turn, cached input
// included, only when the provider reports one; or one chunk received from the provider, before
// any buffering. usage and activity carry no request or reply text.
export type AiEvent =
  | { type: 'op'; op: TreeOp }
  | { type: 'text'; delta: string }
  | { type: 'usage'; inputTokens: number }
  | { type: 'activity' };

// One attempt: its events in emission order.
export interface Provider<Task = AiTask> {
  streamEvents: (task: Task, signal: AbortSignal) => AsyncIterable<AiEvent>;
}

export type ConnectionCheck = (signal: AbortSignal) => Promise<ConnectionResult>;

export type ConnectionResult =
  | { result: 'ok' | 'auth-failed' | 'unreachable' | 'timeout' }
  | { result: 'http-error'; status: number };
