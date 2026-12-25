import type { ChatChanges } from './chat-history';
import type { TreeOp } from './tree-op';
import type { MindMap, MindNode, NodeId } from './types';

// Op source port of the map context (design D9). Type-only: adapters live in infrastructure/.

// One configuration read, independent of AI sessions. A failed or malformed answer rejects.
export interface AiStatus {
  read(): Promise<boolean>;
}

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

// One chat message's request input: the selection is taken at send time.
export interface ChatInput {
  mapId: MindMap['id'];
  message: string;
  title: string;
  roots: readonly MindNode[];
  selectedIds: readonly NodeId[];
}

// Browser events (D11). Generate, Grow and Import finish with done; Chat finishes with changes.
export type AiSourceEvent =
  | { type: 'op'; op: TreeOp }
  | { type: 'done'; truncated: boolean }
  | { type: 'text'; delta: string }
  | { type: 'changes'; changes: ChatChanges };

/**
 * Streams events in order; every op event carries a TreeOp validated by `parseTreeOp`. Chat yields
 * text and op events in arrival order; on normal completion its single last event is `changes`.
 * Each method's iterable ends in exactly one way:
 * - it returns normally after the operation completed;
 * - it returns normally because `signal` aborted (Stop or leave), whatever else happened, and
 *   then there is no terminal `done` or `changes` event;
 * - it throws one `GenerateError` whose code picks the notice.
 */
export interface AiSource {
  generate(input: GenerateInput, signal: AbortSignal): AsyncIterable<AiSourceEvent>;
  grow(input: GrowInput, signal: AbortSignal): AsyncIterable<AiSourceEvent>;
  importText(input: ImportInput, signal: AbortSignal): AsyncIterable<AiSourceEvent>;
  chat(input: ChatInput, signal: AbortSignal): AsyncIterable<AiSourceEvent>;
}
