import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { parseTreeOp, type TreeOp } from '@/contexts/ai/acl/map';
import type { ChatRequest } from '@/contexts/ai/domain/chat-request';
import type { ChatNode } from '@/contexts/ai/domain/chat-tool';
import { createMockProvider, type MockScript } from '@/contexts/ai/infrastructure/providers/mock';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
  get: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
  chatHistoryForUser: vi.fn(),
  modelView: vi.fn(),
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
const PRIVATE_TITLE = '私密计划';
const PRIVATE_NOTE = '私密备注';
const PRIVATE_MESSAGE = '私密问题';
const PRIVATE_KEY = 'private-chat-key-sentinel';
const PRIVATE_HISTORY = '私密往事';
// The mock's two fixed replies (mock.ts CHAT_REPLY and CHAT_TEXT_ONLY).
const REPLY = '好的，已按你的要求调整导图。';
const TEXT_ONLY_REPLY = '这是一条只用文字的回答。';
const SENTINELS = [
  PRIVATE_TITLE,
  PRIVATE_NOTE,
  PRIVATE_MESSAGE,
  PRIVATE_KEY,
  REPLY,
  PRIVATE_HISTORY,
];
const NO_CHANGES = { added: 0, updated: 0, deleted: 0, moved: 0 };
const SUMMARY_LABEL = '此前对话的总结';

// One turn of the store's model view (ChatTurnText): no kind, id, status or timestamp.
function turn(userText: string, assistantText: string, added = 0) {
  return { userText, assistantText, changes: { ...NO_CHANGES, added } };
}

// The store's model view of a map with no history.
const EMPTY_VIEW = { summary: null, turns: [], calibration: null };

function node(id: string, extra: Partial<ChatNode> = {}): ChatNode {
  return { id, text: id.toUpperCase(), children: [], ...extra };
}

// Three first-level nodes under the primary root (mock:edit-all needs them). The forest ids never
// start with the server id prefix `srv`, so a created id cannot collide with an existing one.
const ROOTS: ChatNode[] = [
  node('root', {
    children: [node('a', { note: PRIVATE_NOTE, color: 'blue' }), node('b'), node('c')],
  }),
];
const VALID: ChatRequest = {
  mapId: 'map-id',
  message: '你好',
  title: PRIVATE_TITLE,
  roots: ROOTS,
  selectedIds: ['b'],
};

let streamEvents: MockInstance;

// The real mock adapter, paced at 0 ms, with counter ids; `streamEvents` is spied, not replaced.
function useProvider(script?: MockScript, source: 'platform' | 'user' = 'platform') {
  const provider = createMockProvider({
    idFactory: counterIds('srv'),
    delayMs: 0,
    ...(script === undefined ? {} : { script }),
  });
  streamEvents = vi.fn(provider.streamEvents.bind(provider));
  const service = {
    provider: { streamEvents },
    providerId: 'mock' as const,
    model: 'mock',
    log: { info: mocks.info },
    contextTokens: 500_000,
  };
  mocks.aiServiceFor.mockReturnValue({ kind: 'service', service, source });
  return service;
}

function post(
  body: BodyInit,
  init: { headers?: Record<string, string>; signal?: AbortSignal; duplex?: 'half' } = {},
): Request {
  return new Request('http://localhost/api/ai/chat', {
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
      const match = /^event: (op|text|error|done)\ndata: ([^\n]*)$/.exec(chunk);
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
  expect(response.headers.get('content-type')).toBe('text/event-stream');
  expect(response.headers.get('cache-control')).toBe('no-store');
  const text = await response.text();
  const frames = parseFrames(text);
  return { text, frames, ops: opsOf(frames) };
}

// Built iteratively: JSON.stringify can consume the JavaScript stack on this input.
function deepRequest(levels: number): string {
  let nodes = '';
  for (let level = 0; level < levels; level += 1) {
    nodes += `{"id":"d${String(level)}","text":"x","children":[`;
  }
  return `{"mapId":"map-id","message":"你好","title":"Deep","selectedIds":[],"roots":[${nodes}${']}'.repeat(levels)}]}`;
}

function doneOf(changes: object): Frame {
  return { event: 'done', data: JSON.stringify({ changes }) };
}

function logText(): string {
  return JSON.stringify([
    mocks.info.mock.calls,
    mocks.warnLog.mock.calls,
    mocks.errorLog.mock.calls,
  ]);
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('AI_PROVIDER', 'mock');
  mocks.requireUser.mockResolvedValue({ id: 'user-id', username: 'alice', isAdmin: false });
  mocks.mapsForUser.mockReturnValue({ get: mocks.get, put: mocks.put, delete: mocks.remove });
  mocks.get.mockResolvedValue({ id: 'map-id' });
  mocks.chatHistoryForUser.mockReturnValue({ modelView: mocks.modelView });
  mocks.modelView.mockResolvedValue(EMPTY_VIEW);
  useProvider();
});
afterEach(() => {
  // The route reads the chat history but never writes the stored map.
  expect(mocks.put).not.toHaveBeenCalled();
  expect(mocks.remove).not.toHaveBeenCalled();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

function expectNoProviderWork(): void {
  expect(streamEvents).not.toHaveBeenCalled();
  expect(mocks.info).not.toHaveBeenCalled();
}

// The global order of a mock's first call; NaN (never less than anything) when it was not called.
function firstCall(fn: { mock: { invocationCallOrder: number[] } }): number {
  return fn.mock.invocationCallOrder[0] ?? Number.NaN;
}

function expectNoHistoryRead(): void {
  expect(mocks.chatHistoryForUser).not.toHaveBeenCalled();
  expect(mocks.modelView).not.toHaveBeenCalled();
}

function expectNothingAfterBody(): void {
  expect(mocks.mapsForUser).not.toHaveBeenCalled();
  expect(mocks.aiServiceFor).not.toHaveBeenCalled();
  expectNoHistoryRead();
  expectNoProviderWork();
}

async function expectError(request: Request, status: number, error: string): Promise<void> {
  const response = await POST(request);
  expect(response.status).toBe(status);
  await expect(response.json()).resolves.toEqual({ error });
}

describe('POST /api/ai/chat admission', () => {
  it('Form-encoded chat body: 415 before the session or any provider work', async () => {
    const request = new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'message=x',
    });

    await expectError(request, 415, 'unsupported-media-type');
    expect(mocks.requireUser).not.toHaveBeenCalled();
    expect(request.bodyUsed).toBe(false);
    expectNothingAfterBody();
  });

  it.each([
    ['Chat signed out', {}],
    [
      'Chat binding mismatch',
      { cookie: 'mindsprout_session=t', 'x-mindsprout-session-binding': 'other' },
    ],
    ['Empty binding', { cookie: 'mindsprout_session=t', 'x-mindsprout-session-binding': '' }],
  ])('%s: 401 before reading the body', async (_name, headers) => {
    const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
    mocks.requireUser.mockResolvedValue(denied);
    const request = post(JSON.stringify(VALID), { headers });

    const response = await POST(request);

    expect(mocks.requireUser).toHaveBeenCalledExactlyOnceWith(request);
    expect(response).toBe(denied);
    expect(request.bodyUsed).toBe(false);
    expectNothingAfterBody();
  });

  it('Chat declared overflow: 413 without reading the body', async () => {
    const json = JSON.stringify(VALID);
    const input = post(json + ' '.repeat(MAP_BODY_BYTES + 1 - json.length), {
      headers: { 'content-length': String(MAP_BODY_BYTES + 1) },
    });
    const bodyRead = vi.spyOn(input, 'body', 'get');

    await expectError(input, 413, 'too-large');
    expect(bodyRead).not.toHaveBeenCalled();
    expectNothingAfterBody();
  });

  it('Chat chunked overflow: 413 when the streamed bytes exceed 1 MiB', async () => {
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

    await expectError(post(stream, { duplex: 'half' }), 413, 'too-large');
    expectNothingAfterBody();
  });

  const blank = JSON.stringify({ ...VALID, message: ' ' });
  it.each<[string, Uint8Array<ArrayBuffer> | string]>([
    [
      'exactly 1 MiB failing the schema',
      blank + ' '.repeat(MAP_BODY_BYTES - Buffer.byteLength(blank)),
    ],
    ['malformed UTF-8', new Uint8Array([0x7b, 0xff, 0x7d])],
  ])('Chat validation at the limit: %s is 400, not 413', async (_name, body) => {
    if (typeof body === 'string') expect(Buffer.byteLength(body)).toBe(MAP_BODY_BYTES);

    await expectError(post(body), 400, 'invalid-input');
    expectNothingAfterBody();
  });

  // Every rejected body below keeps a valid selection, so only the named rule can reject it.
  const withNode = (extra: object) => ({
    ...VALID,
    roots: [{ ...node('root'), children: [{ ...node('b'), ...extra }] }],
  });
  it.each<[string, object]>([
    ['Blank message', { ...VALID, message: '   ' }],
    ['Selected id not in the forest', { ...VALID, selectedIds: ['absent'] }],
    ['Duplicate node id in chat', { ...VALID, roots: [...ROOTS, node('b')] }],
    ['Request colour not a token', withNode({ color: 'pink' })],
    ['Collapse state sent', withNode({ collapsed: true })],
    ['Position sent', withNode({ position: { x: 0, y: 0 } })],
    ['Empty map id', { ...VALID, mapId: '' }],
    ['No roots', { ...VALID, roots: [], selectedIds: [] }],
    ['Unknown field', { ...VALID, summary: 'x' }],
  ])('%s: 400 invalid-input before the map check', async (_name, body) => {
    await expectError(post(JSON.stringify(body)), 400, 'invalid-input');
    expectNothingAfterBody();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it.each<[string, object | string]>([
    ['A note and a colour token', withNode({ note: 'n', color: 'blue' })],
    ['Deep valid nesting of 20000 levels', deepRequest(20_000)],
  ])('%s: accepted and streamed to done', async (_name, body) => {
    const { frames } = await streamOf(body);

    expect(frames.at(-1)?.event).toBe('done');
  });

  it("Another user's map: 404 not-found without provider work", async () => {
    mocks.get.mockResolvedValue(undefined);

    await expectError(post(JSON.stringify(VALID)), 404, 'not-found');
    expect(mocks.mapsForUser).toHaveBeenCalledExactlyOnceWith('user-id');
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith('map-id');
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoHistoryRead();
    expectNoProviderWork();
  });

  it('Invalid body for a map not owned: 400, not 404', async () => {
    mocks.get.mockResolvedValue(undefined);

    await expectError(post(JSON.stringify({ ...VALID, message: '   ' })), 400, 'invalid-input');
    expectNothingAfterBody();
  });

  it('Map check before provider resolution: 404, not 503, with AI disabled', async () => {
    mocks.get.mockResolvedValue(undefined);
    mocks.aiServiceFor.mockReturnValue({ kind: 'ai-unavailable' });

    await expectError(post(JSON.stringify(VALID)), 404, 'not-found');
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoHistoryRead();
  });

  // History read follows provider resolution: a read that would fail is never reached.
  it.each(['ai-unavailable', 'provider-settings-unavailable'] as const)(
    'Own map with provider resolution %s: 503, not 500, without a history read',
    async (kind) => {
      mocks.aiServiceFor.mockReturnValue({ kind });
      mocks.modelView.mockRejectedValue(new Error(PRIVATE_HISTORY));

      await expectError(post(JSON.stringify(VALID)), 503, kind);
      expect(mocks.get).toHaveBeenCalledExactlyOnceWith('map-id');
      expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
      expectNoHistoryRead();
      expectNoProviderWork();
    },
  );

  it('Repeated chat is never refused for quota: 20 requests in a row stream to done', async () => {
    for (let run = 0; run < 20; run += 1) {
      const { frames } = await streamOf(VALID);
      expect(frames.at(-1)?.event).toBe('done');
    }
    expect(streamEvents).toHaveBeenCalledTimes(20);
    expect(mocks.modelView).toHaveBeenCalledTimes(20);
  });

  // `resolutions`: provider resolution runs before the history read, so a failed read follows it.
  it.each([
    ['session', 0],
    ['map check', 0],
    ['resolver', 1],
    ['history read', 1],
  ] as const)(
    'Safe 500 when the %s throws: JSON ai.chat.failed without private text',
    async (source, resolutions) => {
      const failure = new Error(SENTINELS.join(' '));
      if (source === 'session') mocks.requireUser.mockRejectedValue(failure);
      if (source === 'map check') mocks.get.mockRejectedValue(failure);
      if (source === 'resolver') {
        mocks.aiServiceFor.mockImplementation(() => {
          throw failure;
        });
      }
      if (source === 'history read') mocks.modelView.mockRejectedValue(failure);

      const response = await POST(post(JSON.stringify(VALID)));

      expect(response.status).toBe(500);
      expect(response.headers.get('content-type')).toMatch(/^application\/json/);
      await expect(response.text()).resolves.toBe('{"error":"internal"}');
      expect(mocks.errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'ai.chat.failed',
        errorName: 'Error',
      });
      for (const sentinel of SENTINELS) expect(logText()).not.toContain(sentinel);
      expect(mocks.aiServiceFor).toHaveBeenCalledTimes(resolutions);
      expectNoProviderWork();
    },
  );
});

describe('POST /api/ai/chat stream', () => {
  it('Mock chat with an edit: reply text, one child under the selected node, then done', async () => {
    const { text } = await streamOf(VALID);

    expect(text).toBe(
      `event: text\ndata: {"delta":"${REPLY}"}\n\n` +
        'event: op\ndata: {"op":"add_children","parentId":"b","children":[{"id":"srv1","text":"新想法"}]}\n\n' +
        'event: done\ndata: {"changes":{"added":1,"updated":0,"deleted":0,"moved":0}}\n\n',
    );
    // Empty history: the empty model view gives no prior messages.
    expect(streamEvents).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mode: 'chat', messages: [], text: 'stream', limit: 'idle' }),
      expect.any(AbortSignal),
    );
    // One history read per request, as the signed-in user, after resolution and before the stream.
    expect(mocks.chatHistoryForUser).toHaveBeenCalledExactlyOnceWith('user-id');
    expect(mocks.modelView).toHaveBeenCalledExactlyOnceWith('map-id');
    expect(firstCall(mocks.aiServiceFor)).toBeLessThan(firstCall(mocks.modelView));
    expect(firstCall(mocks.modelView)).toBeLessThan(firstCall(streamEvents));
    // No summary, the notes in full, and the message last.
    const task = streamEvents.mock.calls[0]?.[0] as { user: string };
    expect(task.user.startsWith(SUMMARY_LABEL)).toBe(false);
    expect(task.user).toContain(`<<NOTE ${PRIVATE_NOTE}>>`);
    expect(task.user.endsWith('\n\n用户消息：\n你好')).toBe(true);
  });

  // The store's view already ends at the latest summary (#565): turns before it never reach the
  // route, so the route test checks only how the view it is given becomes the request.
  it.each([
    [
      'Model view without a summary: both turns, in order, as prior messages',
      null,
      [turn('先问的', '先答的', 1), turn('被停下的', '')],
      [
        { role: 'user', text: '先问的' },
        { role: 'assistant', text: '先答的\n[改动：新增 1，修改 0，删除 0，移动 0]' },
        { role: 'user', text: '被停下的' },
        { role: 'assistant', text: '[改动：新增 0，修改 0，删除 0，移动 0]' },
      ],
      '',
    ],
    [
      'Model view after a summary: the summary opens the user message, turn 3 is the history',
      '摘要正文',
      [turn('第三问', '第三答')],
      [
        { role: 'user', text: '第三问' },
        { role: 'assistant', text: '第三答\n[改动：新增 0，修改 0，删除 0，移动 0]' },
      ],
      `${SUMMARY_LABEL}：\n摘要正文\n\n`,
    ],
    ['An empty summary still opens the user message', '', [], [], `${SUMMARY_LABEL}：\n\n\n`],
  ])('%s', async (_name, summary, turns, messages, opening) => {
    mocks.modelView.mockResolvedValue({ summary, turns, calibration: null });

    const { frames } = await streamOf(VALID);

    expect(frames.at(-1)?.event).toBe('done');
    const task = streamEvents.mock.calls[0]?.[0] as { user: string; messages: unknown };
    expect(task.messages).toStrictEqual(messages);
    expect(task.user.startsWith(`${opening}Map title: ${PRIVATE_TITLE}\n`)).toBe(true);
  });

  it('Mock chat without a selection: the one op adds under the primary root', async () => {
    const { frames, ops } = await streamOf({ ...VALID, selectedIds: [] });

    expect(ops).toStrictEqual([
      { op: 'add_children', parentId: 'root', children: [{ id: 'srv1', text: '新想法' }] },
    ]);
    expect(frames.at(-1)).toEqual(doneOf({ ...NO_CHANGES, added: 1 }));
  });

  it('Text-only reply: text, no op, and done with all counts 0', async () => {
    const { frames } = await streamOf({ ...VALID, message: 'mock:text-only' });

    expect(frames).toEqual([
      { event: 'text', data: JSON.stringify({ delta: TEXT_ONLY_REPLY }) },
      doneOf(NO_CHANGES),
    ]);
  });

  it('One edit of each kind: four ops counted once each; no layout state in any op', async () => {
    const { frames, ops } = await streamOf({ ...VALID, message: 'mock:edit-all' });

    expect(frames[0]).toEqual({ event: 'text', data: JSON.stringify({ delta: REPLY }) });
    expect(ops).toStrictEqual([
      { op: 'add_children', parentId: 'a', children: [{ id: 'srv1', text: '新想法' }] },
      { op: 'update_node', id: 'b', text: '改写的想法' },
      { op: 'delete_node', id: 'c' },
      { op: 'move_node', id: 'b', newParentId: 'root', index: 0 },
    ]);
    expect(frames.at(-1)).toEqual(doneOf({ added: 1, updated: 1, deleted: 1, moved: 1 }));
    for (const frame of frames.filter((f) => f.event === 'op')) {
      expect(frame.data).not.toMatch(/collapsed|position|add_root|"newParentId":null/);
    }
  });

  it.each(['platform', 'user'] as const)(
    'Error after partial output (%s): one op, then provider-error, no done',
    async (source) => {
      useProvider(undefined, source);

      const { frames } = await streamOf({ ...VALID, message: 'mock:error-after-1' });

      expect(frames.map((frame) => frame.event)).toEqual(['op', 'error']);
      expect(frames[1]?.data).toBe(
        `{"code":"provider-error","message":"The AI provider request failed","source":"${source}"}`,
      );
    },
  );

  it('Invalid output on every attempt: no text or op, one invalid-output error', async () => {
    const { frames } = await streamOf({ ...VALID, message: 'mock:invalid-first' });

    expect(frames).toHaveLength(1);
    expect(frames[0]?.event).toBe('error');
    expect(JSON.parse(frames[0]?.data ?? '')).toMatchObject({ code: 'invalid-output' });
    expect(streamEvents).toHaveBeenCalledTimes(2);
  });

  it('Invalid call after an op: no delete of the primary root, the earlier op stays', async () => {
    const tool = (name: string, input: object) => ({ type: 'tool-input' as const, name, input });
    useProvider(() => ({
      steps: [
        tool('add_children', { parent: 'n1', children: [{ text: '新' }] }),
        tool('delete_node', { node: 'n1' }),
      ],
      end: 'tool-use',
    }));

    const { frames, ops } = await streamOf(VALID);

    expect(ops).toStrictEqual([
      { op: 'add_children', parentId: 'root', children: [{ id: 'srv1', text: '新' }] },
    ]);
    expect(frames.map((frame) => frame.event)).toEqual(['op', 'error']);
    expect(JSON.parse(frames[1]?.data ?? '')).toMatchObject({ code: 'invalid-output' });
  });

  it('frames neither the usage nor the activity events the provider emits', async () => {
    const tap = tapEvents(createMockProvider({ idFactory: counterIds('srv'), delayMs: 0 }));
    const service = { ...useProvider(), provider: tap.provider };
    mocks.aiServiceFor.mockReturnValue({ kind: 'service', service, source: 'platform' });

    const { frames } = await streamOf(VALID);

    expect(new Set(tap.tags)).toStrictEqual(new Set(['usage', 'activity', 'text', 'op']));
    expect(frames.map((frame) => frame.event)).toEqual(['text', 'op', 'done']);
  });

  it('Browser stops the chat after the first text frame: the provider observes the abort', async () => {
    const browser = new AbortController();
    const providerWait = vi.fn(() => {
      browser.abort();
    });
    const script = vi.fn<MockScript>(() => ({
      steps: [
        { type: 'text', delta: '片段' },
        { type: 'wait', onWait: providerWait },
        { type: 'text', delta: '不该发送' },
      ],
      end: 'tool-use',
    }));
    useProvider(script);

    const response = await POST(post(JSON.stringify(VALID), { signal: browser.signal }));

    expect(response.status).toBe(200);
    if (response.body === null) throw new Error('the response has no body');
    const reader = response.body.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe('event: text\ndata: {"delta":"片段"}\n\n');
    await expect(reader.read()).resolves.toEqual({ done: true, value: undefined });
    expect(providerWait).toHaveBeenCalledOnce();
    expect(script.mock.calls).toEqual([[1]]);
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mode: 'chat', outcome: 'aborted', attempts: 1, ops: 0 }),
    );
  });

  it('Chat route logs without content: mode chat, then a failed history read logs ai.chat.failed', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', PRIVATE_KEY);
    const body = { ...VALID, message: PRIVATE_MESSAGE, selectedIds: ['a'] };
    const view = { ...EMPTY_VIEW, summary: PRIVATE_HISTORY, turns: [turn(PRIVATE_HISTORY, REPLY)] };
    mocks.modelView.mockResolvedValue(view);

    const { frames } = await streamOf(body);
    expect(frames.at(-1)?.event).toBe('done');
    expect(mocks.info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ event: 'ai.generate', mode: 'chat', source: 'platform' }),
    );

    // Postgres errors carry the query parameters; the failure log must not.
    mocks.modelView.mockRejectedValue(new Error(`history down: ${PRIVATE_HISTORY}`));
    await expectError(post(JSON.stringify(body)), 500, 'internal');
    expect(mocks.errorLog).toHaveBeenCalledExactlyOnceWith({
      event: 'ai.chat.failed',
      errorName: 'Error',
    });
    for (const sentinel of SENTINELS) expect(logText()).not.toContain(sentinel);
    expect(mocks.warnLog).not.toHaveBeenCalled();
  });
});
