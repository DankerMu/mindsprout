import { inspect } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import type { TreeOp } from '../../src/contexts/ai/acl/map';
import { generate } from '../../src/contexts/ai/application/generate';
import { IMPORT_SYSTEM_PROMPTS } from '../../src/contexts/ai/application/import-prompt';
import type { AiTask } from '../../src/contexts/ai/application/provider';
import type { ImportScope } from '../../src/contexts/ai/domain/ai-mode';
import {
  attempt,
  call,
  type CanonicalTurn,
  collectOps,
  importRequest,
  opsOf,
  type ProviderHarness,
  ROOT_ID,
} from './provider-transport';

// The Import block of the shared Provider contract (ai-provider "Import runs until the model
// stops", "Every adapter honours the same provider contract"). It runs the real importTask in
// both scopes; provider-contract.ts spreads its scenarios in and calls it, and passes its own wire
// check in so this file never imports provider-contract.ts.

export type ImportScenarioName = `import-${ImportScope}` | 'import-endless';

const SCOPES = ['map', 'node'] as const;
// The whole pasted text: one line, so it is also the subject.
const PASTED = '机密材料';

// Turn 1 writes text beside its calls, which a `none` task discards; turn 2 gives every
// first-level node a child and still ends on tool use, so another turn follows; turn 3 ends
// naturally. Turn 4 is a valid call: an adapter that overruns shows an extra op and request.
function importTurns(titled: boolean): CanonicalTurn[] {
  const first = call('root', 'a', 'b');
  const opening = titled
    ? { names: ['set_title', 'add_children'], calls: [{ text: '导入标题' }, first] }
    : { calls: [first] };
  return [
    { texts: ['先说明'], ...opening, end: 'tool-use' },
    { calls: [call('a', 'a1'), call('b', 'b1')], end: 'tool-use' },
    { calls: [call('a1', 'a2')], end: 'natural' },
    { calls: [call('root', 'z')], end: 'tool-use' },
  ];
}

export const IMPORT_SCENARIOS: Record<ImportScenarioName, readonly CanonicalTurn[]> = {
  'import-map': importTurns(true),
  'import-node': importTurns(false),
  // Nine tool-use turns within every Import bound: only the 8-turn limit stops it.
  'import-endless': [
    { calls: [call('root', 'a')], end: 'tool-use' },
    ...Array.from({ length: 8 }, (_, i): CanonicalTurn => {
      return { calls: [call('a', `a${String(i + 1)}`)], end: 'tool-use' };
    }),
  ],
};

const TARGET = { map: ROOT_ID, node: 'grow-target' } as const;

function added(parentId: string, ...children: [id: string, text: string][]): TreeOp {
  return { op: 'add_children', parentId, children: children.map(([id, text]) => ({ id, text })) };
}

// The ops of `import-<scope>` with the harness's `srv-` ids, the same for every adapter.
function expectedOps(scope: ImportScope): TreeOp[] {
  const title: TreeOp[] =
    scope === 'map' ? [{ op: 'update_node', id: ROOT_ID, text: '导入标题' }] : [];
  return [
    ...title,
    added(TARGET[scope], ['srv-1', '节点 a'], ['srv-2', '节点 b']),
    added('srv-1', ['srv-3', '节点 a1']),
    added('srv-2', ['srv-4', '节点 b1']),
    added('srv-3', ['srv-5', '节点 a2']),
  ];
}

const IMPORT_TOOLS = { map: ['set_title', 'add_children'], node: ['add_children'] } as const;

type Wire = ProviderHarness['wire'];

// Every request of a real adapter: the scope's tools only, the scope's instruction, the pasted
// text once and only in the user turn, and on Claude effort `medium`.
function expectImportWire(wire: Wire, scope: ImportScope): void {
  if (wire === 'script') return;
  const claude = wire.protocol === 'claude';
  for (const { body, text } of wire.sent) {
    const tools = body.tools as { name?: string; function?: { name: string } }[];
    expect(tools.map((tool) => tool.name ?? tool.function?.name)).toStrictEqual(
      IMPORT_TOOLS[scope],
    );
    const messages = body.messages as { role: string; content: unknown }[];
    const system = claude ? (body.system as { text: string }[])[0]?.text : messages[0]?.content;
    expect(system).toBe(IMPORT_SYSTEM_PROMPTS[scope]);
    expect(JSON.stringify(body).split(PASTED)).toHaveLength(2);
    const user = messages[claude ? 0 : 1];
    expect(user?.role).toBe('user');
    expect(JSON.stringify(user)).toContain(PASTED);
    if (scope === 'node') expect(text).not.toContain('set_title');
    if (claude) expect(body.output_config).toStrictEqual({ effort: 'medium' });
  }
}

export function describeImportContract(
  name: string,
  makeHarness: (scenario: ImportScenarioName) => ProviderHarness,
  expectTaskWire: (wire: Wire, task: AiTask) => void,
): void {
  describe(`${name} satisfies the Import Provider contract`, () => {
    it.each(SCOPES)(
      'Same Import contract (%s scope): text discarded, past the skeleton, natural end after 3 turns',
      async (scope) => {
        const harness = makeHarness(`import-${scope}`);
        const input = importRequest(scope, PASTED);

        const result = await attempt(collectOps(harness.provider, input));

        expect(result).toStrictEqual({ emitted: expectedOps(scope), error: undefined });
        expect(harness.turnsRequested()).toBe(3);
        expectTaskWire(harness.wire, input[0]);
        expectImportWire(harness.wire, scope);
      },
    );

    it.each(SCOPES)('Import turn limit (%s scope): no ninth turn, 8 ops kept', async (scope) => {
      const harness = makeHarness('import-endless');

      const result = await attempt(collectOps(harness.provider, importRequest(scope, PASTED)));

      expect(result.error).toBeUndefined();
      expect(result.emitted).toHaveLength(8);
      expect(harness.turnsRequested()).toBe(8);
    });

    it.each(SCOPES)('Import logged without pasted text (%s scope)', async (scope) => {
      const harness = makeHarness(`import-${scope}`);
      const log = { info: vi.fn() };

      const events = generate(harness.provider, ...importRequest(scope, PASTED), {
        ...{ providerId: name, model: 'fixture', log },
      });
      const result = await attempt(opsOf(events));

      expect(result).toStrictEqual({ emitted: expectedOps(scope), error: undefined });
      expect(log.info).toHaveBeenCalledOnce();
      expect(log.info.mock.calls[0]?.[0]).toMatchObject({
        event: 'ai.generate',
        mode: 'import',
        attempts: 1,
        ops: expectedOps(scope).length,
        outcome: 'done',
      });
      expect(inspect(log.info.mock.calls, { depth: null })).not.toContain(PASTED);
    });
  });
}
