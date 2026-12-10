import { expectTypeOf, it } from 'vitest';
import type { AiMode, GrowAction, ImportScope } from './ai-mode';

it('defines the AI modes, Grow actions and Import scopes accepted by the protocol', () => {
  expectTypeOf<AiMode>().toEqualTypeOf<'generate' | 'grow' | 'chat' | 'summary' | 'import'>();
  expectTypeOf<GrowAction>().toEqualTypeOf<'expand' | 'reframe' | 'condense' | 'examples'>();
  expectTypeOf<ImportScope>().toEqualTypeOf<'map' | 'node'>();
});
