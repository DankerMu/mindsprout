import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { parseTreeOp } from '@/contexts/ai/acl/map';
import type { GrowRequest, OutlineNode } from '@/contexts/ai/domain/grow-request';
import { createMockProvider, type MockScript } from '@/contexts/ai/infrastructure/providers/mock';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  consumeQuota: vi.fn(),
  mapsForUser: vi.fn(),
  aiServiceFor: vi.fn(),
  info: vi.fn(),
  warnLog: vi.fn(),
  errorLog: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser: mocks.requireUser,
  consumeAiQuota: mocks.consumeQuota,
  mapsForUser: mocks.mapsForUser,
}));
vi.mock('@/app/server/ai-services', () => ({ aiServiceFor: mocks.aiServiceFor }));
vi.mock('@/shared/logger', () => ({
  logger: { warn: mocks.warnLog, error: mocks.errorLog },
}));

import { POST } from './route';

const MAP_BODY_BYTES = 1_048_576;
const PRIVATE_TITLE = 'private-grow-title-sentinel';
const PRIVATE_NODE = 'private-grow-node-sentinel';
const PRIVATE_KEY = 'private-grow-key-sentinel';

function outlineNode(id: string, text = id, children: OutlineNode[] = []): OutlineNode {
  return { id, text, children };
}

const VALID: GrowRequest = {
  action: 'expand',
  targetId: 'target',
  title: PRIVATE_TITLE,
  roots: [
    outlineNode('target', PRIVATE_NODE, [
      outlineNode('child-1', 'Old one'),
      outlineNode('child-2', 'Old two'),
      outlineNode('child-3', 'Old three'),
    ]),
  ],
};

let streamOps: MockInstance;

// The real mock adapter, paced at 0 ms, with counter ids; `streamOps` is spied, not replaced.
function useProvider(script?: MockScript, source: 'platform' | 'user' = 'platform') {
  let next = 0;
  const provider = createMockProvider({
    idFactory: () => `n${String((next += 1))}`,
    delayMs: 0,
    ...(script === undefined ? {} : { script }),
  });
  streamOps = vi.fn(provider.streamOps.bind(provider));
  const service = {
    provider: { streamOps },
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
    headers?: Record<string, string>;
    signal?: AbortSignal;
    duplex?: 'half';
  } = {},
): Request {
  return new Request('http://localhost/api/ai/grow', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...init.headers },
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

// Build the wire JSON iteratively: JSON.stringify can consume the JavaScript stack on this input.
function deepRequest(nodeCount: number, duplicateAtDeepest = false): string {
  let nodes = '';
  for (let level = 0; level < nodeCount; level += 1) {
    const id = duplicateAtDeepest && level === nodeCount - 1 ? 'node-0' : `node-${String(level)}`;
    nodes += `{"id":"${id}","text":"x","children":[`;
  }
  const targetId = `node-${String(nodeCount - (duplicateAtDeepest ? 2 : 1))}`;
  return `{"action":"expand","targetId":"${targetId}","title":"Deep","roots":[${nodes}${']}'.repeat(nodeCount)}]}`;
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('AI_PROVIDER', 'mock');
  vi.stubEnv('AI_DAILY_QUOTA', '200');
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
  mocks.consumeQuota.mockResolvedValue('counted');
  useProvider();
});
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function expectNoProviderWork(): void {
  expect(streamOps).not.toHaveBeenCalled();
  expect(mocks.info).not.toHaveBeenCalled();
}

function expectNoResolutionOrProviderWork(): void {
  expect(mocks.aiServiceFor).not.toHaveBeenCalled();
  expectNoProviderWork();
  expect(mocks.consumeQuota).not.toHaveBeenCalled();
  expect(mocks.mapsForUser).not.toHaveBeenCalled();
}

describe('POST /api/ai/grow checks', () => {
  it('Signed out: 401 before reading the body or doing provider, quota or map work', async () => {
    const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
    mocks.requireUser.mockResolvedValue(denied);
    const request = post(JSON.stringify(VALID));

    const response = await POST(request);

    expect(response).toBe(denied);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'unauthenticated' });
    expect(request.bodyUsed).toBe(false);
    expectNoResolutionOrProviderWork();
  });

  it('Declared overflow: 413 without reading the body or resolving a provider', async () => {
    const json = JSON.stringify(VALID);
    const input = post(json + ' '.repeat(MAP_BODY_BYTES + 1 - json.length), {
      headers: { 'content-length': String(MAP_BODY_BYTES + 1) },
    });
    const bodyRead = vi.spyOn(input, 'body', 'get');

    const response = await POST(input);

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: 'too-large' });
    expect(bodyRead).not.toHaveBeenCalled();
    expectNoResolutionOrProviderWork();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('Chunked overflow: 413 when actual bytes exceed 1 MiB', async () => {
    const json = new TextEncoder().encode(JSON.stringify(VALID));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(json);
        controller.enqueue(
          new TextEncoder().encode(' '.repeat(MAP_BODY_BYTES + 1 - json.byteLength)),
        );
        controller.close();
      },
    });

    const response = await POST(post(stream, { duplex: 'half' }));

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: 'too-large' });
    expectNoResolutionOrProviderWork();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('Validation at the limit: exactly 1 MiB of malformed JSON is 400, not 413', async () => {
    const malformed = '{"action":';
    const input = post(malformed + ' '.repeat(MAP_BODY_BYTES - malformed.length), {
      headers: { 'content-length': String(MAP_BODY_BYTES) },
    });

    const response = await POST(input);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expectNoResolutionOrProviderWork();
  });

  it.each<[string, object]>([
    ['Unknown target', { ...VALID, targetId: 'absent' }],
    [
      'Duplicate id',
      {
        ...VALID,
        roots: [
          outlineNode('target', PRIVATE_NODE, [outlineNode('duplicate'), outlineNode('duplicate')]),
        ],
      },
    ],
    ['Note field sent', { ...VALID, roots: [{ ...outlineNode('target'), note: 'private' }] }],
    [
      'Condense on one child',
      {
        ...VALID,
        action: 'condense',
        roots: [outlineNode('target', PRIVATE_NODE, [outlineNode('only')])],
      },
    ],
  ])('%s: 400 invalid-input without provider or quota work', async (_name, body) => {
    const response = await POST(post(JSON.stringify(body)));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expectNoResolutionOrProviderWork();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it.each(['ai-unavailable', 'provider-settings-unavailable'] as const)(
    'Provider resolution: 503 %s without stream or quota work',
    async (kind) => {
      mocks.aiServiceFor.mockReturnValue({ kind });

      const response = await POST(post(JSON.stringify(VALID)));

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ error: kind });
      expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
      expectNoProviderWork();
      expect(mocks.consumeQuota).not.toHaveBeenCalled();
      expect(mocks.mapsForUser).not.toHaveBeenCalled();
    },
  );

  it('Grow over quota: exact 429 after resolution and before any stream work', async () => {
    mocks.consumeQuota.mockResolvedValue('exceeded');

    const response = await POST(post(JSON.stringify(VALID)));

    expect(response.status).toBe(429);
    expect(await response.text()).toBe('{"error":"quota-exceeded"}');
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
    expect(mocks.consumeQuota).toHaveBeenCalledExactlyOnceWith(
      'user-id',
      'grow',
      200,
      expect.any(Date),
    );
    expectNoProviderWork();
    expect(mocks.mapsForUser).not.toHaveBeenCalled();
    expect(mocks.warnLog).not.toHaveBeenCalled();
  });

  it('Grow validation first: invalid input is 400, not 429, and remains uncounted', async () => {
    mocks.consumeQuota.mockResolvedValue('exceeded');

    const response = await POST(post(JSON.stringify({ ...VALID, targetId: 'absent' })));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expectNoResolutionOrProviderWork();
  });

  it('Deep valid nesting: 20000 levels streams from the mock to done, not 500', async () => {
    const body = deepRequest(20_000);
    expect(new TextEncoder().encode(body).byteLength).toBeLessThan(MAP_BODY_BYTES);

    const response = await POST(post(body));

    expect(response.status).toBe(200);
    const frames = parseFrames(await response.text());
    expect(frames.map((frame) => frame.event)).toEqual(['op', 'done']);
    expect(parseTreeOp(JSON.parse(frames[0]?.data ?? ''))).toMatchObject({
      op: 'add_children',
      parentId: 'node-19999',
    });
    expect(streamOps).toHaveBeenCalledOnce();
    expect(mocks.consumeQuota).toHaveBeenCalledExactlyOnceWith(
      'user-id',
      'grow',
      200,
      expect.any(Date),
    );
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('Deep invalid nesting: a duplicate at 20000 levels is 400, not 500', async () => {
    const body = deepRequest(20_000, true);
    expect(new TextEncoder().encode(body).byteLength).toBeLessThan(MAP_BODY_BYTES);

    const response = await POST(post(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expectNoResolutionOrProviderWork();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });
});

describe('POST /api/ai/grow stream', () => {
  it('Mock expand streams exactly one add_children with three children then done, counted as grow', async () => {
    const requestTime = new Date('2026-12-07T01:02:03.000Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(requestTime);
    vi.stubEnv('AI_DAILY_QUOTA', '7');
    vi.stubEnv('ANTHROPIC_API_KEY', PRIVATE_KEY);
    mocks.requireUser.mockResolvedValue({
      id: 'authenticated-user',
      username: 'alice',
      isAdmin: false,
    });
    const request = post(JSON.stringify(VALID));

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const text = await response.text();
    const frames = parseFrames(text);
    expect(frames.map((frame) => frame.event)).toEqual(['op', 'done']);
    expect(frames[0]?.data).toBe(
      '{"op":"add_children","parentId":"target","children":[{"id":"n1","text":"展开 1"},{"id":"n2","text":"展开 2"},{"id":"n3","text":"展开 3"}]}',
    );
    expect(parseTreeOp(JSON.parse(frames[0]?.data ?? ''))).toStrictEqual({
      op: 'add_children',
      parentId: 'target',
      children: [
        { id: 'n1', text: '展开 1' },
        { id: 'n2', text: '展开 2' },
        { id: 'n3', text: '展开 3' },
      ],
    });
    expect(frames[1]?.data).toBe('{}');
    expect(streamOps).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        mode: 'grow',
        action: 'expand',
        maxTurns: 1,
        effort: 'low',
        subject: PRIVATE_NODE,
      }),
      expect.any(AbortSignal),
    );
    const task = streamOps.mock.calls[0]?.[0] as { user: string };
    expect(task.user).toContain(PRIVATE_TITLE);
    expect(task.user).toContain(PRIVATE_NODE);
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('authenticated-user');
    expect(mocks.consumeQuota).toHaveBeenCalledExactlyOnceWith(
      'authenticated-user',
      'grow',
      7,
      requestTime,
    );
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        event: 'ai.generate',
        mode: 'grow',
        source: 'platform',
        attempts: 1,
        ops: 1,
        outcome: 'done',
      }),
    );
    const logs = JSON.stringify([
      mocks.info.mock.calls,
      mocks.warnLog.mock.calls,
      mocks.errorLog.mock.calls,
    ]);
    for (const sentinel of [PRIVATE_TITLE, PRIVATE_NODE, PRIVATE_KEY]) {
      expect(logs).not.toContain(sentinel);
      expect(text).not.toContain(sentinel);
    }
    expect(mocks.warnLog).not.toHaveBeenCalled();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('Mock condense updates the first child, deletes the second and third, then completes', async () => {
    const response = await POST(post(JSON.stringify({ ...VALID, action: 'condense' })));

    expect(response.status).toBe(200);
    const frames = parseFrames(await response.text());
    expect(frames.map((frame) => frame.event)).toEqual(['op', 'op', 'op', 'done']);
    expect(frames.slice(0, 3).map((frame) => parseTreeOp(JSON.parse(frame.data)))).toStrictEqual([
      { op: 'update_node', id: 'child-1', text: '精简 1' },
      { op: 'delete_node', id: 'child-2' },
      { op: 'delete_node', id: 'child-3' },
    ]);
    expect(frames[3]?.data).toBe('{}');
  });

  it('User provider not counted: an exceeded platform quota is bypassed', async () => {
    useProvider(undefined, 'user');
    mocks.consumeQuota.mockResolvedValue('exceeded');

    const response = await POST(post(JSON.stringify(VALID)));

    expect(response.status).toBe(200);
    const frames = parseFrames(await response.text());
    expect(frames.at(-1)).toEqual({ event: 'done', data: '{}' });
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ event: 'ai.generate', mode: 'grow', source: 'user' }),
    );
  });

  it('Ledger unavailable at admission: Grow fails open with one private-safe warning', async () => {
    mocks.consumeQuota.mockRejectedValue(
      new Error(`ledger failed ${PRIVATE_KEY} ${PRIVATE_TITLE} ${PRIVATE_NODE}`),
    );

    const response = await POST(post(JSON.stringify(VALID)));

    expect(response.status).toBe(200);
    const frames = parseFrames(await response.text());
    expect(frames.at(-1)).toEqual({ event: 'done', data: '{}' });
    expect(mocks.warnLog).toHaveBeenCalledExactlyOnceWith({
      event: 'ai.quota.failed',
      errorName: 'Error',
    });
    const logs = JSON.stringify([mocks.warnLog.mock.calls, mocks.errorLog.mock.calls]);
    for (const sentinel of [PRIVATE_TITLE, PRIVATE_NODE, PRIVATE_KEY]) {
      expect(logs).not.toContain(sentinel);
    }
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('Stateless: a completed Grow request never touches the map store', async () => {
    const frames = parseFrames(await (await POST(post(JSON.stringify(VALID)))).text());

    expect(frames.at(-1)?.event).toBe('done');
    expect(mocks.mapsForUser).not.toHaveBeenCalled();
  });

  it('Browser stops the request after the first op and no further provider attempt occurs', async () => {
    const browser = new AbortController();
    const providerWait = vi.fn(() => {
      browser.abort();
    });
    const script: MockScript = () => ({
      steps: [
        {
          type: 'tool-input',
          input: { children: [{ text: 'one' }, { text: 'two' }, { text: 'three' }] },
        },
        { type: 'wait', onWait: providerWait },
        { type: 'tool-input', input: { children: [{ text: 'must not run' }] } },
      ],
      end: 'tool-use',
    });
    useProvider(script);

    const response = await POST(post(JSON.stringify(VALID), { signal: browser.signal }));

    expect(response.status).toBe(200);
    const reader = readerOf(response);
    const first = await reader.read();
    const frames = parseFrames(new TextDecoder().decode(first.value));
    expect(frames.map((frame) => frame.event)).toEqual(['op']);
    await expect(reader.read()).resolves.toEqual({ done: true, value: undefined });
    expect(providerWait).toHaveBeenCalledOnce();
    expect(streamOps).toHaveBeenCalledTimes(1);
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: 'aborted', attempts: 1, ops: 1 }),
    );
  });

  it.each(['session', 'resolver'] as const)(
    'Safe 500 when the %s throws: fixed response and log without private text or side effects',
    async (source) => {
      const failure = new Error(`${PRIVATE_KEY} ${PRIVATE_TITLE} ${PRIVATE_NODE}`);
      if (source === 'resolver') {
        mocks.aiServiceFor.mockImplementation(() => {
          throw failure;
        });
      } else {
        mocks.requireUser.mockRejectedValue(failure);
      }

      const response = await POST(post(JSON.stringify(VALID)));

      expect(response.status).toBe(500);
      const text = await response.text();
      expect(text).toBe('{"error":"internal"}');
      expect(mocks.errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'ai.grow.failed',
        errorName: 'Error',
      });
      const logs = JSON.stringify([
        mocks.info.mock.calls,
        mocks.warnLog.mock.calls,
        mocks.errorLog.mock.calls,
      ]);
      for (const sentinel of [PRIVATE_KEY, PRIVATE_TITLE, PRIVATE_NODE]) {
        expect(text).not.toContain(sentinel);
        expect(logs).not.toContain(sentinel);
      }
      if (source === 'session') expect(mocks.aiServiceFor).not.toHaveBeenCalled();
      else expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
      expectNoProviderWork();
      expect(mocks.consumeQuota).not.toHaveBeenCalled();
      expect(mocks.mapsForUser).not.toHaveBeenCalled();
      expect(mocks.warnLog).not.toHaveBeenCalled();
    },
  );
});
