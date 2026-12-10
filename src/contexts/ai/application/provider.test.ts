import { describe, expectTypeOf, it } from 'vitest';
import type { NodeId, TreeOp } from '../acl/map';
import type { AiMode, GrowAction } from '../domain/ai-mode';
import type { OpAssembler } from './op-assembler';
import type { AiEvent, AiTask, Provider } from './provider';

// provider.ts is type-only; these assertions are checked by `pnpm typecheck` (tsc), not at runtime.
describe('Provider port', () => {
  it('AiTask carries the instruction, wire tools, assembly policy and mock script inputs', () => {
    expectTypeOf<AiTask>().toEqualTypeOf<{
      mode: AiMode;
      action?: GrowAction;
      system: string;
      user: string;
      messages?: readonly { role: 'user' | 'assistant'; text: string }[];
      tools: readonly {
        name: string;
        description: string;
        inputSchema: { type: 'object'; [keyword: string]: unknown };
      }[];
      createAssembler: (idFactory: () => NodeId) => OpAssembler;
      maxTurns: number;
      effort: 'low' | 'medium';
      subject: string;
      aliases: readonly string[];
      text: 'none' | 'stream' | 'collect';
      limit: 'total' | 'idle';
    }>();
  });

  it('Provider exposes only streamEvents, an async stream of AiEvents', () => {
    expectTypeOf<keyof Provider>().toEqualTypeOf<'streamEvents'>();
    expectTypeOf<Provider['streamEvents']>().toEqualTypeOf<
      (task: AiTask, signal: AbortSignal) => AsyncIterable<AiEvent>
    >();
  });

  it('AiEvent is an op, a reply text delta, a turn usage or an activity event', () => {
    expectTypeOf<AiEvent>().toEqualTypeOf<
      | { type: 'op'; op: TreeOp }
      | { type: 'text'; delta: string }
      | { type: 'usage'; inputTokens: number }
      | { type: 'activity' }
    >();
  });
});
