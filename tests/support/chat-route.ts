import { expect, type Mock, vi } from 'vitest';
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
export function chatService(info: Mock, script?: MockScript) {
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
    contextTokens: 500_000,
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
