import { expect, it, vi } from 'vitest';
import {
  attempt,
  call,
  counterIds,
  importRequest,
} from '../../../../tests/support/provider-transport';
import { MaterialError, ProviderOutputError, ProviderTransportError } from '../domain/errors';
import { generate } from './generate';
import { createImportAssembler } from './import-assembler';
import { RECORD_SEGMENT_TOOL, RECORD_VISUALS_TOOL } from './material-evidence';
import { parseMaterialInput } from './material-input';
import type { AiTask, Provider } from './provider';
import { runTurnLoop, type TurnEnd, type TurnItem } from './turn-loop';

const image = {
  kind: 'image',
  id: 1,
  page: 1,
  width: 32,
  height: 32,
  mediaType: 'image/png',
  bytes: Uint8Array.of(1),
};
const scan = parseMaterialInput({ kind: 'whole', pages: 1, parts: [image] });
const piece = parseMaterialInput({ kind: 'segment', segment: 1, pages: 1, parts: [image] });
const visuals = [{ id: 1, observation: 'private label' }];
const note = { segment: 1, summary: 'private summary', visuals };
const tool = (name: string, input: unknown): TurnItem => ({ type: 'tool-input', name, input });
const add = tool('add_children', call('root', 'a'));
const title = tool('set_title', { text: 'Book' });
const record = tool('record_segment', note);
const observe = tool('record_visuals', { visuals });

type Step = TurnItem | Error;
function setup(
  kind: 'segment' | 'map' | 'node',
  turns: Step[][],
  afterLoop?: (caller: AbortController) => void,
) {
  if (scan?.kind !== 'whole' || piece?.kind !== 'segment') throw Error('bad source');
  const caller = new AbortController();
  const [base] = importRequest(kind === 'segment' ? 'map' : kind, 'private input');
  const onSegment = vi.fn();
  const evidence = kind === 'segment' ? { segment: piece, onSegment } : { visuals: scan };
  const task: AiTask = {
    ...base,
    tools: kind === 'segment' ? [RECORD_SEGMENT_TOOL] : [RECORD_VISUALS_TOOL, ...base.tools],
    createAssembler: (idFactory) =>
      createImportAssembler({
        scope: kind === 'node' ? 'node' : 'map',
        targetId: 'target',
        idFactory,
        evidence,
      }),
  };
  const runTurn = vi.fn(async function* (): AsyncGenerator<TurnItem, TurnEnd> {
    const steps = await Promise.resolve(turns.shift());
    if (!steps) throw Error('unexpected model call');
    for (const step of steps) {
      if (step instanceof Error) throw step;
      yield step;
    }
    return (steps.length === 1 && steps[0] === observe && turns.length) || steps[0] === record
      ? 'tool-use'
      : 'natural';
  });
  const provider: Provider = {
    async *streamEvents(current, signal) {
      yield* runTurnLoop({ ...current, signal, runTurn, idFactory: counterIds('s') });
      afterLoop?.(caller);
    },
  };
  const log = { info: vi.fn() };
  const events = generate(provider, task, caller.signal, {
    providerId: 'test',
    model: 'test',
    log,
    material: true,
  });
  return { events, runTurn, onSegment, log };
}

it.each(['segment', 'node', 'map'] as const)(
  'rejects an empty %s without retrying',
  async (kind) => {
    const { events, runTurn, onSegment } = setup(kind, [[], []]);
    const result = await attempt(events);
    expect(result.error).toMatchObject({ code: 'material-incomplete' });
    expect(result.emitted).toEqual([]);
    expect(runTurn).toHaveBeenCalledTimes(1);
    expect(onSegment).not.toHaveBeenCalled();
  },
);

it.each(['segment', 'node', 'map'] as const)(
  'judges premature tree tools before the %s allowlist and schema',
  async (kind) => {
    for (const early of [add, title, tool('add_children', {})]) {
      const { events, runTurn, onSegment } = setup(kind, [[early], [early]]);
      const result = await attempt(events);
      expect(result.error).toMatchObject({ code: 'material-incomplete' });
      expect(result.emitted).toEqual([]);
      expect(runTurn).toHaveBeenCalledTimes(1);
      expect(onSegment).not.toHaveBeenCalled();
    }
  },
);

it('retains visual coverage over multiple turns and only emits the tree', async () => {
  const { events, runTurn, onSegment, log } = setup('node', [[observe], [add]]);
  const result = await attempt(events);
  expect(result.error).toBeUndefined();
  expect(result.emitted).toStrictEqual([
    {
      type: 'op',
      op: { op: 'add_children', parentId: 'target', children: [{ id: 's1', text: '节点 a' }] },
    },
  ]);
  expect(runTurn).toHaveBeenCalledTimes(2);
  expect(log.info).toHaveBeenCalledWith(expect.objectContaining({ attempts: 1, outcome: 'done' }));
  expect(onSegment).not.toHaveBeenCalled();
  expect(JSON.stringify(log.info.mock.calls)).not.toContain('private');
});

it.each(
  [[observe], [observe, title], [observe, observe, add], [tool('record_visuals', {})]].map(
    (steps) => ({ steps }),
  ),
)('rejects incomplete whole result %#', async ({ steps }) => {
  const { events, runTurn } = setup('map', [steps]);
  const result = await attempt(events);
  expect(result.error).toMatchObject({ code: 'material-incomplete' });
  expect(runTurn).toHaveBeenCalledTimes(1);
});

it('does not reuse visual observations from a failed attempt', async () => {
  const { events, runTurn } = setup('map', [
    [observe, new ProviderTransportError('offline')],
    [add],
  ]);
  const { error, emitted } = await attempt(events);
  expect(error).toMatchObject({ code: 'material-incomplete' });
  expect(emitted).toEqual([]);
  expect(runTurn).toHaveBeenCalledTimes(2);
});

it('releases one segment note only after the provider finishes, without an event', async () => {
  const { events, runTurn, onSegment, log } = setup('segment', [[record]], () => {
    expect(onSegment).not.toHaveBeenCalled();
  });
  const result = await attempt(events);
  expect(result).toEqual({ emitted: [], error: undefined });
  expect(runTurn).toHaveBeenCalledTimes(1);
  expect(onSegment.mock.calls).toEqual([[note]]);
  expect(JSON.stringify(log.info.mock.calls)).not.toContain('private');
});

it('publishes only the retry note when the provider fails after the loop', async () => {
  const revised = { ...note, summary: 'correction' };
  let failed = false;
  const { events, onSegment, runTurn } = setup(
    'segment',
    [[record], [tool('record_segment', revised)]],
    () => {
      if (!failed) {
        failed = true;
        throw new ProviderTransportError('offline');
      }
    },
  );
  expect(await attempt(events)).toEqual({ emitted: [], error: undefined });
  expect(runTurn).toHaveBeenCalledTimes(2);
  expect(onSegment.mock.calls).toEqual([[revised]]);
});

it('does not publish when the caller aborts after the last turn', async () => {
  const { events, onSegment, runTurn } = setup('segment', [[record]], (caller) => {
    caller.abort();
  });
  expect(await attempt(events)).toEqual({ emitted: [], error: undefined });
  expect(runTurn).toHaveBeenCalledTimes(1);
  expect(onSegment).not.toHaveBeenCalled();
});

it.each([[record, record], [tool('record_segment', {})]].map((steps) => ({ steps })))(
  'refuses invalid segment %# without publication',
  async ({ steps }) => {
    const { events, onSegment, runTurn } = setup('segment', [steps]);
    const { error, emitted } = await attempt(events);
    expect(error).toMatchObject({ code: 'material-incomplete' });
    expect(emitted).toEqual([]);
    expect(runTurn).toHaveBeenCalledTimes(1);
    expect(onSegment).not.toHaveBeenCalled();
  },
);

it.each([
  { kind: 'node', steps: [observe, title] },
  { kind: 'segment', steps: [tool('unknown', {})] },
  { kind: 'segment', steps: [new ProviderOutputError('bad wire JSON')] },
] as const)(
  'makes two attempts on invalid output before emission in $kind',
  async ({ kind, steps }) => {
    const { events, onSegment, runTurn } = setup(kind, [[...steps], [...steps]]);
    const { error, emitted } = await attempt(events);
    expect(error).toMatchObject({ code: 'invalid-output' });
    expect(emitted).toEqual([]);
    expect(runTurn).toHaveBeenCalledTimes(2);
    expect(onSegment).not.toHaveBeenCalled();
  },
);

it('does not let a direct assembler call bypass the evidence order', () => {
  if (scan?.kind !== 'whole' || piece?.kind !== 'segment') throw Error('bad source');
  for (const evidence of [{ visuals: scan }, { segment: piece, onSegment: vi.fn() }]) {
    const assembler = createImportAssembler({
      scope: 'map',
      targetId: 't',
      idFactory: counterIds('s'),
      evidence,
    });
    expect(() => assembler.assemble({ name: 'add_children', input: call('root', 'a') })).toThrow(
      MaterialError,
    );
    expect(assembler.accepted).toBe(0);
  }
});

it('never publishes on consumer return after a segment call', async () => {
  const usage = { type: 'usage', inputTokens: 5 } as const;
  const { events, onSegment, runTurn } = setup('segment', [[record, usage]]);
  expect(await events.next()).toEqual({ done: false, value: usage });
  await events.return();
  expect(onSegment).not.toHaveBeenCalled();
  expect(runTurn).toHaveBeenCalledTimes(1);
});

it('rejects an extra tree call after a segment note as an ordinary unoffered tool', async () => {
  const { events, onSegment, runTurn } = setup('segment', [
    [record, add],
    [record, add],
  ]);
  const result = await attempt(events);
  expect(result.error).toMatchObject({ code: 'invalid-output' });
  expect(result.emitted).toEqual([]);
  expect(onSegment).not.toHaveBeenCalled();
  expect(runTurn).toHaveBeenCalledTimes(2);
});

it('hands off a segment at most once and only after validated completion', () => {
  if (piece?.kind !== 'segment') throw Error('bad source');
  const onSegment = vi.fn();
  const assembler = createImportAssembler({
    scope: 'map',
    targetId: 't',
    idFactory: counterIds('s'),
    evidence: { segment: piece, onSegment },
  });
  assembler.assemble({ name: 'record_segment', input: note });
  assembler.publish?.();
  expect(onSegment).not.toHaveBeenCalled();
  assembler.validateEnd?.();
  assembler.publish?.();
  assembler.validateEnd?.();
  assembler.publish?.();
  expect(onSegment.mock.calls).toEqual([[note]]);
});

it('validates the segment tool name even for a direct call', () => {
  if (piece?.kind !== 'segment') throw Error('bad source');
  const assembler = createImportAssembler({
    scope: 'map',
    targetId: 't',
    idFactory: counterIds('s'),
    evidence: { segment: piece, onSegment: vi.fn() },
  });
  expect(() => assembler.assemble({ name: 'unknown', input: note })).toThrow(ProviderOutputError);
  expect(assembler.accepted).toBe(0);
});
