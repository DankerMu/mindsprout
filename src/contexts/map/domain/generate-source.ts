import type { TreeOp } from './tree-op';
import type { MindNode, NodeId } from './types';

// Op source port of the map context (design D9). Type-only: adapters live in infrastructure/.

export interface GenerateInput {
  topic: string;
  rootId: NodeId;
}

export type GrowAction = 'expand' | 'reframe' | 'condense' | 'examples';

export interface GrowInput {
  action: GrowAction;
  targetId: NodeId;
  title: string;
  roots: readonly MindNode[];
}

/**
 * Streams TreeOps validated by `parseTreeOp`, in order. Each method's iterable ends in exactly
 * one way:
 * - it returns normally after the operation completed;
 * - it returns normally because `signal` aborted (Stop or leave), whatever else happened;
 * - it throws one `GenerateError` whose code picks the notice.
 */
export interface AiSource {
  generate(input: GenerateInput, signal: AbortSignal): AsyncIterable<TreeOp>;
  grow(input: GrowInput, signal: AbortSignal): AsyncIterable<TreeOp>;
}
