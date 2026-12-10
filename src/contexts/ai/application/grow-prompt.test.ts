import { describe, expect, it } from 'vitest';
import { opsOf } from '../../../../tests/support/provider-transport';
import { z } from 'zod';
import type { TreeOp } from '../acl/map';
import type { GrowRequest } from '../domain/grow-request';
import { growChildrenToolInputSchema, keepChildrenToolInputSchema } from '../domain/grow-tool';
import { GenerationError, generate } from './generate';
import { GROW_SYSTEM_PROMPTS, GROW_TOOL_DEFINITIONS, growTask } from './grow-prompt';
import { renderOutline } from './outline';
import type { AiEvent, Provider } from './provider';
import { runTurnLoop, type TurnEnd, type TurnItem } from './turn-loop';

const ACTIONS = ['expand', 'reframe', 'condense', 'examples'] as const;

const REQUEST: GrowRequest = {
  action: 'expand',
  targetId: 'private-floating-target',
  title: 'Private map title',
  roots: [
    {
      id: 'private-primary',
      text: 'Private primary root',
      children: [{ id: 'private-primary-child', text: 'Private primary child', children: [] }],
    },
    {
      id: 'private-floating-target',
      text: 'Private floating target',
      children: [
        { id: 'private-n1', text: 'Private child one', children: [] },
        { id: 'private-n2', text: 'Private child two', children: [] },
        { id: 'private-n3', text: 'Private child three', children: [] },
      ],
    },
  ],
};

function jsonSchemaWithoutUnsupportedKeywords(schema: z.ZodType): unknown {
  const serialized = JSON.stringify(z.toJSONSchema(schema), (key, value: unknown) =>
    key === '$schema' || key === 'minLength' ? undefined : value,
  );
  return JSON.parse(serialized) as unknown;
}

async function outcome(stream: AsyncIterable<AiEvent>) {
  const ops: TreeOp[] = [];
  try {
    for await (const op of opsOf(stream)) ops.push(op);
  } catch (error) {
    return { ops, error };
  }
  return { ops, error: undefined };
}

describe('Grow instructions (ai-provider "Grow instruction content")', () => {
  it('states every shared protocol constraint for all four actions', () => {
    for (const action of ACTIONS) {
      const instruction = GROW_SYSTEM_PROMPTS[action];
      const toolName = GROW_TOOL_DEFINITIONS[action].name;
      for (const anchor of [
        `Make changes only through the \`${toolName}\` tool.`,
        'Call the tool exactly once.',
        'at most 40 characters',
        'no paragraphs',
        'in the language of the map',
        'Do not repeat a node that already exists anywhere in the outline.',
        '<depth> [cN] <text>',
        '<<TARGET>>',
      ]) {
        expect(instruction, `${action}: ${anchor}`).toContain(anchor);
      }
    }
  });

  it.each(ACTIONS)('%s requires unencoded plain-text tool arguments', (action) => {
    expect(GROW_SYSTEM_PROMPTS[action]).toContain(
      'Tool `text` arguments are unencoded plain text; when copying outline text, restore the original characters instead of copying outline escape sequences.',
    );
  });

  it.each([
    ['expand', ['3–7 mutually exclusive children that break down the target']],
    [
      'reframe',
      [
        '3–7 children that break down the target along a different dimension from its current children',
      ],
    ],
    [
      'condense',
      [
        'Keep the essential children',
        'drop redundant or overlapping ones',
        'optionally shorten kept texts',
        'only by their `[cN]` alias',
        'outline `[c1]` maps to wire `"id":"c1"` without brackets',
      ],
    ],
    ['examples', ['2–4 concrete, specific examples of the target']],
  ] as const)('%s states its action content rule', (action, anchors) => {
    for (const anchor of anchors) expect(GROW_SYSTEM_PROMPTS[action]).toContain(anchor);
  });
});

describe('growTask', () => {
  it.each(ACTIONS)('builds the exact %s AiTask from whole-outline metadata', (action) => {
    const { createAssembler, ...fields } = growTask(action, REQUEST);
    const outline = renderOutline(REQUEST.title, REQUEST.roots, {
      form: 'target',
      targetId: REQUEST.targetId,
    });

    expect(typeof createAssembler).toBe('function');
    expect(fields).toStrictEqual({
      mode: 'grow',
      action,
      system: GROW_SYSTEM_PROMPTS[action],
      user: outline.text,
      tools: [GROW_TOOL_DEFINITIONS[action]],
      maxTurns: 1,
      effort: 'low',
      subject: 'Private floating target',
      aliases: ['c1', 'c2', 'c3'],
      text: 'none',
      limit: 'total',
    });

    const fixedRequestText = `${fields.system}\n${JSON.stringify(fields.tools)}`;
    for (const privateText of [
      REQUEST.title,
      'Private primary root',
      'Private primary child',
      'Private floating target',
      'Private child one',
      'Private child two',
      'Private child three',
      REQUEST.targetId,
    ]) {
      expect(fixedRequestText).not.toContain(privateText);
    }
  });

  it('rejects a target absent from the outline', () => {
    expect(() => growTask('expand', { ...REQUEST, targetId: 'missing-target' })).toThrow(
      'Grow target must exist in the outline',
    );
  });

  it('keeps the original target when the request changes before assembler creation', () => {
    const request: GrowRequest = { ...REQUEST, action: 'reframe' };
    const task = growTask('reframe', request);
    request.targetId = 'private-primary';

    const assembler = task.createAssembler(() => 'fresh-id');

    const call = { name: 'replace_children', input: { children: [{ text: 'new child' }] } };
    expect(assembler.assemble(call)).toStrictEqual([
      {
        op: 'replace_children',
        parentId: 'private-floating-target',
        children: [{ id: 'fresh-id', text: 'new child' }],
      },
    ]);
    expect(assembler.accepted).toBe(1);
  });

  it('condenses the floating target by aliases in current-child order', () => {
    const task = growTask('condense', { ...REQUEST, action: 'condense' });
    const assembler = task.createAssembler(() => 'unused-server-id');

    const input = { keep: [{ id: 'c1', text: 'new' }, { id: 'c3' }] };
    expect(assembler.assemble({ name: 'keep_children', input })).toStrictEqual([
      { op: 'update_node', id: 'private-n1', text: 'new' },
      { op: 'delete_node', id: 'private-n2' },
    ]);
    expect(assembler.accepted).toBe(1);
  });

  it('creates independent first-call assemblers for separate attempts', () => {
    const task = growTask('expand', REQUEST);

    for (const id of ['first-attempt-id', 'retry-attempt-id']) {
      const assembler = task.createAssembler(() => id);
      const input = { children: [{ text: 'new child' }] };
      expect(assembler.assemble({ name: 'add_children', input })).toStrictEqual([
        {
          op: 'add_children',
          parentId: REQUEST.targetId,
          children: [{ id, text: 'new child' }],
        },
      ]);
      expect(assembler.accepted).toBe(1);
    }
  });

  it('retries an invalid first call once without letting its second call rescue the attempt', async () => {
    const task = growTask('condense', REQUEST);
    const turns: number[] = [];
    const logs: object[] = [];
    const provider: Provider = {
      async *streamEvents(attemptTask, signal) {
        yield* runTurnLoop({
          signal,
          idFactory: () => 'unused-server-id',
          createAssembler: attemptTask.createAssembler,
          maxTurns: attemptTask.maxTurns,
          tools: attemptTask.tools,
          text: attemptTask.text,
          runTurn: (turn): AsyncIterator<TurnItem, TurnEnd> => {
            turns.push(turn);
            const inputs = [{ keep: [{ id: 'c9' }] }, { keep: [{ id: 'c1' }] }];
            let index = 0;
            return {
              next: () => {
                if (index < inputs.length) {
                  const input = inputs[index];
                  index += 1;
                  return Promise.resolve({
                    done: false as const,
                    value: { type: 'tool-input' as const, name: 'keep_children', input },
                  });
                }
                return Promise.resolve({ done: true as const, value: 'tool-use' as const });
              },
            };
          },
        });
      },
    };

    const result = await outcome(
      generate(provider, task, new AbortController().signal, {
        providerId: 'test-provider',
        model: 'test-model',
        log: { info: (fields) => logs.push(fields) },
      }),
    );

    expect(result.ops).toStrictEqual([]);
    expect(result.error).toBeInstanceOf(GenerationError);
    expect((result.error as GenerationError).code).toBe('invalid-output');
    expect(turns).toStrictEqual([1, 1]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ attempts: 2, ops: 0, outcome: 'invalid-output', mode: 'grow' });
  });
});

describe('Grow wire tool definitions', () => {
  it('deep-equals the three literal tool wire definitions', () => {
    const addChildren = {
      name: 'add_children',
      description: 'Add a flat list of children under the target node of the mind map.',
      inputSchema: {
        type: 'object',
        properties: {
          children: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              properties: { text: { type: 'string' } },
              required: ['text'],
              additionalProperties: false,
            },
          },
        },
        required: ['children'],
        additionalProperties: false,
      },
    } as const;

    expect(GROW_TOOL_DEFINITIONS).toStrictEqual({
      expand: addChildren,
      reframe: {
        name: 'replace_children',
        description: 'Replace all children of the target node with a flat list of new children.',
        inputSchema: addChildren.inputSchema,
      },
      condense: {
        name: 'keep_children',
        description:
          'Keep selected direct children of the target, optionally replacing their text.',
        inputSchema: {
          type: 'object',
          properties: {
            keep: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                properties: { id: { type: 'string' }, text: { type: 'string' } },
                required: ['id'],
                additionalProperties: false,
              },
            },
          },
          required: ['keep'],
          additionalProperties: false,
        },
      },
      examples: addChildren,
    });
  });

  it.each([
    ['expand', growChildrenToolInputSchema],
    ['reframe', growChildrenToolInputSchema],
    ['condense', keepChildrenToolInputSchema],
    ['examples', growChildrenToolInputSchema],
  ] as const)('%s wire schema matches its strict Zod schema', (action, schema) => {
    expect(GROW_TOOL_DEFINITIONS[action].inputSchema).toStrictEqual(
      jsonSchemaWithoutUnsupportedKeywords(schema),
    );
  });

  it('uses no server count maximum, action minimum or 40-character cap', () => {
    const wire = JSON.stringify(GROW_TOOL_DEFINITIONS);

    expect(wire).not.toContain('maxItems');
    expect(wire).not.toContain('minLength');
    expect(wire).not.toContain('maxLength');
    expect(wire).not.toContain('3–7');
    expect(wire).not.toContain('2–4');
  });
});
