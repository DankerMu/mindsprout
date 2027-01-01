import { describe, expectTypeOf, it } from 'vitest';
import type { ChatChanges } from './chat-history';
import type {
  AiStatus,
  MaterialInput,
  MaterialPlan,
  AiSourceEvent,
  ChatInput,
  GenerateInput,
  GrowAction,
  GrowInput,
  ImportInput,
  ImportScope,
  AiSource,
} from './generate-source';
import type { TreeOp } from './tree-op';
import type { MindMap, MindNode, NodeId } from './types';

// generate-source.ts is type-only; these assertions are checked by `pnpm typecheck` (tsc), not at runtime.
describe('generate source port', () => {
  it('reads AI configuration independently of an AI session', () => {
    expectTypeOf<AiStatus>().toEqualTypeOf<{ read(): Promise<boolean> }>();
  });

  it('GenerateInput is exactly the topic and the primary root id', () => {
    expectTypeOf<GenerateInput>().toEqualTypeOf<{ topic: string; rootId: NodeId }>();
  });

  it('GrowAction is the map-owned grow action union', () => {
    expectTypeOf<GrowAction>().toEqualTypeOf<'expand' | 'reframe' | 'condense' | 'examples'>();
  });

  it('GrowInput carries the action, target, title and complete in-memory forest', () => {
    expectTypeOf<GrowInput>().toEqualTypeOf<{
      action: GrowAction;
      targetId: NodeId;
      title: string;
      roots: readonly MindNode[];
    }>();
  });

  it('ImportInput carries the text, scope, target, title and complete in-memory forest', () => {
    expectTypeOf<ImportScope>().toEqualTypeOf<'map' | 'node'>();
    expectTypeOf<ImportInput>().toEqualTypeOf<{
      text: string;
      scope: ImportScope;
      targetId: NodeId;
      title: string;
      roots: readonly MindNode[];
    }>();
  });

  it('ChatInput carries the map id, message, title, complete forest and selected ids', () => {
    expectTypeOf<ChatInput>().toEqualTypeOf<{
      mapId: MindMap['id'];
      message: string;
      title: string;
      roots: readonly MindNode[];
      selectedIds: readonly NodeId[];
    }>();
  });

  it('AiSourceEvent includes non-chat completion separately from chat changes', () => {
    expectTypeOf<AiSourceEvent>().toEqualTypeOf<
      | { type: 'op'; op: TreeOp }
      | { type: 'done'; truncated: boolean }
      | { type: 'text'; delta: string }
      | { type: 'changes'; changes: ChatChanges }
    >();
  });

  it('AiSource streams events for Generate, Grow, Import and Chat under the caller signal', () => {
    expectTypeOf<keyof AiSource>().toEqualTypeOf<
      'generate' | 'grow' | 'importText' | 'planMaterial' | 'chat'
    >();
    expectTypeOf<AiSource['planMaterial']>().toEqualTypeOf<
      (input: MaterialInput, signal: AbortSignal) => Promise<MaterialPlan>
    >();
    expectTypeOf<ImportInput & { file: File }>().not.toExtend<MaterialInput>();
    expectTypeOf<AiSource['generate']>().toEqualTypeOf<
      (input: GenerateInput, signal: AbortSignal) => AsyncIterable<AiSourceEvent>
    >();
    expectTypeOf<AiSource['grow']>().toEqualTypeOf<
      (input: GrowInput, signal: AbortSignal) => AsyncIterable<AiSourceEvent>
    >();
    expectTypeOf<AiSource['importText']>().toEqualTypeOf<
      (input: ImportInput, signal: AbortSignal) => AsyncIterable<AiSourceEvent>
    >();
    expectTypeOf<AiSource['chat']>().toEqualTypeOf<
      (input: ChatInput, signal: AbortSignal) => AsyncIterable<AiSourceEvent>
    >();
  });
});
