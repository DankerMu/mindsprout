import { inspect } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { generate } from '../../src/contexts/ai/application/generate';
import type { AiTask } from '../../src/contexts/ai/application/provider';
import { SUMMARY_SYSTEM_PROMPT } from '../../src/contexts/ai/application/summary-prompt';
import { ProviderOutputError } from '../../src/contexts/ai/domain/errors';
import {
  attempt,
  type CanonicalTurn,
  type ProviderHarness,
  summaryRequest,
} from './provider-transport';

// The Summary block of the shared Provider contract (ai-provider "The Summary task condenses
// earlier conversation", "A task carries its tools and prior messages", "Errors never leak provider
// detail or user input"). It runs the real summaryTask; provider-contract.ts spreads its scenarios
// in and calls it, passing its own wire check in, so this file never imports it.

export type SummaryScenarioName = 'summary' | 'summary-empty' | 'summary-call';

const PREVIOUS = '私密前情';
const TURNS = [
  { userText: '私密提问甲', assistantText: '私密回答甲' },
  { userText: '私密提问乙', assistantText: '私密回答乙' },
];
const CONTENT = [PREVIOUS, ...TURNS.flatMap((turn) => [turn.userText, turn.assistantText])];
const OVERRUN: CanonicalTurn = { texts: ['越界'], calls: [], end: 'natural' };

// Each scenario ends with a valid text turn past its expected stop, so an adapter that requests a
// second turn shows an extra request and text.
export const SUMMARY_SCENARIOS: Record<SummaryScenarioName, readonly CanonicalTurn[]> = {
  // Text only, ending on tool use: only the one-turn limit prevents turn 2.
  summary: [{ texts: ['摘要甲', '，摘要乙'], calls: [], end: 'tool-use' }, OVERRUN],
  'summary-empty': [{ calls: [], end: 'natural' }, OVERRUN],
  'summary-call': [
    {
      names: ['add_children'],
      calls: [{ parent: 'n1', children: [{ text: '子' }] }],
      end: 'natural',
    },
    OVERRUN,
  ],
};

const SAID = [
  { type: 'text', delta: '摘要甲' },
  { type: 'text', delta: '，摘要乙' },
];

type Wire = ProviderHarness['wire'];

// Every request of a real adapter: the Summary instruction, no tool keys, effort `low` on Claude,
// and the previous summary and each turn's texts exactly once, inside the one user message.
function expectSummaryWire(wire: Wire): void {
  if (wire === 'script') return;
  const claude = wire.protocol === 'claude';
  for (const { body } of wire.sent) {
    const messages = body.messages as { role: string; content: unknown }[];
    const system = claude ? (body.system as { text: string }[])[0]?.text : messages[0]?.content;
    expect(system).toBe(SUMMARY_SYSTEM_PROMPT);
    expect(Object.keys(body).filter((key) => key.startsWith('tool'))).toStrictEqual([]);
    if (claude) expect(body.output_config).toStrictEqual({ effort: 'low' });
    const user = messages.filter((message) => message.role === 'user');
    expect(user).toHaveLength(1);
    for (const once of CONTENT) {
      expect(JSON.stringify(body).split(once)).toHaveLength(2);
      expect(JSON.stringify(user[0])).toContain(once);
    }
  }
}

export function describeSummaryContract(
  name: string,
  makeHarness: (scenario: SummaryScenarioName) => ProviderHarness,
  expectTaskWire: (wire: Wire, task: AiTask) => void,
): void {
  describe(`${name} satisfies the Summary Provider contract`, () => {
    it('Summary is one turn; Summary sends no tools; Summary effort: one request, text in order', async () => {
      const harness = makeHarness('summary');
      const input = summaryRequest(PREVIOUS, TURNS);

      const { emitted, error } = await attempt(harness.provider.streamEvents(...input));

      expect(error).toBeUndefined();
      expect(emitted.filter((event) => event.type === 'text')).toStrictEqual(SAID);
      const tags = new Set(emitted.map((event) => event.type));
      expect([...tags].filter((tag) => !['text', 'usage', 'activity'].includes(tag))).toStrictEqual(
        [],
      );
      expect(harness.turnsRequested()).toBe(1);
      expectTaskWire(harness.wire, input[0]);
      expectSummaryWire(harness.wire);
    });

    it.each(['summary-empty', 'summary-call'] as const)(
      '%s: invalid output, nothing emitted, after one request',
      async (scenario) => {
        const harness = makeHarness(scenario);

        const { emitted, error } = await attempt(
          harness.provider.streamEvents(...summaryRequest(null, TURNS)),
        );

        expect(
          emitted.filter((event) => event.type === 'text' || event.type === 'op'),
        ).toStrictEqual([]);
        expect(error).toBeInstanceOf(ProviderOutputError);
        expect(harness.turnsRequested()).toBe(1);
      },
    );

    it('Summary logged without content: mode summary, and no previous summary, turn or reply text', async () => {
      const harness = makeHarness('summary');
      const log = { info: vi.fn() };

      const events = generate(harness.provider, ...summaryRequest(PREVIOUS, TURNS), {
        ...{ providerId: name, model: 'fixture', log },
      });
      const { emitted, error } = await attempt(events);

      expect(error).toBeUndefined();
      expect(emitted.filter((event) => event.type === 'text')).toStrictEqual(SAID);
      expect(log.info).toHaveBeenCalledOnce();
      expect(log.info.mock.calls[0]?.[0]).toMatchObject({
        ...{ event: 'ai.generate', mode: 'summary', attempts: 1, ops: 0, outcome: 'done' },
      });
      const logged = inspect(log.info.mock.calls, { depth: null });
      for (const secret of [...CONTENT, '摘要甲', '摘要乙']) expect(logged).not.toContain(secret);
    });
  });
}
