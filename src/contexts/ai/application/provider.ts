import type { NodeId, TreeOp } from '../acl/map';

export interface GenerateRequest {
  topic: string;
  // The map's primary root: the target of the model's `root` parent.
  rootId: NodeId;
  signal: AbortSignal;
}

// One attempt: validated add_children ops with server ids, in emission order.
export interface Provider {
  streamOps(request: GenerateRequest): AsyncIterable<TreeOp>;
}

export type ConnectionCheck = (signal: AbortSignal) => Promise<ConnectionResult>;

export type ConnectionResult =
  | { result: 'ok' | 'auth-failed' | 'unreachable' | 'timeout' }
  | { result: 'http-error'; status: number };
