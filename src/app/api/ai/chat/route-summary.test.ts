import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { fits, requestText } from '@/contexts/ai/application/context-budget';
import { ProviderRefusedError, ProviderTransportError } from '@/contexts/ai/domain/errors';
import type { MockScript } from '@/contexts/ai/infrastructure/providers/mock';

// The outcomes of the summary request inside the chat stream (ai-context-budget "A summary request
// is retried once and fails closed", ai-chat-api "Chat refusals for context are error events",
// "The stored history is read before the stream opens"). Every request here has three long stored
// turns and a context length that fits only once they are summarised; route-fit.test.ts holds the
// fit order.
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
  candidate,
  chatService,
  contextFor,
  LONG_TURNS,
  modesOf,
  parseFrames,
  post,
  PRIVATE_NOTE,
  PRIVATE_TITLE,
  SUMMARY,
  taskOf,
  turn,
  VALID,
} from '../../../../../tests/support/chat-route';
import { POST } from './route';

const SUMMARY_FAILED = {
  event: 'error',
  data: '{"code":"summary-failed","message":"The earlier conversation could not be summarised","source":"platform"}',
};
const PARTIAL = '半截';
const COMPLETE = '完整摘要';
// The context length at which only the request rebuilt with the mock's summary fits.
const BOUND = contextFor(candidate(VALID, SUMMARY, [], false));
type ScriptTurn = ReturnType<MockScript>;

let streamEvents: MockInstance;

function useProvider(script?: MockScript): void {
  const built = chatService(mocks.info, script, BOUND);
  streamEvents = built.streamEvents;
  mocks.aiServiceFor.mockReturnValue({
    kind: 'service',
    service: built.service,
    source: 'platform',
  });
}

// Plays one listed turn per provider call, in order; every later call is a text-only chat reply.
function calls(...turns: ScriptTurn[]): MockScript {
  let played = 0;
  return () => {
    played += 1;
    return turns[played - 1] ?? { steps: [{ type: 'text', delta: '答' }], end: 'natural' };
  };
}

function failing(...before: ScriptTurn['steps']): ScriptTurn {
  const failure = new ProviderTransportError('mock transport failed');
  return { steps: [...before, { type: 'error', error: failure }], end: 'natural' };
}

function summarising(text: string): ScriptTurn {
  return { steps: [{ type: 'text', delta: text }], end: 'natural' };
}

async function framesOf(body: object, signal?: AbortSignal) {
  const response = await POST(post(JSON.stringify(body), signal === undefined ? {} : { signal }));
  expect(response.status).toBe(200);
  return parseFrames(await response.text());
}

function logText(): string {
  return JSON.stringify([
    mocks.info.mock.calls,
    mocks.warnLog.mock.calls,
    mocks.errorLog.mock.calls,
  ]);
}

// The provider signal of the summary's first call.
function summarySignal(): AbortSignal {
  return streamEvents.mock.calls[0]?.[1] as AbortSignal;
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('AI_PROVIDER', 'mock');
  mocks.requireUser.mockResolvedValue({ id: 'user-id', username: 'alice', isAdmin: false });
  mocks.mapsForUser.mockReturnValue({ get: mocks.get });
  mocks.get.mockResolvedValue({ id: 'map-id' });
  mocks.chatHistoryForUser.mockReturnValue({ modelView: mocks.modelView, append: mocks.append });
  mocks.modelView.mockResolvedValue({ summary: null, turns: LONG_TURNS, calibration: null });
  mocks.append.mockResolvedValue(undefined);
  useProvider();
});
afterEach(() => {
  expect(mocks.errorLog).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe('POST /api/ai/chat summary retried once', () => {
  it('The bound fits only the request rebuilt with a summary', () => {
    expect(fits(requestText(candidate(VALID, null, LONG_TURNS, false)), 1, BOUND)).toBe(false);
    expect(fits(requestText(candidate(VALID, null, LONG_TURNS, true)), 1, BOUND)).toBe(false);
    expect(fits(requestText(candidate(VALID, SUMMARY, [], false)), 1, BOUND)).toBe(true);
  });

  it.each([
    ['fails before any text', failing(), COMPLETE],
    ['emits 半截 and then fails', failing({ type: 'text', delta: PARTIAL }), COMPLETE],
  ])(
    'First summary call %s, the second succeeds: two calls, the chat proceeds',
    async (_name, first, text) => {
      useProvider(calls(first, summarising(text)));

      const frames = await framesOf(VALID);

      expect(modesOf(streamEvents)).toEqual(['summary', 'summary', 'chat']);
      expect(frames.map((frame) => frame.event)).toEqual(['text', 'done']);
      expect(mocks.append).toHaveBeenNthCalledWith(1, 'map-id', { kind: 'summary', text });
      const sent = taskOf(streamEvents, 'chat');
      expect(sent.user).toBe(candidate(VALID, text, [], false).user);
      expect(sent.user).not.toContain(PARTIAL);
      expect(JSON.stringify(frames)).not.toContain(PARTIAL);
    },
  );

  it.each(['mock:summary-fails', 'mock:summary-fails-late'])(
    'A covered turn %s: two summary calls, one summary-failed, the history unchanged',
    async (marker) => {
      const turns = [turn(marker, '答'.repeat(300)), ...LONG_TURNS.slice(1)];
      expect(fits(requestText(candidate(VALID, null, turns, true)), 1, BOUND)).toBe(false);
      mocks.modelView.mockResolvedValue({ summary: null, turns, calibration: null });

      const frames = await framesOf(VALID);

      expect(frames).toEqual([SUMMARY_FAILED]);
      expect(modesOf(streamEvents)).toEqual(['summary', 'summary']);
      expect(mocks.append).not.toHaveBeenCalled();
    },
  );
});

describe('POST /api/ai/chat summary fails closed', () => {
  it('Summary refused: one call, summary-failed, no chat call', async () => {
    const refusal = new ProviderRefusedError('mock refused');
    useProvider(calls({ steps: [{ type: 'error', error: refusal }], end: 'natural' }));

    const frames = await framesOf(VALID);

    expect(frames).toEqual([SUMMARY_FAILED]);
    expect(modesOf(streamEvents)).toEqual(['summary']);
    expect(mocks.append).not.toHaveBeenCalled();
  });

  it('Summary times out: the idle limit aborts the one call, summary-failed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let waiting: () => void = () => undefined;
    const waited = new Promise<void>((resolve) => {
      waiting = resolve;
    });
    const onWait = () => {
      waiting();
    };
    useProvider(calls({ steps: [{ type: 'wait', onWait }], end: 'natural' }));

    const response = await POST(post(JSON.stringify(VALID)));
    const body = response.text();
    await waited;
    await vi.advanceTimersByTimeAsync(120_000);

    expect(parseFrames(await body)).toEqual([SUMMARY_FAILED]);
    expect(modesOf(streamEvents)).toEqual(['summary']);
    expect(summarySignal().aborted).toBe(true);
    expect(mocks.append).not.toHaveBeenCalled();
  });

  it('Summary cannot be stored: summary-failed, one warn without content, no chat call, no turn', async () => {
    const sentinels = [
      SUMMARY,
      PRIVATE_TITLE,
      PRIVATE_NOTE,
      VALID.message,
      LONG_TURNS[0]?.userText,
    ];
    // Postgres errors carry the query parameters: the summary text.
    mocks.append.mockRejectedValue(new Error(`insert failed: ${sentinels.join(' ')}`));

    const frames = await framesOf(VALID);

    expect(frames).toEqual([SUMMARY_FAILED]);
    expect(modesOf(streamEvents)).toEqual(['summary']);
    expect(mocks.append).toHaveBeenCalledExactlyOnceWith('map-id', {
      kind: 'summary',
      text: SUMMARY,
    });
    expect(mocks.warnLog).toHaveBeenCalledExactlyOnceWith({
      event: 'ai.chat.summary.store.failed',
      errorName: 'Error',
    });
    for (const sentinel of sentinels) expect(logText()).not.toContain(sentinel);
  });

  it('Client disconnects during the summary: the call observes the abort, nothing is stored', async () => {
    const browser = new AbortController();
    useProvider(
      calls({
        steps: [
          {
            type: 'wait',
            onWait: () => {
              browser.abort();
            },
          },
        ],
        end: 'natural',
      }),
    );

    const frames = await framesOf(VALID, browser.signal);

    expect(frames).toEqual([]);
    expect(modesOf(streamEvents)).toEqual(['summary']);
    expect(summarySignal().aborted).toBe(true);
    expect(mocks.append).not.toHaveBeenCalled();
  });
});

describe('POST /api/ai/chat summary and the history read', () => {
  it('One history read per request, also when a summary is stored; logs name each mode', async () => {
    const frames = await framesOf(VALID);

    expect(frames.at(-1)?.event).toBe('done');
    expect(mocks.chatHistoryForUser).toHaveBeenCalledOnce();
    expect(mocks.modelView).toHaveBeenCalledExactlyOnceWith('map-id');
    expect(mocks.append).toHaveBeenNthCalledWith(1, 'map-id', { kind: 'summary', text: SUMMARY });
    expect(mocks.info.mock.calls.map(([fields]) => (fields as { mode: string }).mode)).toEqual([
      'summary',
      'chat',
    ]);
    expect(logText()).not.toContain(SUMMARY);
  });
});
