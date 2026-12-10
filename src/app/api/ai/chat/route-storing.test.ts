import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { estimateTokens, requestText } from '@/contexts/ai/application/context-budget';
import type { AiEvent, AiTask } from '@/contexts/ai/application/provider';
import type { MockScript } from '@/contexts/ai/infrastructure/providers/mock';

// The storing rule of the chat route (ai-chat-api "A chat turn is stored when its stream ends",
// ai-context-budget "Each chat turn records its estimate and reported usage"). route.test.ts holds
// the outcome of every other chat case; this file holds the storing order, numbers and failure.
const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
  get: vi.fn(),
  chatHistoryForUser: vi.fn(),
  modelView: vi.fn(),
  append: vi.fn(),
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

import {
  chatService,
  EMPTY_VIEW,
  NO_CHANGES,
  parseFrames,
  post,
  PRIVATE_NOTE,
  PRIVATE_TITLE,
  turn,
  VALID,
} from '../../../../../tests/support/chat-route';
import { POST } from './route';

const PRIVATE_MESSAGE = '私密问题';
// The mock's default reply (mock.ts CHAT_REPLY).
const REPLY = '好的，已按你的要求调整导图。';
const SENTINELS = [PRIVATE_TITLE, PRIVATE_NOTE, PRIVATE_MESSAGE, REPLY];
// The fixed input token count the mock reports on every model turn (mock.ts MOCK_INPUT_TOKENS).
const MOCK_INPUT_TOKENS = 1200;

let streamEvents: MockInstance;

function useProvider(script?: MockScript): void {
  const built = chatService(mocks.info, script);
  streamEvents = built.streamEvents;
  mocks.aiServiceFor.mockReturnValue({
    kind: 'service',
    service: built.service,
    source: 'platform',
  });
}

// A stub provider framed through the real generate(): exactly the listed events, no assembler.
function useEvents(events: AiEvent[]): void {
  const { service } = chatService(mocks.info);
  streamEvents = vi.fn(async function* () {
    await Promise.resolve();
    yield* events;
  });
  const stub = { ...service, provider: { streamEvents } };
  mocks.aiServiceFor.mockReturnValue({ kind: 'service', service: stub, source: 'platform' });
}

async function framesOf(body: object, signal?: AbortSignal) {
  const response = await POST(post(JSON.stringify(body), signal === undefined ? {} : { signal }));
  expect(response.status).toBe(200);
  return parseFrames(await response.text());
}

// The task the route sent on its first provider call.
function sentTask(): AiTask {
  return streamEvents.mock.calls[0]?.[0] as AiTask;
}

// The one turn the route stored for VALID's map, with the estimate of the request it sent.
function expectStored(row: {
  status: string;
  assistantText: string;
  changes: object;
  inputTokens: number | null;
}): void {
  expect(mocks.append).toHaveBeenCalledExactlyOnceWith('map-id', {
    kind: 'turn',
    userText: VALID.message,
    ...row,
    estimatedTokens: estimateTokens(requestText(sentTask())),
  });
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
  mocks.mapsForUser.mockReturnValue({ get: mocks.get });
  mocks.get.mockResolvedValue({ id: 'map-id' });
  mocks.chatHistoryForUser.mockReturnValue({ modelView: mocks.modelView, append: mocks.append });
  mocks.modelView.mockResolvedValue(EMPTY_VIEW);
  mocks.append.mockResolvedValue(undefined);
  useProvider();
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe('POST /api/ai/chat storing outcomes', () => {
  it('Failure with nothing sent: a refused chat stores no turn', async () => {
    const frames = await framesOf({ ...VALID, message: 'mock:refused' });

    expect(frames.map((frame) => frame.event)).toEqual(['error']);
    expect(mocks.append).not.toHaveBeenCalled();
  });

  it('Stop before anything was sent: usage alone stores no turn', async () => {
    const browser = new AbortController();
    // The mock reports usage before the wait.
    useProvider(() => ({
      steps: [
        {
          type: 'wait',
          onWait: () => {
            browser.abort();
          },
        },
      ],
      end: 'natural',
    }));

    const frames = await framesOf(VALID, browser.signal);

    expect(frames).toEqual([]);
    expect(mocks.append).not.toHaveBeenCalled();
  });

  it('Rolled-back turn: an abort after one op is stored as stopped, counting the op', async () => {
    const browser = new AbortController();
    const add = { parent: 'n1', children: [{ text: '新' }] };
    useProvider(() => ({
      steps: [
        { type: 'tool-input', name: 'add_children', input: add },
        {
          type: 'wait',
          onWait: () => {
            browser.abort();
          },
        },
      ],
      end: 'tool-use',
    }));

    const frames = await framesOf(VALID, browser.signal);

    expect(frames.map((frame) => frame.event)).toEqual(['op']);
    expectStored({
      status: 'stopped',
      assistantText: '',
      changes: { ...NO_CHANGES, added: 1 },
      inputTokens: MOCK_INPUT_TOKENS,
    });
  });
});

describe('POST /api/ai/chat storing numbers', () => {
  it.each<[string, AiEvent[], number | null]>([
    [
      'Usage recorded: the first input token count reported',
      [
        { type: 'usage', inputTokens: 111 },
        { type: 'text', delta: '答' },
        { type: 'usage', inputTokens: 222 },
      ],
      111,
    ],
    ['No usage recorded: no input token count', [{ type: 'text', delta: '答' }], null],
  ])('%s, with the estimate of the request sent', async (_name, events, inputTokens) => {
    useEvents(events);

    const frames = await framesOf(VALID);

    expect(frames.map((frame) => frame.event)).toEqual(['text', 'done']);
    expectStored({ status: 'completed', assistantText: '答', changes: NO_CHANGES, inputTokens });
  });

  it('The stored estimate covers the prior messages of the request sent', async () => {
    mocks.modelView.mockResolvedValue({ ...EMPTY_VIEW, turns: [turn('先问的', '先答的', 1)] });

    await framesOf(VALID);

    const task = sentTask();
    expect(task.messages).toHaveLength(2);
    const estimate = estimateTokens(requestText(task));
    expect(estimate).toBeGreaterThan(estimateTokens(requestText({ ...task, messages: [] })));
    expect(mocks.append).toHaveBeenCalledExactlyOnceWith(
      'map-id',
      expect.objectContaining({
        status: 'completed',
        inputTokens: MOCK_INPUT_TOKENS,
        estimatedTokens: estimate,
      }),
    );
  });
});

describe('POST /api/ai/chat storing order and failure', () => {
  // `sent`: the text and op frames before the terminal frame. The append is held open, and the
  // terminal frame must wait for it.
  it.each([
    ['done', VALID.message, 2],
    ['error', 'mock:error-after-1', 1],
  ])('Stored before %s: the terminal frame follows the append', async (terminal, message, sent) => {
    let release: () => void = () => undefined;
    mocks.append.mockReturnValue(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const response = await POST(post(JSON.stringify({ ...VALID, message })));
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    for (let read = 0; read < sent; read += 1) await reader.read();

    let settled = false;
    const last = reader.read().then((result) => {
      settled = true;
      return result;
    });
    await vi.waitFor(() => {
      expect(mocks.append).toHaveBeenCalledOnce();
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    release();
    const { value } = await last;
    const head = `event: ${terminal}\n`;
    expect(new TextDecoder().decode(value).slice(0, head.length)).toBe(head);
    await expect(reader.read()).resolves.toEqual({ done: true, value: undefined });
  });

  it.each([
    ['done', PRIVATE_MESSAGE],
    ['error', 'mock:error-after-1'],
  ])(
    'Storing fails: the %s frame is still sent, with one warn without content',
    async (terminal, message) => {
      // Postgres errors carry the query parameters: the message and the reply.
      mocks.append.mockRejectedValue(new Error(SENTINELS.join(' ')));

      const frames = await framesOf({ ...VALID, message });

      expect(frames.at(-1)?.event).toBe(terminal);
      expect(mocks.append).toHaveBeenCalledOnce();
      expect(mocks.warnLog).toHaveBeenCalledExactlyOnceWith({
        event: 'ai.chat.store.failed',
        errorName: 'Error',
      });
      expect(mocks.errorLog).not.toHaveBeenCalled();
      for (const sentinel of SENTINELS) expect(logText()).not.toContain(sentinel);
    },
  );
});
