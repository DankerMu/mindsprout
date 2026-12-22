import { describe, expectTypeOf, it } from 'vitest';
import type { ExportColor, ExportNode } from './read-model';

// read-model.ts is type-only; these assertions are checked by `pnpm typecheck` (tsc), not at runtime.
describe('export read model', () => {
  it('ExportColor is exactly the six semantic tokens', () => {
    expectTypeOf<ExportColor>().toEqualTypeOf<
      'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple'
    >();
  });

  it('ExportNode carries id, title, optional note and colour, and children; no collapsed, no position', () => {
    expectTypeOf<ExportNode>().toEqualTypeOf<{
      id: string;
      title: string;
      note?: string;
      color?: ExportColor;
      children: ExportNode[];
    }>();
  });
});
