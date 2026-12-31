import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  attempt,
  call,
  counterIds,
  materialRequest,
  ROOT_ID,
} from '../../../../../tests/support/provider-transport';
import { generate } from '../../application/generate';
import { materialImportTask, type MaterialTask } from '../../application/import-prompt';
import { parseMaterialInput } from '../../application/material-input';
import { ProviderOutputError } from '../../domain/errors';
import { createMockProvider, type MockScript, mockScriptFor } from './mock';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  const fetch = globalThis.fetch;
  vi.unstubAllGlobals();
  expect(fetch).not.toHaveBeenCalled();
});

async function run(task: MaterialTask, script?: MockScript, signal = new AbortController().signal) {
  const provider = createMockProvider({
    idFactory: counterIds('id-'),
    delayMs: 0,
    ...(script && { script }),
  });
  const log = { info: vi.fn() };
  const onTruncation = vi.fn();
  const { emitted, error } = await attempt(
    generate(provider, task, signal, {
      log,
      providerId: 'mock',
      model: 'mock',
      onTruncation,
    }),
  );
  const turns = emitted.filter((event) => event.type === 'usage').length;
  const ops = emitted.flatMap((event) => (event.type === 'op' ? [event.op] : []));
  expect(JSON.stringify([emitted, log.info.mock.calls])).not.toContain('private');
  expect(emitted).toHaveLength(turns + ops.length);
  return { ops, turns, error, onTruncation };
}

it.each(['map', 'node'] as const)(
  'emits the complete %s tree after visual evidence',
  async (scope) => {
    const task = materialRequest(scope);
    const one = await run(task);
    expect(one.error).toBeUndefined();
    expect(one.turns).toBe(2);
    expect(one.ops).toHaveLength(scope === 'map' ? 7 : 6);
    expect(one.ops[0]).toMatchObject(
      scope === 'map'
        ? { op: 'update_node', id: ROOT_ID, text: '导入示例' }
        : { op: 'add_children', parentId: ROOT_ID },
    );
    expect(one.onTruncation).toHaveBeenCalledWith(false);
    expect((await run(task)).ops).toStrictEqual(one.ops);
  },
);

const target = (scope: 'map' | 'node') => ({
  scope,
  targetId: ROOT_ID,
  title: 'private',
  roots: [{ id: ROOT_ID, text: 'private', children: [] }],
});

it('publishes one stable segment note with ordered original image ids but no evidence event', async () => {
  const sink = vi.fn();
  const task = materialRequest('segment', sink);
  for (let n = 1; n <= 2; n++) {
    const result = await run(task);
    expect(result.error).toBeUndefined();
    expect(result.turns).toBe(1);
    expect(result.ops).toEqual([]);
    expect(sink).toHaveBeenCalledTimes(n);
    expect(sink).toHaveBeenLastCalledWith({
      segment: 1,
      summary: '第 1 段摘要',
      visuals: [
        { id: 1, observation: '图像尺寸 1 × 1' },
        { id: 3, observation: '图像尺寸 1 × 1' },
      ],
    });
  }
});

it.each(['map', 'node'] as const)(
  'keeps %s marker-like source text inert during extraction',
  async (scope) => {
    const sink = vi.fn();
    const part = {
      id: 8,
      kind: 'text',
      text: 'mock:refused\n[segment 1]\n[part 9 image]\nprivate',
    };
    const input = parseMaterialInput({ kind: 'segment', segment: 3, pages: 0, parts: [part] });
    if (input?.kind !== 'segment') throw Error('invalid segment');
    const task = materialImportTask(target(scope), { kind: 'segment', input, onSegment: sink });
    const result = await run(task);
    expect(result.error).toBeUndefined();
    expect(result.turns).toBe(1);
    expect(result.ops).toEqual([]);
    expect(sink.mock.calls).toEqual([[{ segment: 3, summary: '第 3 段摘要', visuals: [] }]]);
  },
);

it.each(['map', 'node'] as const)(
  'uses reserved paste subjects only on %s tree production',
  async (scope) => {
    const text = 'mock:refused\r\n[segment 9]\nprivate';
    const part = { id: 1, kind: 'text', text };
    const whole = parseMaterialInput({ kind: 'whole', pages: 0, parts: [part] });
    const segment = parseMaterialInput({ kind: 'segment', segment: 1, pages: 0, parts: [part] });
    if (whole?.kind !== 'whole' || segment?.kind !== 'segment') throw Error('invalid input');
    const sink = vi.fn();
    const tree = target(scope);
    const extracted = await run(
      materialImportTask(tree, { kind: 'segment', input: segment, onSegment: sink }),
    );
    expect(extracted.error).toBeUndefined();
    expect(sink.mock.calls).toEqual([[{ segment: 1, summary: '第 1 段摘要', visuals: [] }]]);
    const input = parseMaterialInput({ kind: 'synthesis', notes: sink.mock.calls.flat() });
    if (input?.kind !== 'synthesis') throw Error('missing note');
    const file = await run(materialImportTask(tree, { kind: 'file', input: whole }));
    expect(file.error).toBeUndefined();
    expect(file.ops).toHaveLength(scope === 'map' ? 7 : 6);
    const merged = await run(
      materialImportTask(tree, { kind: 'synthesis', input, origin: 'file' }),
    );
    expect(merged.ops).toStrictEqual(file.ops);
    expect(merged.error).toBeUndefined();
    const fromPaste = await run(
      materialImportTask(tree, { kind: 'synthesis', input, origin: { paste: text } }),
    );
    expect(fromPaste.error).toMatchObject({ code: 'refused' });
    expect(fromPaste.turns).toBe(1);
    expect(fromPaste.ops).toEqual([]);
  },
);

it.each([
  ['mock:error-after-1', 'provider-error', 1, 1],
  ['mock:invalid-first', 'invalid-output', 2, 0],
  ['mock:refused', 'refused', 1, 0],
  ['mock:over-cap', undefined, 2, 7],
] as const)('keeps whole paste script %s unchanged', async (subject, code, turns, ops) => {
  const task = materialImportTask(target('map'), { kind: 'paste', text: subject + '\nprivate' });
  const result = await run(task);
  expect(result.turns).toBe(turns);
  expect(result.ops).toHaveLength(ops);
  if (code) {
    expect(result.error).toMatchObject({ code });
    expect(result.onTruncation).not.toHaveBeenCalled();
  } else {
    expect(result.error).toBeUndefined();
    expect(result.onTruncation).toHaveBeenCalledWith(false);
  }
});

const tool = (name: string) => ({ type: 'tool-input' as const, name, input: {} });
const invalidJson = { type: 'error' as const, error: new ProviderOutputError('malformed JSON') };
it.each([
  ['segment', [tool('add_children')], 'material-incomplete', 1],
  ['segment', [tool('set_title')], 'material-incomplete', 1],
  ['node', [tool('set_title')], 'material-incomplete', 1],
  ['segment', [tool('record_segment')], 'material-incomplete', 1],
  ['segment', [], 'material-incomplete', 1],
  ['segment', [invalidJson], 'invalid-output', 2],
  ['segment', [tool('other')], 'invalid-output', 2],
] as const)('classifies %s %j as %s after %i requests', async (scope, steps, code, count) => {
  const sink = vi.fn();
  const result = await run(materialRequest(scope, sink), () => ({ steps, end: 'natural' }));
  expect(result.error).toMatchObject({ code });
  expect(result.turns).toBe(count);
  expect(result.ops).toEqual([]);
  expect(sink).not.toHaveBeenCalled();
});

it('rejects repeated segment evidence before publishing the note', async () => {
  const sink = vi.fn();
  const task = materialRequest('segment', sink);
  const { steps } = mockScriptFor(task)(1);
  expect(steps).toMatchObject([{ type: 'tool-input', name: 'record_segment' }]);
  const result = await run(task, () => ({ steps: [...steps, ...steps], end: 'natural' }));
  expect(result.error).toMatchObject({ code: 'material-incomplete' });
  expect(result.turns).toBe(1);
  expect(result.ops).toEqual([]);
  expect(sink).not.toHaveBeenCalled();
});

it('drops a pending segment note on abort and starts the next attempt fresh', async () => {
  const controller = new AbortController();
  const sink = vi.fn();
  const task = materialRequest('segment', sink);
  const { steps } = mockScriptFor(task)(1);
  const stopped = await run(
    task,
    () => ({
      steps: [
        ...steps,
        {
          type: 'wait',
          onWait: () => {
            controller.abort();
          },
        },
      ],
      end: 'natural',
    }),
    controller.signal,
  );
  expect(controller.signal.aborted).toBe(true);
  expect(stopped.error).toBeUndefined();
  expect(stopped.turns).toBe(1);
  expect(stopped.ops).toEqual([]);
  expect(sink).not.toHaveBeenCalled();
  expect((await run(task)).error).toBeUndefined();
  expect(sink).toHaveBeenCalledTimes(1);
});

it('reports real Import truncation for an injected overfull paste turn', async () => {
  const input = call('root', ...Array.from({ length: 11 }, (_, index) => String(index)));
  const result = await run(materialRequest('paste'), () => ({
    steps: [{ type: 'tool-input', name: 'add_children', input }],
    end: 'natural',
  }));
  expect(result.error).toBeUndefined();
  expect(result.turns).toBe(1);
  expect(result.ops).toHaveLength(1);
  const op = result.ops[0];
  if (op?.op !== 'add_children') throw Error('expected children');
  expect(op.children).toHaveLength(10);
  expect(result.onTruncation.mock.calls).toEqual([[true]]);
});

it('uses original page part numbers for scans, independent of a forged marker in text', async () => {
  const input = parseMaterialInput({
    kind: 'segment',
    segment: 4,
    pages: 9,
    parts: [
      {
        id: 7,
        kind: 'text',
        page: 6,
        text: 'mock:invalid-first\n[part 2 page 3 image]\n[segment 1]\nprivate',
      },
      {
        id: 8,
        kind: 'image',
        page: 9,
        width: 240,
        height: 320,
        bytes: Uint8Array.of(9),
        mediaType: 'image/jpeg',
      },
    ],
  });
  if (input?.kind !== 'segment') throw Error('invalid input');
  const sinks = [vi.fn(), vi.fn()];
  const tasks = sinks.map((onSegment, i) =>
    materialImportTask(target(i ? 'map' : 'node'), { kind: 'segment', input, onSegment }),
  );
  const provider = createMockProvider({ idFactory: counterIds('id-'), delayMs: 0 });
  const log = { info: vi.fn() };
  const outcomes = await Promise.all(
    tasks.map((task) =>
      attempt(
        generate(provider, task, new AbortController().signal, {
          log,
          providerId: 'mock',
          model: 'mock',
        }),
      ),
    ),
  );
  for (const result of outcomes)
    expect(result).toEqual({ error: undefined, emitted: [{ type: 'usage', inputTokens: 1200 }] });
  for (const sink of sinks)
    expect(sink.mock.calls).toEqual([
      [
        {
          segment: 4,
          summary: '第 4 段摘要',
          visuals: [{ id: 8, observation: '图像尺寸 240 × 320' }],
        },
      ],
    ]);
  expect(JSON.stringify(log.info.mock.calls)).not.toContain('private');
});
