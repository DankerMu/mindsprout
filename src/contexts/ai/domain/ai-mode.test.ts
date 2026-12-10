import { expectTypeOf, it } from 'vitest';
import type { AiMode, GrowAction } from './ai-mode';

it('defines the AI modes and Grow actions accepted by the protocol', () => {
  expectTypeOf<AiMode>().toEqualTypeOf<'generate' | 'grow' | 'chat' | 'summary'>();
  expectTypeOf<GrowAction>().toEqualTypeOf<'expand' | 'reframe' | 'condense' | 'examples'>();
});
