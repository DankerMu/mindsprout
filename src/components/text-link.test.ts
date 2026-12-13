import { describe, expect, it } from 'vitest';
import { textLinkClassName } from './text-link';

// The one text-link look shared by 返回导图列表 and the links of the credential forms. The
// expected list is the class string both carried before they shared it.
describe('textLinkClassName', () => {
  it('underlines the link in token colours and rings it on keyboard focus', () => {
    expect(textLinkClassName.split(' ')).toEqual([
      'rounded-sm',
      'font-medium',
      'text-foreground',
      'underline',
      'underline-offset-4',
      'outline-none',
      'hover:text-muted-foreground',
      'focus-visible:ring-3',
      'focus-visible:ring-ring/50',
    ]);
  });
});
