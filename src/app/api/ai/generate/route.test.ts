import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { parseTreeOp } from '@/contexts/ai/acl/map';
import type { AiTask } from '@/contexts/ai/application/provider';
import { ProviderTransportError } from '@/contexts/ai/domain/errors';
import type * as Generate from '@/contexts/ai/application/generate';
import { createMockProvider, type MockScript } from '@/contexts/ai/infrastructure/providers/mock';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
  aiServiceFor: vi.fn(),
  generate: vi.fn(),
  info: vi.fn(),
  warnLog: vi.fn(),
  errorLog: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser: mocks.requireUser,
  mapsForUser: mocks.mapsForUser,
}));
vi.mock('@/app/server/ai-services', () => ({ aiServiceFor: mocks.aiServiceFor }));
// `generate` stays the real one (restored before each test); one test replaces it.
vi.mock('@/contexts/ai/application/generate', async (importOriginal) => ({
  ...(await importOriginal<typeof Generate>()),
  generate: mocks.generate,
}));
vi.mock('@/shared/logger', () => ({
  logger: { warn: mocks.warnLog, error: mocks.errorLog },
}));

import { counterIds, tapEvents } from '../../../../../tests/support/provider-transport';
import { POST } from './route';

const VALID = { topic: 'Learning plan', rootId: 'r1' };

let streamEvents: ReturnType<typeof vi.fn>;

// The real mock adapter, paced at 0 ms, with counter ids; `streamEvents` is spied, not replaced.
function useProvider(script?: MockScript, source: 'platform' | 'user' = 'platform') {
  let next = 0;
  const provider = createMockProvider({
    idFactory: () => `n${String((next += 1))}`,
    delayMs: 0,
    ...(script === undefined ? {} : { script }),
  });
  streamEvents = vi.fn(provider.streamEvents.bind(provider));
  const service = {
    provider: { streamEvents },
    providerId: 'mock' as const,
    model: 'mock',
    log: { info: mocks.info },
  };
  mocks.aiServiceFor.mockReturnValue({ kind: 'service', service, source });
  return service;
}

function post(
  body: BodyInit,
  init: {
    contentType?: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    duplex?: 'half';
  } = {},
): Request {
  return new Request('http://localhost/api/ai/generate', {
    method: 'POST',
    headers: { 'content-type': init.contentType ?? 'application/json', ...init.headers },
    body,
    duplex: init.duplex,
    ...(init.signal === undefined ? {} : { signal: init.signal }),
  } as RequestInit);
}

interface Frame {
  event: string;
  data: string;
}

function parseFrames(text: string): Frame[] {
  if (text === '') return [];
  expect(text.endsWith('\n\n')).toBe(true);
  return text
    .slice(0, -2)
    .split('\n\n')
    .map((chunk) => {
      const match = /^event: (op|error|done)\ndata: ([^\n]*)$/.exec(chunk);
      expect(match, chunk).not.toBeNull();
      return { event: match?.[1] ?? '', data: match?.[2] ?? '' };
    });
}

function readerOf(response: Response): ReadableStreamDefaultReader<Uint8Array> {
  if (response.body === null) throw new Error('the response has no body');
  return response.body.getReader();
}

async function readFrames(response: Response): Promise<Frame[]> {
  return parseFrames(await response.text());
}

const ROOT_STEP = {
  type: 'tool-input' as const,
  name: 'add_children',
  input: {
    parentId: 'root',
    children: [
      { id: 'p1', text: 'one' },
      { id: 'p2', text: 'two' },
      { id: 'p3', text: 'three' },
    ],
  },
};

// Turn 1 yields the root call; turn 2 waits until the request's signal aborts.
function rootThenWait(onWait: () => void): MockScript {
  return (turn) =>
    turn === 1
      ? { steps: [ROOT_STEP], end: 'tool-use' }
      : { steps: [{ type: 'wait', onWait }], end: 'tool-use' };
}

beforeEach(async () => {
  const actual = await vi.importActual<typeof Generate>('@/contexts/ai/application/generate');
  mocks.generate.mockImplementation(actual.generate);
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('AI_PROVIDER', 'mock');
  for (const name of [
    'AI_MODEL',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_BASE_URL',
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'PROVIDER_KEY_ENCRYPTION_SECRET',
  ]) {
    vi.stubEnv(name, '');
  }
  mocks.requireUser.mockResolvedValue({ id: 'user-id', username: 'alice', isAdmin: false });
  useProvider();
});
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function expectNoProviderWork(): void {
  expect(streamEvents).not.toHaveBeenCalled();
  expect(mocks.info).not.toHaveBeenCalled();
}

describe('POST /api/ai/generate checks', () => {
  it('rejects streamed body overflow before resolving or calling a provider', async () => {
    const json = new TextEncoder().encode(JSON.stringify(VALID));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(json);
        controller.enqueue(new TextEncoder().encode(' '.repeat(16385 - json.byteLength)));
        controller.close();
      },
    });

    const response = await POST(post(stream, { duplex: 'half' }));

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: 'too-large' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('validates an exactly 16384-byte body without resolving a provider', async () => {
    const json = JSON.stringify({ topic: ' ', rootId: 'r1' });
    const input = post(json + ' '.repeat(16384 - json.length), {
      headers: { 'content-length': '16384' },
    });

    const response = await POST(input);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
  });

  it.each([
    ['Blank topic (spaces)', JSON.stringify({ topic: '   ', rootId: 'r1' })],
    ['Blank topic (ideographic space)', JSON.stringify({ topic: '　', rootId: 'r1' })],
    ['Oversized topic (201 ASCII)', JSON.stringify({ topic: 'a'.repeat(201), rootId: 'r1' })],
    ['Oversized topic (202 code units)', JSON.stringify({ topic: '𐀀'.repeat(101), rootId: 'r1' })],
    [
      'Oversized topic (201 raw, 199 trimmed)',
      JSON.stringify({ topic: `${'a'.repeat(199)}  `, rootId: 'r1' }),
    ],
    ['Unknown field', JSON.stringify({ ...VALID, extra: true })],
    ['non-object body', '["Learning plan","r1"]'],
    ['wrong topic type', JSON.stringify({ topic: 42, rootId: 'r1' })],
    ['empty rootId', JSON.stringify({ topic: 'x', rootId: '' })],
    ['missing rootId', JSON.stringify({ topic: 'x' })],
  ])('%s: 400 invalid-input without a provider call', async (_name, body) => {
    const response = await POST(post(body));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it.each([
    ['200 ASCII code units', 'a'.repeat(200)],
    ['100 astral characters (200 code units)', '𐀀'.repeat(100)],
    ['200 raw code units with edge spaces, passed untrimmed', ` ${'a'.repeat(198)} `],
  ])('Longest topic accepted: %s', async (_name, topic) => {
    const response = await POST(post(JSON.stringify({ topic, rootId: 'limit-root' })));
    expect(response.status).toBe(200);
    const [first] = await readFrames(response);
    expect(first && parseTreeOp(JSON.parse(first.data))).toMatchObject({
      op: 'add_children',
      parentId: 'limit-root',
    });
    expect(streamEvents).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ user: topic, subject: topic }),
      expect.any(AbortSignal),
    );
  });

  it.each(['Key cannot be decrypted', 'Secret removed after saving'])(
    '%s: 503 provider-settings-unavailable without provider work',
    async () => {
      mocks.aiServiceFor.mockReturnValue({ kind: 'provider-settings-unavailable' });
      const response = await POST(post(JSON.stringify(VALID)));
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({
        error: 'provider-settings-unavailable',
      });
      expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
      expect(mocks.errorLog).not.toHaveBeenCalled();
      expectNoProviderWork();
    },
  );

  it('Invalid body first: 400 before resolving unusable user settings', async () => {
    mocks.aiServiceFor.mockReturnValue({ kind: 'provider-settings-unavailable' });
    const response = await POST(post(JSON.stringify({ topic: '   ', rootId: 'r1' })));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
  });

  it.each(['resolver', 'session'])(
    'returns a safe internal failure when the %s throws',
    async (source) => {
      const message = 'ANTHROPIC_API_KEY is required for the configured AI provider';
      if (source === 'resolver')
        mocks.aiServiceFor.mockImplementation(() => {
          throw new Error(message);
        });
      else mocks.requireUser.mockRejectedValue(new Error(message));
      const response = await POST(post(JSON.stringify(VALID)));
      expect(response.status).toBe(500);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: 'internal' });
      expect(text).not.toContain('ANTHROPIC_API_KEY');
      expect(mocks.errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'ai.generate.failed',
        errorName: 'Error',
      });
      expectNoProviderWork();
    },
  );
});

describe('POST /api/ai/generate stream', () => {
  it('frames neither the usage nor the activity events the provider emits', async () => {
    const tap = tapEvents(createMockProvider({ idFactory: counterIds('t'), delayMs: 0 }));
    const service = { ...useProvider(), provider: tap.provider };
    mocks.aiServiceFor.mockReturnValue({ kind: 'service', service, source: 'platform' });

    const frames = parseFrames(await (await POST(post(JSON.stringify(VALID)))).text());

    expect(new Set(tap.tags)).toStrictEqual(new Set(['usage', 'activity', 'op']));
    expect(frames.map((frame) => frame.event)).toEqual([...Array<string>(5).fill('op'), 'done']);
  });

  it('Mock generation streams a platform-source request to done', async () => {
    mocks.requireUser.mockResolvedValue({
      id: 'authenticated-user',
      username: 'alice',
      isAdmin: false,
    });

    const response = await POST(post(JSON.stringify(VALID)));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const frames = await readFrames(response);
    expect(frames.map((frame) => frame.event)).toEqual(['op', 'op', 'op', 'op', 'op', 'done']);
    expect(frames[5]?.data).toBe('{"truncated":false}');
    const ops = frames.slice(0, 5).map((frame) => parseTreeOp(JSON.parse(frame.data)));
    expect(ops.every((op) => op.op === 'add_children')).toBe(true);
    expect(ops[0]).toMatchObject({ op: 'add_children', parentId: 'r1' });
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ event: 'ai.generate', outcome: 'done', ops: 5 }),
    );
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('authenticated-user');
    expect(mocks.warnLog).not.toHaveBeenCalled();
  });

  it('Two consecutive platform generations by one user both stream to done', async () => {
    for (let request = 0; request < 2; request += 1) {
      const response = await POST(post(JSON.stringify(VALID)));
      expect(response.status).toBe(200);
      const frames = await readFrames(response);
      expect(frames.map((frame) => frame.event)).toEqual(['op', 'op', 'op', 'op', 'op', 'done']);
    }
    expect(mocks.aiServiceFor).toHaveBeenCalledTimes(2);
  });

  it('User configuration without a platform provider streams with its exact source and log', async () => {
    const service = useProvider(undefined, 'user');
    const request = post(JSON.stringify(VALID));
    const response = await POST(request);
    expect(response.status).toBe(200);
    const frames = await readFrames(response);
    expect(frames.map((frame) => frame.event)).toEqual(['op', 'op', 'op', 'op', 'op', 'done']);
    expect(frames[5]?.data).toBe('{"truncated":false}');
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
    expect(mocks.generate).toHaveBeenCalledExactlyOnceWith(
      service.provider,
      expect.objectContaining({ mode: 'generate', user: VALID.topic }),
      request.signal,
      {
        providerId: service.providerId,
        model: service.model,
        log: service.log,
        source: 'user',
        onTruncation: expect.any(Function) as unknown,
      },
    );
  });

  it('reports a capped mock generation on its single terminal frame', async () => {
    const frames = await readFrames(
      await POST(post(JSON.stringify({ ...VALID, topic: 'mock:over-cap' }))),
    );
    expect(frames.map(({ event }) => event)).toEqual(['op', 'op', 'op', 'op', 'op', 'done']);
    expect(frames.at(-1)?.data).toBe('{"truncated":true}');
  });

  const overflowing = {
    ...ROOT_STEP,
    input: {
      parentId: 'root',
      children: Array.from({ length: 9 }, (_, i) => ({ id: String(i), text: 'child' })),
    },
  };

  it('reports the retry that truncates after invalid output before the first op', async () => {
    let attempts = 0;
    useProvider(() => ({
      steps: [++attempts === 1 ? { ...ROOT_STEP, input: {} } : overflowing],
      end: 'natural',
    }));
    const frames = await readFrames(await POST(post(JSON.stringify(VALID))));
    expect(streamEvents).toHaveBeenCalledTimes(2);
    expect(frames.map(({ event }) => event)).toEqual(['op', 'done']);
    expect(frames.at(-1)?.data).toBe('{"truncated":true}');
  });

  it('discards a failed attempt that assembled a cap drop but emitted no op', async () => {
    let firstTruncated: boolean | undefined;
    streamEvents.mockImplementationOnce((task: AiTask) => {
      const assembler = task.createAssembler(counterIds('first'));
      assembler.assemble(overflowing);
      firstTruncated = assembler.truncated;
      throw new ProviderTransportError('disconnected');
    });
    const frames = await readFrames(await POST(post(JSON.stringify(VALID))));
    expect(firstTruncated).toBe(true);
    expect(streamEvents).toHaveBeenCalledTimes(2);
    expect(frames.at(-1)).toEqual({ event: 'done', data: '{"truncated":false}' });
  });

  it('reports only an error after a cap drop and a transport failure', async () => {
    useProvider(() => ({
      steps: [overflowing, { type: 'error', error: new ProviderTransportError('disconnected') }],
      end: 'tool-use',
    }));
    const frames = await readFrames(await POST(post(JSON.stringify(VALID))));
    expect(frames.map(({ event }) => event)).toEqual(['op', 'error']);
    expect(frames[1]?.data).toBe(
      '{"code":"provider-error","message":"The AI provider request failed","source":"platform"}',
    );
  });

  it('Error after partial output', async () => {
    const response = await POST(
      post(JSON.stringify({ topic: 'mock:error-after-2', rootId: 'r1' })),
    );
    const text = await response.text();
    const frames = parseFrames(text);
    expect(frames.map((frame) => frame.event)).toEqual(['op', 'op', 'error']);
    expect(frames[2]?.data).toBe(
      '{"code":"provider-error","message":"The AI provider request failed","source":"platform"}',
    );
    expect(text).not.toContain('mock transport failed');
    expect(text).not.toContain('mock:error-after-2');
  });

  it('Invalid output first: one pre-first-op retry, then an invalid-output error', async () => {
    const response = await POST(
      post(JSON.stringify({ topic: 'mock:invalid-first', rootId: 'r1' })),
    );

    expect(response.status).toBe(200);
    const frames = await readFrames(response);
    expect(frames).toEqual([
      {
        event: 'error',
        data: '{"code":"invalid-output","message":"The AI provider returned unusable output","source":"platform"}',
      },
    ]);
    expect(streamEvents).toHaveBeenCalledTimes(2);
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ attempts: 2, ops: 0, outcome: 'invalid-output' }),
    );
  });

  it('Error from a user configuration after partial output', async () => {
    useProvider(undefined, 'user');
    const response = await POST(
      post(JSON.stringify({ topic: 'mock:error-after-2', rootId: 'r1' })),
    );
    const text = await response.text();
    const frames = parseFrames(text);
    expect(frames.map((frame) => frame.event)).toEqual(['op', 'op', 'error']);
    expect(frames[2]?.data).toBe(
      '{"code":"provider-error","message":"The AI provider request failed","source":"user"}',
    );
    expect(text).not.toContain('mock transport failed');
    expect(text).not.toContain('mock:error-after-2');
  });

  it('Stateless: a completed generation never touches the map store', async () => {
    const frames = await readFrames(await POST(post(JSON.stringify(VALID))));
    expect(frames.at(-1)?.event).toBe('done');
    expect(mocks.mapsForUser).not.toHaveBeenCalled();
  });

  it('Browser stops the request', async () => {
    const browser = new AbortController();
    useProvider(
      rootThenWait(() => {
        browser.abort();
      }),
    );
    const response = await POST(post(JSON.stringify(VALID), { signal: browser.signal }));
    expect(response.status).toBe(200);
    const reader = readerOf(response);
    const first = await reader.read();
    const frames = parseFrames(new TextDecoder().decode(first.value));
    expect(frames.map((frame) => frame.event)).toEqual(['op']);
    await expect(reader.read()).resolves.toEqual({ done: true, value: undefined });
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: 'aborted', attempts: 1, ops: 1 }),
    );
  });

  it('stops writing once the response stream is cancelled, before the request signal aborts', async () => {
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => {
      rejections.push(reason);
    };
    process.on('unhandledRejection', onRejection);
    const browser = new AbortController();
    const holder: {
      reader?: ReadableStreamDefaultReader<Uint8Array>;
      cancel?: Promise<void> | undefined;
    } = {};
    useProvider(
      rootThenWait(() => {
        holder.cancel = holder.reader?.cancel();
        browser.abort();
      }),
    );
    const response = await POST(post(JSON.stringify(VALID), { signal: browser.signal }));
    holder.reader = readerOf(response);
    await holder.reader.read();
    await vi.waitFor(() => {
      expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ outcome: 'aborted' }),
      );
    });
    expect(holder.cancel).toBeInstanceOf(Promise);
    await expect(holder.cancel).resolves.toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', onRejection);
    expect(rejections).toEqual([]);
  });

  it('rethrows an unexpected error instead of mapping it to an error frame', async () => {
    const boom = new TypeError('boom');
    mocks.generate.mockImplementation(() => ({
      [Symbol.asyncIterator]() {
        return { next: () => Promise.reject(boom) };
      },
    }));
    const response = await POST(post(JSON.stringify(VALID)));
    expect(response.status).toBe(200);
    const reader = readerOf(response);
    await expect(reader.read()).rejects.toBe(boom);
  });

  it('ends an already-aborted request with no bytes and no provider call', async () => {
    const response = await POST(post(JSON.stringify(VALID), { signal: AbortSignal.abort() }));
    expect(response.status).toBe(200);
    const reader = readerOf(response);
    await expect(reader.read()).resolves.toEqual({ done: true, value: undefined });
    expect(streamEvents).not.toHaveBeenCalled();
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: 'aborted', attempts: 0 }),
    );
  });
});
