import { describe, expectTypeOf, it } from 'vitest';
import type { GenerateInput, GrowAction, GrowInput, AiSource } from './generate-source';
import type { TreeOp } from './tree-op';
import type { MindNode, NodeId } from './types';

// generate-source.ts is type-only; these assertions are checked by `pnpm typecheck` (tsc), not at runtime.
describe('generate source port', () => {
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

  it('AiSource streams TreeOps for Generate and Grow under the caller signal', () => {
    expectTypeOf<keyof AiSource>().toEqualTypeOf<'generate' | 'grow'>();
    expectTypeOf<AiSource['generate']>().toEqualTypeOf<
      (input: GenerateInput, signal: AbortSignal) => AsyncIterable<TreeOp>
    >();
    expectTypeOf<AiSource['grow']>().toEqualTypeOf<
      (input: GrowInput, signal: AbortSignal) => AsyncIterable<TreeOp>
    >();
  });
});
