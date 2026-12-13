import { describe, expect, it } from 'vitest';
import { cn } from './utils';

// The class-merge helper of the vendored components: clsx-style joining plus Tailwind conflict
// resolution, here over the semantic token names of `src/app/globals.css` (design D3).
describe('cn', () => {
  it('joins strings, objects and arrays and drops falsy values', () => {
    expect(
      cn('px-2', false, undefined, null, { 'py-1': true, hidden: false }, ['font-medium']),
    ).toBe('px-2 py-1 font-medium');
  });

  it('keeps the later of two classes that set the same property', () => {
    expect(cn('h-8 px-2.5', 'h-10')).toBe('px-2.5 h-10');
    expect(cn('bg-muted', 'bg-primary')).toBe('bg-primary');
    expect(cn('border-transparent', 'border-border')).toBe('border-border');
  });

  it('treats the semantic token names as colours, not as sizes', () => {
    expect(cn('text-sm', 'text-foreground')).toBe('text-sm text-foreground');
    expect(cn('text-muted-foreground', 'text-node-red-foreground')).toBe(
      'text-node-red-foreground',
    );
    expect(cn('bg-background', 'bg-node-purple')).toBe('bg-node-purple');
  });
});
