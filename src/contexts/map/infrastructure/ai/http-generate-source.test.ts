import { setImmediate as drainMacrotask } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';
import { GenerateError } from '../../domain/errors';
import type { AiSourceEvent, GrowInput, ImportInput } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import { HttpAiSource } from './http-generate-source';

const INPUT = { topic: '  读书要点 ', rootId: 'r' };
const GROW_INPUT: GrowInput = {
  action: 'expand',
  targetId: 'target',
  title: '  私密导图  ',
  roots: [
    {
      id: 'r',
      text: 'Root',
      note: 'private root note',
      color: 'red',
      collapsed: true,
      children: [
        {
          id: 'target',
          text: 'Target',
          note: 'private target note',
          color: 'blue',
          children: [
            {
              id: 'leaf',
              text: 'Leaf',
              note: 'private leaf note',
              collapsed: true,
              position: { x: 1, y: 2 },
              children: [],
            },
          ],
        },
        { id: 'sibling', text: 'Sibling', note: 'private sibling note', children: [] },
      ],
    },
    {
      id: 'floating',
      text: 'Floating',
      position: { x: 10, y: 20 },
      children: [
        {
          id: 'floating-child',
          text: 'Floating child',
          note: 'private floating note',
          color: 'purple',
          children: [],
        },
      ],
    },
  ],
};
// Map scope: the single empty primary root, carrying every field the body must drop.
const MAP_IMPORT: ImportInput = {
  text: '  第一段\n\n第二段  ',
  scope: 'map',
  targetId: 'r',
  title: '  新导图  ',
  roots: [
    { id: 'r', text: '', note: 'private root note', color: 'red', collapsed: true, children: [] },
  ],
};
// Node scope: the whole forest, floating root and its position included.
const NODE_IMPORT: ImportInput = {
  text: '\t粘贴的文本 ',
  scope: 'node',
  targetId: 'floating-child',
  title: ' 私密导图',
  roots: GROW_INPUT.roots,
};
const SENTINEL = 'server-diagnostic-307';
const op1: TreeOp = { op: 'add_children', parentId: 'r', children: [{ id: 'a', text: '要点' }] };
// U+2028 stays raw in JSON.stringify output; it must not end a frame line.
const op2: TreeOp = {
  op: 'add_children',
  parentId: 'a',
  children: [{ id: 'b', text: 'x\u2028y' }],
};
// Each op frame becomes exactly one op event, in order.
const event1: AiSourceEvent = { type: 'op', op: op1 };
const event2: AiSourceEvent = { type: 'op', op: op2 };
const encoder = new TextEncoder();
const frame = (event: string, data: unknown): string =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const DONE = frame('done', { truncated: false });
const completed = { type: 'done', truncated: false };
const twoOpsAndDone = { events: [event1, event2, completed], error: undefined };
const HANG = Symbol('hang');
type Step = string | Uint8Array | Error | typeof HANG;

// highWaterMark 0: the stream pulls only for a pending read, so `pulls` counts reads.
class FakeBody {
  pulls = 0;
  cancelled = false;
  fail: (reason: Error) => void = () => undefined;
  readonly stream: ReadableStream<Uint8Array>;

  constructor(steps: Step[]) {
    const queue = [...steps];
    this.stream = new ReadableStream<Uint8Array>(
      {
        start: (controller) => {
          this.fail = (reason) => {
            controller.error(reason);
          };
        },
        pull: (controller) => {
          this.pulls += 1;
          const step = queue.shift();
          if (step === HANG) return new Promise<void>(() => undefined);
          if (step === undefined) controller.close();
          else if (step instanceof Error) controller.error(step);
          else controller.enqueue(typeof step === 'string' ? encoder.encode(step) : step);
          return undefined;
        },
        cancel: () => {
          this.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
  }
}

async function run(source: HttpAiSource, signal: AbortSignal, onEvent?: () => void) {
  const events: AiSourceEvent[] = [];
  try {
    for await (const event of source.generate(INPUT, signal)) {
      events.push(event);
      onEvent?.();
    }
    return { events, error: undefined };
  } catch (error) {
    return { events, error };
  }
}

async function runGrow(source: HttpAiSource, signal: AbortSignal) {
  const events: AiSourceEvent[] = [];
  try {
    for await (const event of source.grow(GROW_INPUT, signal)) events.push(event);
    return { events, error: undefined };
  } catch (error) {
    return { events, error };
  }
}

async function runImport(source: HttpAiSource, signal: AbortSignal, input = MAP_IMPORT) {
  const events: AiSourceEvent[] = [];
  try {
    for await (const event of source.importText(input, signal)) events.push(event);
    return { events, error: undefined };
  } catch (error) {
    return { events, error };
  }
}

const sourceOf = (body: FakeBody): HttpAiSource =>
  new HttpAiSource(() => Promise.resolve(new Response(body.stream)));

async function drain(steps: Step[], stopAfterFirstOp = false) {
  const body = new FakeBody(steps);
  const controller = new AbortController();
  const stop = (): void => {
    controller.abort();
  };
  return {
    ...(await run(sourceOf(body), controller.signal, stopAfterFirstOp ? stop : undefined)),
    body,
  };
}

const codeOf = (error: unknown): unknown => (error instanceof GenerateError ? error.code : error);

describe('HTTP generate source request', () => {
  it.each<[string | undefined]>([['binding-307'], [undefined]])(
    'POSTs the input unchanged with binding %s',
    async (binding) => {
      const fetchGenerate = vi.fn<typeof fetch>(() =>
        Promise.resolve(new Response(new FakeBody([DONE]).stream)),
      );
      const { signal } = new AbortController();
      await run(new HttpAiSource(fetchGenerate, binding), signal);
      expect(fetchGenerate).toHaveBeenCalledOnce();
      const [url, init] = fetchGenerate.mock.calls[0] ?? [];
      expect(url).toBe('/api/ai/generate');
      expect(init?.method).toBe('POST');
      const body = init?.body;
      if (typeof body !== 'string') throw new Error('expected a serialized body');
      expect(JSON.parse(body)).toStrictEqual({ topic: '  读书要点 ', rootId: 'r' });
      const headers = new Headers(init?.headers);
      expect(headers.get('content-type')).toBe('application/json');
      expect(headers.get('x-mindsprout-session-binding')).toBe(binding ?? null);
      expect(init?.signal).toBe(signal);
    },
  );
});

describe('HTTP grow source request', () => {
  it('POSTs only recursive id/text/children outlines with the session binding and caller signal', async () => {
    const fetchGrow = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(new FakeBody([DONE]).stream)),
    );
    const { signal } = new AbortController();
    await runGrow(new HttpAiSource(fetchGrow, 'binding-461'), signal);

    expect(fetchGrow).toHaveBeenCalledOnce();
    const [url, init] = fetchGrow.mock.calls[0] ?? [];
    expect(url).toBe('/api/ai/grow');
    expect(init?.method).toBe('POST');
    const body = init?.body;
    if (typeof body !== 'string') throw new Error('expected a serialized body');
    expect(JSON.parse(body)).toStrictEqual({
      action: 'expand',
      targetId: 'target',
      title: '  私密导图  ',
      roots: [
        {
          id: 'r',
          text: 'Root',
          children: [
            {
              id: 'target',
              text: 'Target',
              children: [{ id: 'leaf', text: 'Leaf', children: [] }],
            },
            { id: 'sibling', text: 'Sibling', children: [] },
          ],
        },
        {
          id: 'floating',
          text: 'Floating',
          children: [{ id: 'floating-child', text: 'Floating child', children: [] }],
        },
      ],
    });
    const headers = new Headers(init?.headers);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('x-mindsprout-session-binding')).toBe('binding-461');
    expect(init?.signal).toBe(signal);
  });
});

describe('HTTP import source request', () => {
  it.each([
    [
      'map',
      MAP_IMPORT,
      {
        text: '  第一段\n\n第二段  ',
        scope: 'map',
        targetId: 'r',
        title: '  新导图  ',
        roots: [{ id: 'r', text: '', children: [] }],
      },
    ],
    [
      'node',
      NODE_IMPORT,
      {
        text: '\t粘贴的文本 ',
        scope: 'node',
        targetId: 'floating-child',
        title: ' 私密导图',
        roots: [
          {
            id: 'r',
            text: 'Root',
            children: [
              {
                id: 'target',
                text: 'Target',
                children: [{ id: 'leaf', text: 'Leaf', children: [] }],
              },
              { id: 'sibling', text: 'Sibling', children: [] },
            ],
          },
          {
            id: 'floating',
            text: 'Floating',
            children: [{ id: 'floating-child', text: 'Floating child', children: [] }],
          },
        ],
      },
    ],
  ] as const)(
    'POSTs the %s-scope text as typed and id/text/children outlines only',
    async (_, input, expected) => {
      const fetchImport = vi.fn<typeof fetch>(() =>
        Promise.resolve(new Response(new FakeBody([DONE]).stream)),
      );
      const { signal } = new AbortController();
      await runImport(new HttpAiSource(fetchImport, 'binding-547'), signal, input);

      expect(fetchImport).toHaveBeenCalledOnce();
      const [url, init] = fetchImport.mock.calls[0] ?? [];
      expect(url).toBe('/api/ai/import');
      expect(init?.method).toBe('POST');
      const body = init?.body;
      if (typeof body !== 'string') throw new Error('expected a serialized body');
      expect(JSON.parse(body)).toStrictEqual(expected);
      const headers = new Headers(init?.headers);
      expect(headers.get('content-type')).toBe('application/json');
      expect(headers.get('x-mindsprout-session-binding')).toBe('binding-547');
      expect(init?.signal).toBe(signal);
    },
  );
});

describe('non-chat stream completion', () => {
  it.each([
    ['Generate', run],
    ['Grow', runGrow],
    ['Import', runImport],
  ] as const)('delivers the %s completion flag even without an op', async (_, method) => {
    for (const truncated of [false, true]) {
      const body = new FakeBody([frame('done', { truncated })]);
      expect(await method(sourceOf(body), new AbortController().signal)).toStrictEqual({
        events: [{ type: 'done', truncated }],
        error: undefined,
      });
    }
  });

  it.each([
    {},
    { truncated: false, extra: 1 },
    { truncated: 'true' },
    { truncated: 0 },
    { truncated: null },
  ])('rejects invalid completion data %j', async (data) => {
    const { events, error } = await drain([frame('op', op1), frame('done', data)]);
    expect(events).toStrictEqual([event1]);
    expect(codeOf(error)).toBe('provider-error');
  });
});

describe('HTTP import source frames', () => {
  it('yields op events in order and completes on done', async () => {
    const body = new FakeBody([frame('op', op1), frame('op', op2) + DONE]);
    const { events, error } = await runImport(sourceOf(body), new AbortController().signal);
    expect({ events, error }).toStrictEqual(twoOpsAndDone);
  });

  it('yields the op before an error frame, then throws its code without the server message', async () => {
    const body = new FakeBody([
      frame('op', op1),
      frame('error', { code: 'refused', source: 'user', message: SENTINEL }),
    ]);
    const { events, error } = await runImport(sourceOf(body), new AbortController().signal);
    expect(events).toStrictEqual([event1]);
    expect(error).toBeInstanceOf(GenerateError);
    expect(codeOf(error)).toBe('refused');
    expect(error instanceof GenerateError ? error.source : undefined).toBe('user');
    expect(String(error)).not.toContain(SENTINEL);
  });

  it('fails with provider-error when the stream ends without done or error', async () => {
    const body = new FakeBody([frame('op', op1)]);
    const { events, error } = await runImport(sourceOf(body), new AbortController().signal);
    expect({ events, code: codeOf(error) }).toStrictEqual({
      events: [event1],
      code: 'provider-error',
    });
  });
});

describe('HTTP grow source frames', () => {
  it('yields op events across a split frame and completes on done', async () => {
    const first = frame('op', op1);
    const splitAt = first.indexOf('data:') + 10;
    const body = new FakeBody([
      first.slice(0, splitAt),
      first.slice(splitAt) + frame('op', op2) + DONE,
    ]);
    const { events, error } = await runGrow(sourceOf(body), new AbortController().signal);
    expect({ events, error }).toStrictEqual(twoOpsAndDone);
  });
});

describe('HTTP generate source frames', () => {
  it('reassembles a body split at every byte offset, inside 要点 included', async () => {
    const bytes = encoder.encode(frame('op', op1) + frame('op', op2) + DONE);
    for (let offset = 0; offset <= bytes.length; offset += 1) {
      const steps = [bytes.slice(0, offset), bytes.slice(offset)];
      const { events, error } = await drain(steps);
      expect({ events, error }).toStrictEqual(twoOpsAndDone);
    }
  });

  it('yields an op event for every frame of several in one chunk, then ends', async () => {
    const chunk = frame('op', op1) + frame('op', op2) + DONE;
    const { events, error } = await drain([chunk]);
    expect({ events, error }).toStrictEqual(twoOpsAndDone);
  });

  it.each(['timeout', 'provider-error', 'invalid-output', 'refused'])(
    'yields the op before an error frame, then throws %s without the server message',
    async (code) => {
      const { events, error } = await drain([
        frame('op', op1),
        frame('error', { code, message: SENTINEL }),
      ]);
      expect(events).toStrictEqual([event1]);
      expect(codeOf(error)).toBe(code);
      expect(String(error)).not.toContain(SENTINEL);
    },
  );

  it.each([
    ['user', { source: 'user' }, 'user'],
    ['platform', { source: 'platform' }, 'platform'],
    ['absent', {}, undefined],
  ] as const)(
    'carries an optional %s error source without the server message',
    async (_, fields, source) => {
      const { error } = await drain([
        frame('error', { code: 'timeout', message: SENTINEL, ...fields }),
      ]);
      expect(error).toBeInstanceOf(GenerateError);
      expect(codeOf(error)).toBe('timeout');
      expect(error instanceof GenerateError && 'source' in error ? error.source : undefined).toBe(
        source,
      );
      expect(String(error)).not.toContain(SENTINEL);
    },
  );

  it('keeps a valid error code and ignores an invalid source', async () => {
    const { error } = await drain([
      frame('error', { code: 'timeout', message: SENTINEL, source: 'account' }),
    ]);
    expect(error).toBeInstanceOf(GenerateError);
    expect(codeOf(error)).toBe('timeout');
    expect(error instanceof GenerateError && 'source' in error ? error.source : undefined).toBe(
      undefined,
    );
    expect(String(error)).not.toContain(SENTINEL);
  });

  it.each([
    [
      'an error frame with an unknown code',
      [frame('error', { code: 'internal' })],
      'provider-error',
    ],
    ['an error frame without a code', [frame('error', { message: SENTINEL })], 'provider-error'],
    [
      'an error frame with a non-frame code',
      [frame('error', { code: 'network' })],
      'provider-error',
    ],
    ['an error frame whose data is not JSON', ['event: error\ndata: oops\n\n'], 'provider-error'],
    ['an empty body', [], 'provider-error'],
    ['one op then EOF', [frame('op', op1)], 'provider-error'],
    ['a partial frame then EOF', ['event: done\ndata: {"truncated":false}\n'], 'provider-error'],
    ['an unknown event', [frame('ping', {})], 'provider-error'],
    [
      'a three-line frame',
      ['event: done\ndata: {"truncated":false}\nretry: 1\n\n'],
      'provider-error',
    ],
    ['malformed done', ['event: done\ndata: not-json\n\n'], 'provider-error'],
    ['done with other data', [frame('done', { x: 1 })], 'provider-error'],
    ['a text frame', [frame('text', { delta: 'x' })], 'provider-error'],
    ['op data that is not JSON', ['event: op\ndata: {nope\n\n'], 'invalid-output'],
    ['an op failing parseTreeOp', [frame('op', { ...op1, children: [] })], 'invalid-output'],
  ])('ends %s with %s', async (_case, steps, code) => {
    const { events, error } = await drain(steps);
    expect(events).toStrictEqual(steps[0] === frame('op', op1) ? [event1] : []);
    expect(codeOf(error)).toBe(code);
  });

  it('never reads the bytes after the done frame', async () => {
    const chunk = frame('op', op1) + DONE + frame('op', op2);
    const { events, error, body } = await drain([chunk, frame('op', op2)]);
    expect({ events, error }).toStrictEqual({ events: [event1, completed], error: undefined });
    expect(body).toMatchObject({ pulls: 1, cancelled: true });
  });
});

describe('HTTP source context-budget error frames', () => {
  it.each(
    (['context-too-large', 'summary-failed'] as const).flatMap((code) => [
      ['generate', code, run] as const,
      ['grow', code, runGrow] as const,
      ['importText', code, runImport] as const,
    ]),
  )('%s maps a %s error frame to its own code', async (_, code, method) => {
    const body = new FakeBody([frame('error', { code, source: 'user', message: SENTINEL })]);
    const { events, error } = await method(sourceOf(body), new AbortController().signal);
    expect(events).toStrictEqual([]);
    expect(error).toBeInstanceOf(GenerateError);
    expect(codeOf(error)).toBe(code);
    expect(error instanceof GenerateError ? error.source : undefined).toBe('user');
    expect(String(error)).not.toContain(SENTINEL);
  });
});

describe('HTTP generate source status', () => {
  it.each([
    [401, '{"error":"unauthenticated"}', 'unauthenticated'],
    [400, frame('error', { code: 'timeout', message: SENTINEL }), 'provider-error'],
    [415, '{"error":"unsupported-media-type"}', 'provider-error'],
    [500, '{"error":"unauthenticated"}', 'provider-error'],
  ])('maps HTTP %i to %s without reading its body', async (status, text, code) => {
    const fetchGenerate = vi.fn<typeof fetch>();
    const body = new FakeBody([text]);
    const response = new Response(body.stream, { status });
    fetchGenerate.mockResolvedValue(response);
    const { events, error } = await run(
      new HttpAiSource(fetchGenerate),
      new AbortController().signal,
    );
    expect({ events, code: codeOf(error) }).toStrictEqual({ events: [], code });
    expect(response.bodyUsed).toBe(false);
    expect(body.pulls).toBe(0);
  });

  it('maps only the provider-settings-unavailable 503 to its own code', async () => {
    const response = new Response(
      JSON.stringify({ error: 'provider-settings-unavailable', message: SENTINEL }),
      { status: 503 },
    );
    const { events, error } = await run(
      new HttpAiSource(() => Promise.resolve(response)),
      new AbortController().signal,
    );
    expect({ events, code: codeOf(error) }).toStrictEqual({
      events: [],
      code: 'provider-settings-unavailable',
    });
    expect(String(error)).not.toContain(SENTINEL);
  });

  it.each([
    ['another code', '{"error":"ai-unavailable"}'],
    ['malformed JSON', '{'],
    ['a non-object body', 'null'],
    ['a null body', null],
  ])('keeps a 503 with %s as ai-unavailable', async (_, text) => {
    const { events, error } = await run(
      new HttpAiSource(() => Promise.resolve(new Response(text, { status: 503 }))),
      new AbortController().signal,
    );
    expect({ events, code: codeOf(error) }).toStrictEqual({ events: [], code: 'ai-unavailable' });
  });

  it('keeps a 503 as ai-unavailable when reading its body fails', async () => {
    const body = new FakeBody([new Error('response-broke-307')]);
    const { events, error } = await run(
      new HttpAiSource(() => Promise.resolve(new Response(body.stream, { status: 503 }))),
      new AbortController().signal,
    );
    expect({ events, code: codeOf(error) }).toStrictEqual({ events: [], code: 'ai-unavailable' });
  });

  it('maps a 200 without a body to provider-error', async () => {
    const source = new HttpAiSource(() => Promise.resolve(new Response(null)));
    expect(codeOf((await run(source, new AbortController().signal)).error)).toBe('provider-error');
  });

  it('maps a fetch rejection to network', async () => {
    const source = new HttpAiSource(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(codeOf((await run(source, new AbortController().signal)).error)).toBe('network');
  });
});

describe('HTTP source status matrix', () => {
  it.each([
    ['grow', 429, 'provider-error'],
    ['generate', 429, 'provider-error'],
    ['import', 429, 'provider-error'],
    ['grow', 413, 'too-large'],
    ['generate', 413, 'provider-error'],
    ['import', 413, 'too-large'],
    ['import', 401, 'unauthenticated'],
    ['import', 500, 'provider-error'],
    ['grow', 404, 'provider-error'],
  ] as const)('maps %s HTTP %i to %s', async (method, status, code) => {
    const fetchSource = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status })));
    const source = new HttpAiSource(fetchSource);
    const signal = new AbortController().signal;
    const runners = { generate: run, grow: runGrow, import: runImport };
    const { events, error } = await runners[method](source, signal);
    expect({ events, code: codeOf(error) }).toStrictEqual({ events: [], code });
  });

  it.each([
    ['{"error":"provider-settings-unavailable"}', 'provider-settings-unavailable'],
    ['{"error":"ai-unavailable"}', 'ai-unavailable'],
  ])('maps an import 503 with body %s to %s', async (text, code) => {
    const source = new HttpAiSource(() => Promise.resolve(new Response(text, { status: 503 })));
    const { events, error } = await runImport(source, new AbortController().signal);
    expect({ events, code: codeOf(error) }).toStrictEqual({ events: [], code });
  });
});

async function withoutUnhandledRejection(action: () => Promise<void>): Promise<void> {
  const unhandled: unknown[] = [];
  const record = (reason: unknown): void => {
    unhandled.push(reason);
  };
  process.on('unhandledRejection', record);
  try {
    await action();
    await drainMacrotask();
  } finally {
    process.off('unhandledRejection', record);
  }
  expect(unhandled).toStrictEqual([]);
}

describe('HTTP generate source connection loss', () => {
  it('maps a read rejection mid-stream to network', async () => {
    await withoutUnhandledRejection(async () => {
      const { events, error } = await drain([frame('op', op1), new Error('stream-broke-307')]);
      expect(events).toStrictEqual([event1]);
      expect(error).toBeInstanceOf(GenerateError);
      expect(codeOf(error)).toBe('network');
    });
  });

  it('ends normally when Stop follows a connection drop while an op is held', async () => {
    await withoutUnhandledRejection(async () => {
      const body = new FakeBody([frame('op', op1), DONE]);
      const controller = new AbortController();
      const source = sourceOf(body);
      const iterator = source.generate(INPUT, controller.signal)[Symbol.asyncIterator]();
      expect(await iterator.next()).toStrictEqual({ done: false, value: event1 });
      body.fail(new Error('stream-broke-307'));
      controller.abort();
      expect(await iterator.next()).toStrictEqual({ done: true, value: undefined });
    });
  });
});

describe('HTTP generate source abort', () => {
  it('does not fetch for an already-aborted signal', async () => {
    const fetchGenerate = vi.fn<typeof fetch>();
    expect(await run(new HttpAiSource(fetchGenerate), AbortSignal.abort())).toStrictEqual({
      events: [],
      error: undefined,
    });
    expect(fetchGenerate).not.toHaveBeenCalled();
  });

  it('settles a pending read on abort even when fetch ignores the signal', async () => {
    const body = new FakeBody([frame('op', op1), HANG]);
    const controller = new AbortController();
    const source = sourceOf(body);
    const iterator = source.generate(INPUT, controller.signal)[Symbol.asyncIterator]();
    expect(await iterator.next()).toStrictEqual({ done: false, value: event1 });
    const pending = iterator.next();
    await drainMacrotask();
    expect(body.pulls).toBe(2);
    controller.abort();
    const settled = await Promise.race([pending, drainMacrotask().then(() => 'pending')]);
    expect(settled).toStrictEqual({ done: true, value: undefined });
    expect(body.cancelled).toBe(true);
  });

  it('stops at the abort among frames already buffered in one chunk', async () => {
    const chunk = frame('op', op1) + frame('op', op2) + frame('error', { code: 'timeout' });
    const { events, error } = await drain([chunk], true);
    expect({ events, error }).toStrictEqual({ events: [event1], error: undefined });
  });

  it.each([
    ['a 503', () => new Response('{"error":"ai-unavailable"}', { status: 503 })],
    ['a 200 SSE body', () => new Response(new FakeBody([frame('op', op1), DONE]).stream)],
  ])('ends with no value when Stop lands during a fetch that resolves %s', async (_, respond) => {
    let resolve: (response: Response) => void = () => undefined;
    const fetchGenerate = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((release) => {
          resolve = release;
        }),
    );
    const controller = new AbortController();
    const running = run(new HttpAiSource(fetchGenerate), controller.signal);
    expect(fetchGenerate).toHaveBeenCalledOnce();
    controller.abort();
    resolve(respond());
    expect(await running).toStrictEqual({ events: [], error: undefined });
  });

  it('ends normally when fetch rejects with AbortError after Stop', async () => {
    const controller = new AbortController();
    const source = new HttpAiSource(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );
    const running = run(source, controller.signal);
    controller.abort();
    expect(await running).toStrictEqual({ events: [], error: undefined });
  });

  it('ends with no value when Stop lands while a 503 body is read', async () => {
    const body = new FakeBody([HANG]);
    const controller = new AbortController();
    const running = run(
      new HttpAiSource(() => Promise.resolve(new Response(body.stream, { status: 503 }))),
      controller.signal,
    );
    await drainMacrotask();
    controller.abort();
    const settled = await Promise.race([running, drainMacrotask().then(() => 'pending')]);
    expect(settled).toStrictEqual({ events: [], error: undefined });
    expect(body.cancelled).toBe(true);
  });

  it('keeps Stop as the outcome when a 503 body rejection settles afterward', async () => {
    await withoutUnhandledRejection(async () => {
      const body = new FakeBody([HANG]);
      const controller = new AbortController();
      const running = run(
        new HttpAiSource(() => Promise.resolve(new Response(body.stream, { status: 503 }))),
        controller.signal,
      );
      await drainMacrotask();
      expect(body.pulls).toBe(1);
      // The stream is already errored, but its pending read rejects in a later microtask.
      body.fail(new Error('late-response-broke-307'));
      controller.abort();
      const settled = await running;
      await drainMacrotask();
      expect(settled).toStrictEqual({ events: [], error: undefined });
    });
  });

  it('cancels the body when the consumer breaks out after one op', async () => {
    const body = new FakeBody([frame('op', op1), frame('op', op2), DONE]);
    const source = sourceOf(body);
    for await (const event of source.generate(INPUT, new AbortController().signal)) {
      expect(event).toStrictEqual(event1);
      break;
    }
    expect(body.cancelled).toBe(true);
  });
});
