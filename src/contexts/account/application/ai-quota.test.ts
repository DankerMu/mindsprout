import { expectTypeOf, it } from 'vitest';
import type { ConsumeAiQuota } from './ai-quota';

it('accepts a user, ledger mode, limit and caller-injected time', () => {
  expectTypeOf<ConsumeAiQuota>().toEqualTypeOf<
    (
      userId: string,
      mode: 'generate' | 'grow',
      limit: number,
      at: Date,
    ) => Promise<'counted' | 'exceeded'>
  >();
});
