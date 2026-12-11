import type { ChatChanges } from './chat-history';
import type { TreeOp } from './tree-op';
import type { MindMap, MindNode, NodeId } from './types';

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

export type ImportScope = 'map' | 'node';

export interface ImportInput {
  text: string;
  scope: ImportScope;
  targetId: NodeId;
  title: string;
  roots: readonly MindNode[];
}

// The Session binding of one chat message: the selection is taken at send time.
export interface ChatInput {
  mapId: MindMap['id'];
  message: string;
  title: string;
  roots: readonly MindNode[];
  selectedIds: readonly NodeId[];
}

// One item of an AI source stream (design D11). Generate, Grow and Import yield only op events.
export type AiSourceEvent =
  | { type: 'op'; op: TreeOp }
  | { type: 'text'; delta: string }
  | { type: 'changes'; changes: ChatChanges };

/**
 * Streams events in order; every op event carries a TreeOp validated by `parseTreeOp`. Chat yields
 * text and op events in arrival order; on normal completion its single last event is `changes`.
 * Each method's iterable ends in exactly one way:
 * - it returns normally after the operation completed;
 * - it returns normally because `signal` aborted (Stop or leave), whatever else happened, and
 *   then Chat yields no `changes`;
 * - it throws one `GenerateError` whose code picks the notice.
 */
export interface AiSource {
  generate(input: GenerateInput, signal: AbortSignal): AsyncIterable<AiSourceEvent>;
  grow(input: GrowInput, signal: AbortSignal): AsyncIterable<AiSourceEvent>;
  importText(input: ImportInput, signal: AbortSignal): AsyncIterable<AiSourceEvent>;
  chat(input: ChatInput, signal: AbortSignal): AsyncIterable<AiSourceEvent>;
}
