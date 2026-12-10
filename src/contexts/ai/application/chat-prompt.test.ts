import { expect, it } from 'vitest';
import { CHAT_TOOL_DEFINITIONS } from './chat-prompt';

function schemasIn(value: unknown): Record<string, unknown>[] {
  if (typeof value !== 'object' || value === null) return [];
  const record = value as Record<string, unknown>;
  return [record, ...Object.values(record).flatMap(schemasIn)];
}

it('offers the four Chat tools once each, by the names the assembler dispatches on', () => {
  expect(CHAT_TOOL_DEFINITIONS.map((tool) => tool.name)).toStrictEqual([
    'add_children',
    'update_node',
    'delete_node',
    'move_node',
  ]);
});

it('keeps every wire schema within Claude strict tool rules', () => {
  const schemas = CHAT_TOOL_DEFINITIONS.flatMap((tool) => schemasIn(tool.inputSchema));
  const objects = schemas.filter((schema) => schema.type === 'object');

  expect(objects).toHaveLength(5);
  for (const schema of objects) {
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(schema.properties as object)).toEqual(
      expect.arrayContaining(schema.required as string[]),
    );
  }
  for (const schema of schemas) {
    expect(Object.keys(schema)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/^(minLength|maxLength|minimum|maximum)$/)]),
    );
  }
});

it('lists the six colour tokens, nullable only where update_node clears', () => {
  const [add, update] = CHAT_TOOL_DEFINITIONS;
  const tokens = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];

  expect(add?.inputSchema).toMatchObject({
    properties: { children: { items: { properties: { color: { enum: tokens } } } } },
  });
  expect(update?.inputSchema).toMatchObject({
    properties: { color: { anyOf: [{ enum: tokens }, { type: 'null' }] } },
  });
});
