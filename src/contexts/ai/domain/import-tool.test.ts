import { describe, expect, it } from 'vitest';
import type { GenerationCaps } from './generate-tool';
import { IMPORT_CAPS, SET_TITLE_TOOL_NAME, setTitleToolInputSchema } from './import-tool';

describe('set_title tool input schema', () => {
  it.each(['读书笔记', ' padded '])('accepts non-empty text %j unchanged', (text) => {
    expect(setTitleToolInputSchema.parse({ text })).toStrictEqual({ text });
  });

  it.each([
    ['empty text', { text: '' }],
    ['an unknown field', { text: 'A', id: 'root' }],
    ['a missing text', {}],
    ['a non-string text', { text: 1 }],
    ['a non-object input', '读书笔记'],
    ['null', null],
  ])('rejects %s', (_label, input) => {
    expect(setTitleToolInputSchema.safeParse(input).success).toBe(false);
  });
});

describe('Import tool contract', () => {
  it('names the title tool set_title', () => {
    expect(SET_TITLE_TOOL_NAME).toBe('set_title');
  });

  it('caps Import at depth 4, 10 per parent and 200 in total', () => {
    const caps: Readonly<GenerationCaps> = IMPORT_CAPS;

    expect(caps).toStrictEqual({ depth: 4, perParent: 10, total: 200 });
  });
});
