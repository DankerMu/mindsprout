import { expect, type Mock, type MockInstance, vi } from 'vitest';
import { chatTask } from '../../src/contexts/ai/application/chat-prompt';
import { estimateTokens, requestText } from '../../src/contexts/ai/application/context-budget';
import type { AiTask } from '../../src/contexts/ai/application/provider';
import { renderHistory } from '../../src/contexts/ai/application/render-history';
import type { ChatRequest } from '../../src/contexts/ai/domain/chat-request';
import type { ChatNode } from '../../src/contexts/ai/domain/chat-tool';
import {
  createMockProvider,
  type MockScript,
} from '../../src/contexts/ai/infrastructure/providers/mock';
import { counterIds } from './provider-transport';

// Requests, frames and the mock service shared by the chat route's test files. Each test file
// mocks its own services (vi.hoisted/vi.mock are per file) and imports the route itself.

export const PRIVATE_TITLE = '私密计划';
export const PRIVATE_NOTE = '私密备注';
export const NO_CHANGES = { added: 0, updated: 0, deleted: 0, moved: 0 };

// One turn of the store's model view (ChatTurnText): no kind, id, status or timestamp.
export function turn(userText: string, assistantText: string, added = 0) {
  return { userText, assistantText, changes: { ...NO_CHANGES, added } };
}

type ViewTurn = ReturnType<typeof turn>;

// The store's model view of a map with no history.
export const EMPTY_VIEW = { summary: null, turns: [], calibration: null };

export function node(id: string, extra: Partial<ChatNode> = {}): ChatNode {
  return { id, text: id.toUpperCase(), children: [], ...extra };
}

// Three first-level nodes under the primary root (mock:edit-all needs them). The forest ids never
// start with the server id prefix `srv`, so a created id cannot collide with an existing one.
export const ROOTS: ChatNode[] = [
  node('root', {
    children: [node('a', { note: PRIVATE_NOTE, color: 'blue' }), node('b'), node('c')],
  }),
];
export const VALID: ChatRequest = {
  mapId: 'map-id',
  message: '你好',
  title: PRIVATE_TITLE,
  roots: ROOTS,
  selectedIds: ['b'],
};

// The real mock adapter, paced at 0 ms, with counter ids; `streamEvents` is spied, not replaced.
// `contextTokens` defaults to the env default, under which every test request fits.
export function chatService(info: Mock, script?: MockScript, contextTokens = 500_000) {
  const provider = createMockProvider({
    idFactory: counterIds('srv'),
    delayMs: 0,
    ...(script === undefined ? {} : { script }),
  });
  const streamEvents = vi.fn(provider.streamEvents.bind(provider));
  const service = {
    provider: { streamEvents },
    providerId: 'mock' as const,
    model: 'mock',
    log: { info },
    contextTokens,
  };
  return { service, streamEvents };
}

export function post(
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

export interface Frame {
  event: string;
  data: string;
}

export function parseFrames(text: string): Frame[] {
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

// The mock's fixed summary text (mock.ts SUMMARY_TEXT).
export const SUMMARY = '这是此前对话的摘要。';

// Three stored turns long enough that leaving them out decides whether a request fits.
export const LONG_TURNS = [1, 2, 3].map((n) =>
  turn(`第${String(n)}问${'问'.repeat(150)}`, `第${String(n)}答${'答'.repeat(150)}`),
);

// A chat request built by the real builders from a body, a summary, the turns sent as prior
// messages and the notes form: the candidates and tests of spec ai-context-budget "A chat that
// does not fit is compacted in a fixed order".
export function candidate(
  body: ChatRequest,
  summary: string | null,
  turns: readonly ViewTurn[],
  hideNotes: boolean,
): AiTask {
  const { title, roots, selectedIds, message } = body;
  const messages = renderHistory(turns.map((entry) => ({ kind: 'turn' as const, ...entry })));
  return chatTask({ title, roots, selectedIds, message, summary, messages, hideNotes });
}

// A context length whose four fifths hold the task's occupancy at `ratio`, or one token more:
// floor((ceil(t * 1.25) + 1) * 0.8) is t or t + 1. Tests assert fits() on both sides of a bound.
export function contextFor(task: AiTask, ratio = 1): number {
  const occupancy = Math.ceil(estimateTokens(requestText(task)) * ratio);
  return Math.ceil(occupancy * 1.25) + 1;
}

// The modes of the provider calls in order, and the task of the call in the given mode.
export function modesOf(streamEvents: MockInstance): string[] {
  return streamEvents.mock.calls.map(([task]) => (task as AiTask).mode);
}

export function taskOf(streamEvents: MockInstance, mode: AiTask['mode']): AiTask {
  const call = streamEvents.mock.calls.find(([task]) => (task as AiTask).mode === mode);
  if (call === undefined) throw new Error(`no ${mode} call`);
  return call[0] as AiTask;
}
