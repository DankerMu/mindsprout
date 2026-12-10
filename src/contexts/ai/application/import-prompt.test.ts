import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { SET_TITLE_TOOL_NAME, setTitleToolInputSchema } from '../domain/import-tool';
import { SET_TITLE_TOOL_DEFINITION } from './import-prompt';

describe('set_title wire tool definition', () => {
  it('deep-equals the literal wire definition', () => {
    expect(SET_TITLE_TOOL_DEFINITION).toStrictEqual({
      name: 'set_title',
      description: 'Set the title of the mind map, which is the text of its primary root.',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
        additionalProperties: false,
      },
    });
    expect(SET_TITLE_TOOL_DEFINITION.name).toBe(SET_TITLE_TOOL_NAME);
  });

  it('matches the zod tool input schema without `$schema` and `minLength`', () => {
    const json: Record<string, unknown> = { ...z.toJSONSchema(setTitleToolInputSchema) };
    const text = (json.properties as { text: { minLength?: number } }).text;

    expect(json.$schema).toBeDefined();
    expect(text.minLength).toBe(1);
    delete json.$schema;
    delete text.minLength;
    expect(SET_TITLE_TOOL_DEFINITION.inputSchema).toStrictEqual(json);
  });
});
