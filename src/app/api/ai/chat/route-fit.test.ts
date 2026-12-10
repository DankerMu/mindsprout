import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { estimateTokens, fits, requestText } from '@/contexts/ai/application/context-budget';
import type { AiTask } from '@/contexts/ai/application/provider';
import { summaryTask } from '@/contexts/ai/application/summary-prompt';
import type { ChatRequest } from '@/contexts/ai/domain/chat-request';
import type { MockScript } from '@/contexts/ai/infrastructure/providers/mock';

// The chat fit order (ai-context-budget "A chat that does not fit is compacted in a fixed order",
// "Chat occupancy is calibrated by the map's last reported usage", "A summary covers the model's
// view"). Every bound is derived from the real builders, and each test asserts the fits() facts
// it relies on. route-summary.test.ts holds the outcomes of the summary request itself.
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
  EMPTY_VIEW,
  LONG_TURNS,
  modesOf,
  node,
  parseFrames,
  post,
  PRIVATE_NOTE,
  SUMMARY,
  taskOf,
  turn,
  VALID,
} from '../../../../../tests/support/chat-route';
import { POST } from './route';

// The mock's default reply (mock.ts CHAT_REPLY).
const REPLY = '好的，已按你的要求调整导图。';
const SUMMARY_OPENING = `此前对话的总结：\n${SUMMARY}\n\n`;
const CONTEXT_TOO_LARGE = {
  event: 'error',
  data: '{"code":"context-too-large","message":"The request does not fit the model context length","source":"platform"}',
};
const LONG_NOTE = '备注'.repeat(200);
const SELECTED_NOTE = '选中备注';
// One selected node with a note and two unselected nodes with long notes; only hiding notes fits.
const LARGE: ChatRequest = {
  ...VALID,
  roots: [
    node('root', {
      children: [
        node('a', { note: LONG_NOTE }),
        node('b', { note: SELECTED_NOTE }),
        node('c', { note: LONG_NOTE }),
      ],
    }),
  ],
  selectedIds: ['b'],
};
// A map without notes: its hidden-notes request equals its full one.
const NO_NOTES: ChatRequest = {
  ...VALID,
  roots: [node('root', { children: [node('a'), node('b'), node('c')] })],
};

let streamEvents: MockInstance;

function useProvider(contextTokens: number, script?: MockScript): void {
  const built = chatService(mocks.info, script, contextTokens);
  streamEvents = built.streamEvents;
  mocks.aiServiceFor.mockReturnValue({
    kind: 'service',
    service: built.service,
    source: 'platform',
  });
}

async function framesOf(body: ChatRequest) {
  const response = await POST(post(JSON.stringify(body)));
  expect(response.status).toBe(200);
  return parseFrames(await response.text());
}

function viewOf(turns: readonly ReturnType<typeof turn>[], summary: string | null = null) {
  return { summary, turns, calibration: null };
}

// The turn row stored for the chat call, with the estimate of the request sent.
function expectTurnStored(): void {
  expect(mocks.append).toHaveBeenLastCalledWith(
    'map-id',
    expect.objectContaining({
      kind: 'turn',
      status: 'completed',
      estimatedTokens: estimateTokens(requestText(taskOf(streamEvents, 'chat'))),
    }),
  );
}

// The outline lines marked as having a hidden note; the Legend line names the marker too.
function hiddenNotes(task: AiTask): number {
  const lines = task.user.split('\n').filter((line) => !line.startsWith('Legend: '));
  return lines.filter((line) => line.includes('<<HIDDEN NOTE>>')).length;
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
});
afterEach(() => {
  expect(mocks.errorLog).not.toHaveBeenCalled();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe('POST /api/ai/chat fit order', () => {
  it('Fits directly: no summary, every note and the stored turns are sent', async () => {
    const full = candidate(VALID, null, LONG_TURNS, false);
    const bound = contextFor(full);
    expect(fits(requestText(full), 1, bound)).toBe(true);
    mocks.modelView.mockResolvedValue(viewOf(LONG_TURNS));
    useProvider(bound);

    const frames = await framesOf(VALID);

    expect(frames.at(-1)?.event).toBe('done');
    expect(modesOf(streamEvents)).toEqual(['chat']);
    const sent = taskOf(streamEvents, 'chat');
    expect(sent.user).toBe(full.user);
    expect(sent.user).toContain(`<<NOTE ${PRIVATE_NOTE}>>`);
    expect(sent.messages).toHaveLength(6);
    expect(mocks.append).toHaveBeenCalledOnce();
    expectTurnStored();
  });

  it('Fit after summary: one summary stored, full notes, no prior messages; the next request uses it', async () => {
    const stored = turn(VALID.message, REPLY, 1);
    const next = candidate(VALID, SUMMARY, [stored], false);
    const bound = contextFor(next);
    expect(fits(requestText(candidate(VALID, null, LONG_TURNS, false)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(VALID, null, [], false)), 1, bound)).toBe(true);
    expect(fits(requestText(candidate(VALID, SUMMARY, [], false)), 1, bound)).toBe(true);
    expect(fits(requestText(next), 1, bound)).toBe(true);
    mocks.modelView.mockResolvedValue(viewOf(LONG_TURNS));
    useProvider(bound);

    const frames = await framesOf(VALID);

    expect(frames.at(-1)?.event).toBe('done');
    expect(modesOf(streamEvents)).toEqual(['summary', 'chat']);
    expect(mocks.append).toHaveBeenCalledTimes(2);
    expect(mocks.append).toHaveBeenNthCalledWith(1, 'map-id', { kind: 'summary', text: SUMMARY });
    const sent = taskOf(streamEvents, 'chat');
    expect(sent.user).toBe(candidate(VALID, SUMMARY, [], false).user);
    expect(sent.user.startsWith(SUMMARY_OPENING)).toBe(true);
    expect(sent.user).toContain(`<<NOTE ${PRIVATE_NOTE}>>`);
    expect(sent.messages).toEqual([]);
    expectTurnStored();

    // The store's view now ends at that summary, followed by the turn just stored.
    mocks.modelView.mockResolvedValue(viewOf([stored], SUMMARY));
    streamEvents.mockClear();
    await framesOf(VALID);

    expect(modesOf(streamEvents)).toEqual(['chat']);
    expect(taskOf(streamEvents, 'chat').user).toBe(next.user);
    expect(taskOf(streamEvents, 'chat').messages).toHaveLength(2);
  });

  it('Large map with stored turns: three requests in a row make no summary call', async () => {
    const stored = [1, 2, 3].map(() => turn(LARGE.message, REPLY, 1));
    const bound = contextFor(candidate(LARGE, null, stored, true));
    expect(fits(requestText(candidate(LARGE, null, [], false)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(LARGE, null, stored, true)), 1, bound)).toBe(true);
    useProvider(bound);

    for (const count of [1, 2, 3]) {
      mocks.modelView.mockResolvedValue(viewOf(stored.slice(0, count)));
      streamEvents.mockClear();
      mocks.append.mockClear();

      const frames = await framesOf(LARGE);

      expect(frames.at(-1)?.event).toBe('done');
      expect(modesOf(streamEvents)).toEqual(['chat']);
      const sent = taskOf(streamEvents, 'chat');
      expect(hiddenNotes(sent)).toBe(2);
      expect(sent.messages).toHaveLength(2 * count);
      expect(mocks.append).toHaveBeenCalledOnce();
      expectTurnStored();
    }
  });

  it('Summary after hiding notes: hidden notes, the new summary and no prior messages', async () => {
    const rebuilt = candidate(LARGE, SUMMARY, [], true);
    const bound = contextFor(rebuilt);
    expect(fits(requestText(candidate(LARGE, null, [], false)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(LARGE, null, LONG_TURNS, true)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(LARGE, null, [], true)), 1, bound)).toBe(true);
    mocks.modelView.mockResolvedValue(viewOf(LONG_TURNS));
    useProvider(bound);

    const frames = await framesOf(LARGE);

    expect(frames.at(-1)?.event).toBe('done');
    expect(modesOf(streamEvents)).toEqual(['summary', 'chat']);
    expect(mocks.append).toHaveBeenNthCalledWith(1, 'map-id', { kind: 'summary', text: SUMMARY });
    const sent = taskOf(streamEvents, 'chat');
    expect(sent.user).toBe(rebuilt.user);
    expect(sent.user.startsWith(SUMMARY_OPENING)).toBe(true);
    expect(hiddenNotes(sent)).toBe(2);
    expect(sent.messages).toEqual([]);
    expectTurnStored();
  });

  it('At most one summary: step 2 summarises, the rebuild does not fit, step 3 sends without turns', async () => {
    const bound = contextFor(candidate(LARGE, null, [], false));
    expect(fits(requestText(candidate(LARGE, null, LONG_TURNS, false)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(LARGE, null, [], false)), 1, bound)).toBe(true);
    expect(fits(requestText(candidate(LARGE, SUMMARY, [], false)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(LARGE, SUMMARY, LONG_TURNS, true)), 1, bound)).toBe(false);
    const rebuilt = candidate(LARGE, SUMMARY, [], true);
    expect(fits(requestText(rebuilt), 1, bound)).toBe(true);
    mocks.modelView.mockResolvedValue(viewOf(LONG_TURNS));
    useProvider(bound);

    const frames = await framesOf(LARGE);

    expect(frames.at(-1)?.event).toBe('done');
    expect(modesOf(streamEvents)).toEqual(['summary', 'chat']);
    expect(mocks.append).toHaveBeenCalledTimes(2);
    expect(mocks.append).toHaveBeenNthCalledWith(1, 'map-id', { kind: 'summary', text: SUMMARY });
    const sent = taskOf(streamEvents, 'chat');
    expect(sent.user).toBe(rebuilt.user);
    expect(sent.messages).toEqual([]);
    expectTurnStored();
  });

  it.each([
    ['Refusal: no stored turns', []],
    ['Map too large with stored turns', LONG_TURNS],
  ])('%s: one context-too-large, no provider call, nothing stored', async (_name, turns) => {
    const bound = contextFor(candidate(LARGE, null, [], true)) - 2;
    expect(fits(requestText(candidate(LARGE, null, [], true)), 1, bound)).toBe(false);
    mocks.modelView.mockResolvedValue(viewOf(turns));
    useProvider(bound);

    const frames = await framesOf(LARGE);

    expect(frames).toEqual([CONTEXT_TOO_LARGE]);
    expect(streamEvents).not.toHaveBeenCalled();
    expect(mocks.info).not.toHaveBeenCalled();
    expect(mocks.append).not.toHaveBeenCalled();
    expect(mocks.modelView).toHaveBeenCalledOnce();
  });

  it('Summary kept after refusal: the summary stays stored and no turn follows', async () => {
    const bound = contextFor(candidate(NO_NOTES, null, [], false));
    expect(fits(requestText(candidate(NO_NOTES, null, [], false)), 1, bound)).toBe(true);
    expect(fits(requestText(candidate(NO_NOTES, null, LONG_TURNS, false)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(NO_NOTES, SUMMARY, [], false)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(NO_NOTES, SUMMARY, [], true)), 1, bound)).toBe(false);
    mocks.modelView.mockResolvedValue(viewOf(LONG_TURNS));
    useProvider(bound);

    const frames = await framesOf(NO_NOTES);

    expect(frames).toEqual([CONTEXT_TOO_LARGE]);
    expect(modesOf(streamEvents)).toEqual(['summary']);
    expect(mocks.append).toHaveBeenCalledExactlyOnceWith('map-id', {
      kind: 'summary',
      text: SUMMARY,
    });
  });

  it('Fit only after hiding notes: the selected note stays, two notes are hidden, no summary', async () => {
    const hidden = candidate(LARGE, null, [], true);
    const bound = contextFor(hidden);
    expect(fits(requestText(candidate(LARGE, null, [], false)), 1, bound)).toBe(false);
    expect(fits(requestText(hidden), 1, bound)).toBe(true);
    useProvider(bound);

    const frames = await framesOf(LARGE);

    expect(frames.at(-1)?.event).toBe('done');
    expect(modesOf(streamEvents)).toEqual(['chat']);
    const sent = taskOf(streamEvents, 'chat');
    expect(sent.user).toBe(hidden.user);
    expect(sent.user).toContain(`<<NOTE ${SELECTED_NOTE}>>`);
    expect(sent.user).toContain('1 [n2] A <<HIDDEN NOTE>>');
    expect(hiddenNotes(sent)).toBe(2);
    expect(sent.user).not.toContain(LONG_NOTE);
    expectTurnStored();
  });

  it('A note edit on a hidden note fails the attempt: invalid-output, nothing stored', async () => {
    const bound = contextFor(candidate(LARGE, null, [], true));
    expect(fits(requestText(candidate(LARGE, null, [], false)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(LARGE, null, [], true)), 1, bound)).toBe(true);
    useProvider(bound, () => ({
      steps: [{ type: 'tool-input', name: 'update_node', input: { node: 'n2', note: '改写' } }],
      end: 'tool-use',
    }));

    const frames = await framesOf(LARGE);

    expect(frames.map((frame) => frame.event)).toEqual(['error']);
    expect(JSON.parse(frames[0]?.data ?? '')).toMatchObject({ code: 'invalid-output' });
    expect(modesOf(streamEvents)).toEqual(['chat', 'chat']);
    expect(hiddenNotes(taskOf(streamEvents, 'chat'))).toBe(2);
    expect(mocks.append).not.toHaveBeenCalled();
  });

  it('Summary input: the previous summary and exactly the turns after it', async () => {
    const view = viewOf([turn('第四问', '答'.repeat(300)), turn('第五问', '答'.repeat(300))], 'S');
    const bound = contextFor(candidate(VALID, SUMMARY, [], false));
    expect(fits(requestText(candidate(VALID, 'S', view.turns, false)), 1, bound)).toBe(false);
    expect(fits(requestText(candidate(VALID, 'S', [], false)), 1, bound)).toBe(true);
    expect(fits(requestText(candidate(VALID, SUMMARY, [], false)), 1, bound)).toBe(true);
    mocks.modelView.mockResolvedValue(view);
    useProvider(bound);

    await framesOf(VALID);

    expect(modesOf(streamEvents)).toEqual(['summary', 'chat']);
    expect(taskOf(streamEvents, 'summary').user).toBe(summaryTask('S', view.turns).user);
  });
});

describe('POST /api/ai/chat fit ratio', () => {
  it('Provider reports no usage: ratio 1, so a request at the bound is sent', async () => {
    const full = candidate(VALID, null, LONG_TURNS, false);
    const bound = contextFor(full);
    expect(fits(requestText(full), 1, bound)).toBe(true);
    expect(fits(requestText(full), 1.1, bound)).toBe(false);
    mocks.modelView.mockResolvedValue(viewOf(LONG_TURNS));
    useProvider(bound);

    await framesOf(VALID);

    expect(modesOf(streamEvents)).toEqual(['chat']);
    expect(taskOf(streamEvents, 'chat').messages).toHaveLength(6);
  });

  // One stored turn and a bound at ratio 2: the same request is sent whole at ratios 1 and 2, needs
  // a summary at 3 and is refused at 4, so only the ratio 3 row asks for a summary.
  const oneTurn = LONG_TURNS.slice(0, 1);
  it.each([
    ['no stored pair (ratio 1): sent with its turn', null, ['chat'], null, oneTurn],
    [
      'a stored pair of ratio 3: summarised, then sent without turns',
      { inputTokens: 3000, estimatedTokens: 1000 },
      ['summary', 'chat'],
      SUMMARY,
      [],
    ],
  ])('Same request, %s', async (_name, pair, modes, summary, sentTurns) => {
    const bound = contextFor(candidate(VALID, null, oneTurn, false), 2);
    const sendable = (text: string | null, turns: typeof oneTurn, hide: boolean, ratio: number) =>
      fits(requestText(candidate(VALID, text, turns, hide)), ratio, bound);
    expect([1, 2, 3].map((ratio) => sendable(null, oneTurn, false, ratio))).toEqual([
      true,
      true,
      false,
    ]);
    expect(sendable(null, [], false, 3)).toBe(true);
    expect(sendable(SUMMARY, [], false, 3)).toBe(true);
    expect(sendable(null, [], false, 4)).toBe(false);
    expect(sendable(null, [], true, 4)).toBe(false);
    mocks.modelView.mockResolvedValue({ ...viewOf(oneTurn), calibration: pair });
    useProvider(bound);

    const frames = await framesOf(VALID);

    expect(frames.at(-1)?.event).toBe('done');
    expect(modesOf(streamEvents)).toEqual(modes);
    const expected = candidate(VALID, summary, sentTurns, false);
    expect(taskOf(streamEvents, 'chat').user).toBe(expected.user);
    expect(taskOf(streamEvents, 'chat').messages).toEqual(expected.messages);
    const summaries = summary === null ? [] : [['map-id', { kind: 'summary', text: summary }]];
    expect(mocks.append.mock.calls.slice(0, -1)).toEqual(summaries);
    expectTurnStored();
  });

  it('Calibrated ratio 3 from the stored pair turns a request that fits at 1 into a refusal', async () => {
    const full = candidate(VALID, null, [], false);
    const bound = contextFor(full);
    expect(fits(requestText(full), 1, bound)).toBe(true);
    expect(fits(requestText(candidate(VALID, null, [], true)), 3, bound)).toBe(false);
    mocks.modelView.mockResolvedValue({
      ...EMPTY_VIEW,
      calibration: { inputTokens: 3000, estimatedTokens: 1000 },
    });
    useProvider(bound);

    const frames = await framesOf(VALID);

    expect(frames).toEqual([CONTEXT_TOO_LARGE]);
    expect(streamEvents).not.toHaveBeenCalled();
    expect(mocks.append).not.toHaveBeenCalled();
  });
});
