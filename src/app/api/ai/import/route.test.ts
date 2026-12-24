import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { parseTreeOp, type TreeOp } from '@/contexts/ai/acl/map';
import { estimateTokens } from '@/contexts/ai/application/context-budget';
import { IMPORT_SYSTEM_PROMPTS } from '@/contexts/ai/application/import-prompt';
import type { OutlineNode } from '@/contexts/ai/domain/grow-request';
import type { ImportRequest } from '@/contexts/ai/domain/import-request';
import { createMockProvider, type MockScript } from '@/contexts/ai/infrastructure/providers/mock';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
  chatHistoryForUser: vi.fn(),
  aiServiceFor: vi.fn(),
  info: vi.fn(),
  warnLog: vi.fn(),
  errorLog: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser: mocks.requireUser,
  mapsForUser: mocks.mapsForUser,
  chatHistoryForUser: mocks.chatHistoryForUser,
}));
vi.mock('@/app/server/ai-services', () => ({ aiServiceFor: mocks.aiServiceFor }));
vi.mock('@/shared/logger', () => ({
  logger: { warn: mocks.warnLog, error: mocks.errorLog },
}));

import { counterIds, tapEvents } from '../../../../../tests/support/provider-transport';
import { POST } from './route';

const MAP_BODY_BYTES = 1_048_576;
const PRIVATE_TEXT = 'private-import-text-sentinel';
const PRIVATE_TITLE = 'private-import-title-sentinel';
const PRIVATE_NODE = 'private-import-node-sentinel';
const PRIVATE_KEY = 'private-import-key-sentinel';
const SENTINELS = [PRIVATE_TEXT, PRIVATE_TITLE, PRIVATE_NODE, PRIVATE_KEY];

function outlineNode(id: string, text = id, children: OutlineNode[] = []): OutlineNode {
  return { id, text, children };
}

// The marker sits on the first line, which is also the task's subject.
const MAP_VALID: ImportRequest = {
  text: `${PRIVATE_TEXT} 读书笔记\n第一章`,
  scope: 'map',
  targetId: 'root',
  title: PRIVATE_TITLE,
  roots: [outlineNode('root', PRIVATE_NODE)],
};

// A target with three children inside a floating tree. `p1` and `p2` are the mock's own temporary
// ids: a stream that leaked them unreplaced would reference existing nodes.
const NODE_VALID: ImportRequest = {
  text: `${PRIVATE_TEXT} 读书笔记`,
  scope: 'node',
  targetId: 'target',
  title: PRIVATE_TITLE,
  roots: [
    outlineNode('root', PRIVATE_NODE),
    outlineNode('floating', 'Floating', [
      outlineNode('target', PRIVATE_NODE, [
        outlineNode('p1', 'Old one'),
        outlineNode('p2', 'Old two'),
        outlineNode('e3', 'Old three'),
      ]),
    ]),
  ],
};
const FOREST_IDS = ['root', 'floating', 'target', 'p1', 'p2', 'e3'];

let streamEvents: MockInstance;

// The real mock adapter, paced at 0 ms, with counter ids; `streamEvents` is spied, not replaced.
function useProvider(
  script?: MockScript,
  source: 'platform' | 'user' = 'platform',
  contextTokens = 500_000,
) {
  const provider = createMockProvider({
    idFactory: counterIds('n'),
    delayMs: 0,
    ...(script === undefined ? {} : { script }),
  });
  streamEvents = vi.fn(provider.streamEvents.bind(provider));
  const service = {
    provider: { streamEvents },
    providerId: 'mock' as const,
    model: 'mock',
    log: { info: mocks.info },
    contextTokens,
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
  return new Request('http://localhost/api/ai/import', {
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

function opsOf(frames: Frame[]): TreeOp[] {
  return frames.filter((f) => f.event === 'op').map((f) => parseTreeOp(JSON.parse(f.data)));
}

async function streamOf(body: object | string) {
  const response = await POST(post(typeof body === 'string' ? body : JSON.stringify(body)));
  expect(response.status).toBe(200);
  const text = await response.text();
  const frames = parseFrames(text);
  return { text, frames, ops: opsOf(frames) };
}

function readerOf(response: Response): ReadableStreamDefaultReader<Uint8Array> {
  if (response.body === null) throw new Error('the response has no body');
  return response.body.getReader();
}

function logText(): string {
  return JSON.stringify([
    mocks.info.mock.calls,
    mocks.warnLog.mock.calls,
    mocks.errorLog.mock.calls,
  ]);
}

// Build the wire JSON iteratively: JSON.stringify can consume the JavaScript stack on this input.
function deepRequest(nodeCount: number, duplicateAtDeepest = false): string {
  let nodes = '';
  for (let level = 0; level < nodeCount; level += 1) {
    const id = duplicateAtDeepest && level === nodeCount - 1 ? 'node-0' : `node-${String(level)}`;
    nodes += `{"id":"${id}","text":"x","children":[`;
  }
  const targetId = `node-${String(nodeCount - (duplicateAtDeepest ? 2 : 1))}`;
  return `{"text":"Deep","scope":"node","targetId":"${targetId}","title":"Deep","roots":[${nodes}${']}'.repeat(nodeCount)}]}`;
}

beforeEach(() => {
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
  vi.unstubAllEnvs();
});

function expectNoProviderWork(): void {
  expect(streamEvents).not.toHaveBeenCalled();
  expect(mocks.info).not.toHaveBeenCalled();
}

function expectNoResolutionOrProviderWork(): void {
  expect(mocks.aiServiceFor).not.toHaveBeenCalled();
  expectNoProviderWork();
  expect(mocks.mapsForUser).not.toHaveBeenCalled();
}

describe('POST /api/ai/import checks', () => {
  it('Form-encoded import body: 415 before the session or any provider work', async () => {
    const request = new Request('http://localhost/api/ai/import', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'text=x&scope=map',
    });

    const response = await POST(request);

    expect(response.status).toBe(415);
    await expect(response.json()).resolves.toEqual({ error: 'unsupported-media-type' });
    expect(mocks.requireUser).not.toHaveBeenCalled();
    expect(request.bodyUsed).toBe(false);
    expectNoResolutionOrProviderWork();
  });

  it.each([
    ['Signed out', {}],
    [
      'Binding mismatch',
      { cookie: 'mindsprout_session=t', 'x-mindsprout-session-binding': 'other' },
    ],
    ['Empty binding', { cookie: 'mindsprout_session=t', 'x-mindsprout-session-binding': '' }],
  ])('%s: 401 before reading the body or doing provider work', async (_name, headers) => {
    const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
    mocks.requireUser.mockResolvedValue(denied);
    const request = post(JSON.stringify(MAP_VALID), { headers });

    const response = await POST(request);

    expect(mocks.requireUser).toHaveBeenCalledExactlyOnceWith(request);
    expect(response).toBe(denied);
    await expect(response.json()).resolves.toEqual({ error: 'unauthenticated' });
    expect(request.bodyUsed).toBe(false);
    expectNoResolutionOrProviderWork();
  });

  it('Declared overflow: 413 without reading the body or resolving a provider', async () => {
    const json = JSON.stringify(MAP_VALID);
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
    const json = new TextEncoder().encode(JSON.stringify(MAP_VALID));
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
    const malformed = '{"text":';
    const input = post(malformed + ' '.repeat(MAP_BODY_BYTES - malformed.length), {
      headers: { 'content-length': String(MAP_BODY_BYTES) },
    });

    const response = await POST(input);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expectNoResolutionOrProviderWork();
  });

  it('Validation at the limit: malformed UTF-8 is 400 invalid-input without provider work', async () => {
    const response = await POST(post(new Uint8Array([0x7b, 0xff, 0x7d])));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expectNoResolutionOrProviderWork();
  });

  it.each<[string, object | string]>([
    ['Blank import text', { ...MAP_VALID, text: '   ' }],
    ['Unknown scope', { ...MAP_VALID, scope: 'floating' }],
    [
      'Map scope on a non-empty map',
      { ...MAP_VALID, roots: [outlineNode('root', 'Root', [outlineNode('child')])] },
    ],
    [
      'Map scope with a floating root',
      { ...MAP_VALID, roots: [outlineNode('root'), outlineNode('floating')] },
    ],
    [
      'Map scope on a non-root target',
      {
        ...NODE_VALID,
        scope: 'map',
        roots: [outlineNode('root', 'Root', [outlineNode('target')])],
      },
    ],
    ['Unknown import target', { ...NODE_VALID, targetId: 'absent' }],
    [
      'Duplicate import id',
      {
        ...NODE_VALID,
        roots: [outlineNode('target', 'T', [outlineNode('twin'), outlineNode('twin')])],
      },
    ],
    [
      'Note field in the import outline',
      { ...NODE_VALID, roots: [{ ...outlineNode('target'), note: PRIVATE_NODE }] },
    ],
    ['Deep invalid import nesting', deepRequest(20_000, true)],
  ])('%s: 400 invalid-input without provider work', async (_name, body) => {
    const json = typeof body === 'string' ? body : JSON.stringify(body);
    expect(new TextEncoder().encode(json).byteLength).toBeLessThan(MAP_BODY_BYTES);

    const response = await POST(post(json));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expectNoResolutionOrProviderWork();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it.each(['ai-unavailable', 'provider-settings-unavailable'] as const)(
    'Provider resolution: 503 %s without stream work',
    async (kind) => {
      mocks.aiServiceFor.mockReturnValue({ kind });

      const response = await POST(post(JSON.stringify(MAP_VALID)));

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ error: kind });
      expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
      expectNoProviderWork();
      expect(mocks.mapsForUser).not.toHaveBeenCalled();
    },
  );

  it('Validation before resolution: blank text with AI disabled is 400, not 503', async () => {
    mocks.aiServiceFor.mockReturnValue({ kind: 'ai-unavailable' });

    const response = await POST(post(JSON.stringify({ ...MAP_VALID, text: '   ' })));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expectNoResolutionOrProviderWork();
  });

  it('Deep valid nesting: 20000 levels streams from the mock to done, not 500', async () => {
    const body = deepRequest(20_000);
    expect(new TextEncoder().encode(body).byteLength).toBeLessThan(MAP_BODY_BYTES);

    const { frames, ops } = await streamOf(body);

    expect(frames.at(-1)).toEqual({ event: 'done', data: '{"truncated":false}' });
    expect(ops[0]).toMatchObject({ op: 'add_children', parentId: 'node-19999' });
    expect(streamEvents).toHaveBeenCalledOnce();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('Long text accepted: 300000 ASCII characters stream to done, not 400', async () => {
    const body = { ...MAP_VALID, text: 'a'.repeat(300_000) };
    expect(new TextEncoder().encode(JSON.stringify(body)).byteLength).toBeLessThan(MAP_BODY_BYTES);

    const response = await POST(post(JSON.stringify(body)));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(parseFrames(await response.text()).at(-1)).toEqual({
      event: 'done',
      data: '{"truncated":false}',
    });
  });

  it('Repeated imports are never throttled: three in a row each stream to done', async () => {
    for (let run = 0; run < 3; run += 1) {
      const response = await POST(post(JSON.stringify(MAP_VALID)));

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/event-stream');
      expect(parseFrames(await response.text()).at(-1)).toEqual({
        event: 'done',
        data: '{"truncated":false}',
      });
    }
    expect(streamEvents).toHaveBeenCalledTimes(3);
  });
});

// The default Import tree from the mock script (ai-provider "Mock Import, Chat and Summary scripts
// are deterministic"), with the route's `n` counter ids.
function defaultTree(target: string): TreeOp[] {
  const add = (parentId: string, from: number, texts: readonly string[]): TreeOp => ({
    op: 'add_children',
    parentId,
    children: texts.map((text, i) => ({ id: `n${String(from + i)}`, text })),
  });
  return [
    add(target, 1, ['要点 1', '要点 2', '要点 3', '要点 4']),
    add('n1', 5, ['要点 1.1', '要点 1.2', '要点 1.3']),
    add('n2', 8, ['要点 2.1', '要点 2.2', '要点 2.3']),
    add('n3', 11, ['要点 3.1', '要点 3.2', '要点 3.3']),
    add('n4', 14, ['要点 4.1', '要点 4.2', '要点 4.3']),
    add('n5', 17, ['要点 1.1.1', '要点 1.1.2']),
  ];
}

describe('POST /api/ai/import stream', () => {
  it('frames neither the usage nor the activity events the provider emits', async () => {
    const tap = tapEvents(createMockProvider({ idFactory: counterIds('t'), delayMs: 0 }));
    const service = { ...useProvider(), provider: tap.provider };
    mocks.aiServiceFor.mockReturnValue({ kind: 'service', service, source: 'platform' });

    const { frames } = await streamOf(MAP_VALID);

    expect(new Set(tap.tags)).toStrictEqual(new Set(['usage', 'activity', 'op']));
    expect(new Set(frames.map((frame) => frame.event))).toStrictEqual(new Set(['op', 'done']));
  });

  it('Mock map import streams the title, then the tree, then done; logs nothing private', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', PRIVATE_KEY);
    const response = await POST(post(JSON.stringify(MAP_VALID)));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const text = await response.text();
    const frames = parseFrames(text);
    expect(frames[0]?.data).toBe('{"op":"update_node","id":"root","text":"导入示例"}');
    expect(opsOf(frames)).toStrictEqual([
      { op: 'update_node', id: 'root', text: '导入示例' },
      ...defaultTree('root'),
    ]);
    expect(frames.at(-1)).toEqual({ event: 'done', data: '{"truncated":false}' });
    expect(frames).toHaveLength(8);
    expect(streamEvents).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mode: 'import', maxTurns: 8, effort: 'medium', limit: 'idle' }),
      expect.any(AbortSignal),
    );
    const task = streamEvents.mock.calls[0]?.[0] as { user: string; tools: { name: string }[] };
    expect(task.user).toBe(MAP_VALID.text);
    expect(task.tools.map((tool) => tool.name)).toEqual(['set_title', 'add_children']);
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        event: 'ai.generate',
        mode: 'import',
        source: 'platform',
        attempts: 1,
        ops: 7,
        outcome: 'done',
      }),
    );
    for (const sentinel of SENTINELS) {
      expect(logText()).not.toContain(sentinel);
      expect(text).not.toContain(sentinel);
    }
    expect(mocks.warnLog).not.toHaveBeenCalled();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('Mock node import on a populated floating tree: only new nodes under the target', async () => {
    const { text, frames, ops } = await streamOf(NODE_VALID);

    expect(ops).toStrictEqual(defaultTree('target'));
    expect(frames.at(-1)).toEqual({ event: 'done', data: '{"truncated":false}' });
    const task = streamEvents.mock.calls[0]?.[0] as { user: string; tools: { name: string }[] };
    expect(task.user).toContain(PRIVATE_TITLE);
    expect(task.user).toContain(PRIVATE_TEXT);
    expect(task.tools.map((tool) => tool.name)).toEqual(['add_children']);
    // Title and node text reach the provider in node scope; neither reaches a log or a frame.
    for (const sentinel of SENTINELS) {
      expect(logText()).not.toContain(sentinel);
      expect(text).not.toContain(sentinel);
    }
  });

  it('Existing nodes untouched in node scope: every op adds fresh ids under new or target nodes', async () => {
    const { ops } = await streamOf(NODE_VALID);

    const created = new Set<string>();
    for (const op of ops) {
      if (op.op !== 'add_children') throw new Error(`unexpected ${op.op}`);
      expect(op.parentId === 'target' || created.has(op.parentId)).toBe(true);
      for (const child of op.children) {
        expect(FOREST_IDS).not.toContain(child.id);
        created.add(child.id);
      }
    }
    expect(created.size).toBe(18);
  });

  it('User provider: streams to done with its source', async () => {
    useProvider(undefined, 'user');

    const { frames } = await streamOf(NODE_VALID);

    expect(frames.at(-1)).toEqual({ event: 'done', data: '{"truncated":false}' });
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ event: 'ai.generate', mode: 'import', source: 'user' }),
    );
  });

  it('Import error after partial output: one op, then provider-error with no marker anywhere', async () => {
    const { text, frames } = await streamOf({
      ...MAP_VALID,
      text: `mock:error-after-1\n${PRIVATE_TEXT}`,
    });

    expect(frames.map((frame) => frame.event)).toEqual(['op', 'error']);
    expect(frames[1]?.data).toBe(
      '{"code":"provider-error","message":"The AI provider request failed","source":"platform"}',
    );
    for (const sentinel of SENTINELS) {
      expect(logText()).not.toContain(sentinel);
      expect(text).not.toContain(sentinel);
    }
  });

  it('Import refusal frame: no op, one refused error', async () => {
    const { frames } = await streamOf({ ...MAP_VALID, text: 'mock:refused' });

    expect(frames).toHaveLength(1);
    expect(frames[0]?.event).toBe('error');
    expect(JSON.parse(frames[0]?.data ?? '')).toMatchObject({
      code: 'refused',
      source: 'platform',
    });
  });

  it('Stateless import: a completed request never touches the map store', async () => {
    const { frames } = await streamOf(MAP_VALID);

    expect(frames.at(-1)?.event).toBe('done');
    expect(mocks.mapsForUser).not.toHaveBeenCalled();
  });

  it('Browser stops the import after the first op: no further turn is requested', async () => {
    const browser = new AbortController();
    const providerWait = vi.fn(() => {
      browser.abort();
    });
    const addRoot = (id: string) => ({
      type: 'tool-input' as const,
      name: 'add_children',
      input: { parentId: 'root', children: [{ id, text: id }] },
    });
    const script = vi.fn<MockScript>(() => ({
      steps: [addRoot('a1'), { type: 'wait', onWait: providerWait }, addRoot('a2')],
      end: 'tool-use',
    }));
    useProvider(script);

    const response = await POST(post(JSON.stringify(MAP_VALID), { signal: browser.signal }));

    expect(response.status).toBe(200);
    const reader = readerOf(response);
    const first = await reader.read();
    expect(parseFrames(new TextDecoder().decode(first.value)).map((f) => f.event)).toEqual(['op']);
    await expect(reader.read()).resolves.toEqual({ done: true, value: undefined });
    expect(providerWait).toHaveBeenCalledOnce();
    expect(script.mock.calls).toEqual([[1]]);
    expect(streamEvents).toHaveBeenCalledTimes(1);
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: 'aborted', attempts: 1, ops: 1 }),
    );
  });

  it.each(['session', 'resolver'] as const)(
    'Safe 500 when the %s throws: fixed response and log without private text',
    async (source) => {
      const failure = new Error(SENTINELS.join(' '));
      if (source === 'resolver') {
        mocks.aiServiceFor.mockImplementation(() => {
          throw failure;
        });
      } else {
        mocks.requireUser.mockRejectedValue(failure);
      }

      const response = await POST(post(JSON.stringify(MAP_VALID)));

      expect(response.status).toBe(500);
      const text = await response.text();
      expect(text).toBe('{"error":"internal"}');
      expect(mocks.errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'ai.import.failed',
        errorName: 'Error',
      });
      for (const sentinel of SENTINELS) expect(logText()).not.toContain(sentinel);
      if (source === 'session') expect(mocks.aiServiceFor).not.toHaveBeenCalled();
      else expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
      expectNoProviderWork();
      expect(mocks.mapsForUser).not.toHaveBeenCalled();
      expect(mocks.warnLog).not.toHaveBeenCalled();
    },
  );
});

// The total and existing-children rules are covered in import-assembler.test.ts.
describe('POST /api/ai/import ops and caps', () => {
  const call = (parentId: string, ...ids: string[]) => ({
    type: 'tool-input' as const,
    name: 'add_children',
    input: { parentId, children: ids.map((id) => ({ id, text: `T ${id}` })) },
  });
  const title = (text: string) => ({
    type: 'tool-input' as const,
    name: 'set_title',
    input: { text },
  });

  it('reports truncation when a parent receives twelve children across calls', async () => {
    useProvider(() => ({
      steps: [
        call('root', 'a', 'b', 'c', 'd', 'e', 'f'),
        call('root', 'g', 'h', 'i', 'j', 'k', 'l'),
      ],
      end: 'natural',
    }));
    const { frames, ops } = await streamOf(NODE_VALID);
    expect(frames.map(({ event }) => event)).toEqual(['op', 'op', 'done']);
    const texts = ops.flatMap((op) =>
      op.op === 'add_children' ? op.children.map((child) => child.text) : [],
    );
    expect(texts).toEqual(Array.from('abcdefghij', (id) => 'T ' + id));
    expect(frames.at(-1)?.data).toBe('{"truncated":true}');
  });

  it('Import without a title: a map run that never names the map has no update_node', async () => {
    useProvider(() => ({ steps: [call('root', 'a', 'b')], end: 'natural' }));

    const { frames, ops } = await streamOf(MAP_VALID);

    expect(ops).toStrictEqual([
      {
        op: 'add_children',
        parentId: 'root',
        children: [
          { id: 'n1', text: 'T a' },
          { id: 'n2', text: 'T b' },
        ],
      },
    ]);
    expect(frames.at(-1)).toEqual({ event: 'done', data: '{"truncated":false}' });
  });

  it('Second title rejected: one update_node, then invalid-output', async () => {
    useProvider(() => ({ steps: [title('One'), title('Two')], end: 'tool-use' }));

    const { frames, ops } = await streamOf(MAP_VALID);

    expect(ops).toStrictEqual([{ op: 'update_node', id: 'root', text: 'One' }]);
    expect(frames.map((frame) => frame.event)).toEqual(['op', 'error']);
    expect(JSON.parse(frames[1]?.data ?? '')).toMatchObject({ code: 'invalid-output' });
  });

  it('Fifth level dropped: the call emits no op and the import continues', async () => {
    useProvider(() => ({
      steps: [
        call('root', 'l1'),
        call('l1', 'l2'),
        call('l2', 'l3'),
        call('l3', 'l4'),
        call('l4', 'l5'),
        call('root', 'z'),
      ],
      end: 'natural',
    }));

    const { frames, ops } = await streamOf(NODE_VALID);

    expect(ops.map((op) => (op.op === 'add_children' ? op.parentId : op.op))).toEqual([
      'target',
      'n1',
      'n2',
      'n3',
      'target',
    ]);
    expect(frames.at(-1)).toEqual({ event: 'done', data: '{"truncated":true}' });
  });
});

// Spec ai-import-api "An import that does not fit the context is refused before the provider call"
// and ai-context-budget "An import that does not fit is refused": ratio 1, after admission.
describe('POST /api/ai/import context fit', () => {
  const cjk = (count: number): string => '汉'.repeat(count);

  async function expectTooLarge(body: ImportRequest, source: 'platform' | 'user'): Promise<void> {
    const response = await POST(post(JSON.stringify(body)));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-store');
    // Exactly one error frame: no op, no done.
    expect(await response.text()).toBe(
      `event: error\ndata: {"code":"context-too-large","message":"The request does not fit the model context length","source":"${source}"}\n\n`,
    );
    expectNoProviderWork();
  }

  it.each([10_000, 3000])(
    'Import too large for the context: %i CJK characters at 1000 tokens, no provider call',
    async (count) => {
      useProvider(undefined, 'platform', 1000);

      await expectTooLarge({ ...MAP_VALID, text: cjk(count) }, 'platform');
    },
  );

  it('User provider: the refusal carries the source user', async () => {
    useProvider(undefined, 'user', 1000);

    await expectTooLarge({ ...NODE_VALID, text: cjk(10_000) }, 'user');
  });

  it('Refusal follows admission: oversized text with an unknown target is 400 invalid-input', async () => {
    useProvider(undefined, 'platform', 1000);

    const response = await POST(
      post(JSON.stringify({ ...NODE_VALID, text: cjk(10_000), targetId: 'absent' })),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expectNoProviderWork();
  });

  // The bound varies with the context length, not the text: the estimate E of the instruction plus
  // the text sits exactly at floor(C × 0.8). A chat calibration of 4 would push it far over.
  it.each([
    ['exactly at the bound is sent', 0, true],
    ['one context token short is refused', -1, false],
  ])('Import ignores calibration: %s', async (_name, offset, sent) => {
    const estimate = estimateTokens(IMPORT_SYSTEM_PROMPTS.map + MAP_VALID.text);
    const context = Math.ceil((estimate * 5) / 4);
    expect(Math.floor(context * 0.8)).toBe(estimate);
    mocks.chatHistoryForUser.mockReturnValue({
      modelView: vi.fn().mockResolvedValue({
        summary: null,
        turns: [],
        calibration: { inputTokens: 4 * estimate, estimatedTokens: estimate },
      }),
    });
    useProvider(undefined, 'platform', context + offset);

    if (sent) {
      const { frames } = await streamOf(MAP_VALID);
      expect(frames.at(-1)).toEqual({ event: 'done', data: '{"truncated":false}' });
      expect(streamEvents).toHaveBeenCalledOnce();
    } else {
      await expectTooLarge(MAP_VALID, 'platform');
    }
    expect(mocks.chatHistoryForUser).not.toHaveBeenCalled();
  });
});
