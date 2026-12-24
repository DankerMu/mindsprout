import { describe, expect, it, vi } from 'vitest';
import { GenerateError } from '../../domain/errors';
import type { AiSourceEvent, ChatInput } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import { HttpAiSource } from './http-generate-source';

// Chat over a faked fetch (design D11, spec ai-chat-api). The shared stream, abort and
// connection-loss paths are proven in http-generate-source.test.ts.

const CHAT_INPUT: ChatInput = {
  mapId: 'm1',
  message: '  把 B 展开 ',
  title: ' 私密导图 ',
  roots: [
    {
      id: 'r',
      text: 'Root',
      note: 'root note',
      color: 'red',
      collapsed: true,
      children: [
        { id: 'a', text: 'A', note: '', children: [] },
        {
          id: 'b',
          text: 'B',
          color: 'blue',
          collapsed: true,
          children: [{ id: 'c', text: 'C', children: [] }],
        },
      ],
    },
    { id: 'f', text: 'Floating', note: 'floating note', position: { x: 10, y: 20 }, children: [] },
  ],
  selectedIds: ['a', 'f'],
};
const SENTINEL = 'server-diagnostic-577';
const OP: TreeOp = { op: 'add_children', parentId: 'a', children: [{ id: 'n', text: '新' }] };
const CHANGES = { added: 1, updated: 0, deleted: 0, moved: 0 };
const frame = (event: string, data: unknown): string =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const TEXT = frame('text', { delta: '好的，' });
const TEXT_EVENT: AiSourceEvent = { type: 'text', delta: '好的，' };

const sourceOf = (body: string | null, status = 200): HttpAiSource =>
  new HttpAiSource(() => Promise.resolve(new Response(body, { status })));

async function runChat(source: HttpAiSource) {
  const events: AiSourceEvent[] = [];
  try {
    for await (const event of source.chat(CHAT_INPUT, new AbortController().signal)) {
      events.push(event);
    }
    return { events, error: undefined };
  } catch (error) {
    return { events, error };
  }
}

const codeOf = (error: unknown): unknown => (error instanceof GenerateError ? error.code : error);

describe('HTTP chat source request', () => {
  it('POSTs the whole body with notes, colours and selection but no collapse or position, under the Session binding', async () => {
    const fetchChat = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(frame('done', { changes: CHANGES }))),
    );
    const { signal } = new AbortController();
    const events: AiSourceEvent[] = [];
    for await (const event of new HttpAiSource(fetchChat, 'binding-577').chat(CHAT_INPUT, signal)) {
      events.push(event);
    }
    expect(events).toStrictEqual([{ type: 'changes', changes: CHANGES }]);
    expect(fetchChat).toHaveBeenCalledOnce();
    const [url, init] = fetchChat.mock.calls[0] ?? [];
    expect(url).toBe('/api/ai/chat');
    expect(init?.method).toBe('POST');
    expect(init?.signal).toBe(signal);
    const headers = new Headers(init?.headers);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('x-mindsprout-session-binding')).toBe('binding-577');
    const body = init?.body;
    if (typeof body !== 'string') throw new Error('expected a serialized body');
    expect(JSON.parse(body)).toStrictEqual({
      mapId: 'm1',
      message: '  把 B 展开 ',
      title: ' 私密导图 ',
      roots: [
        {
          id: 'r',
          text: 'Root',
          note: 'root note',
          color: 'red',
          children: [
            { id: 'a', text: 'A', note: '', children: [] },
            { id: 'b', text: 'B', color: 'blue', children: [{ id: 'c', text: 'C', children: [] }] },
          ],
        },
        { id: 'f', text: 'Floating', note: 'floating note', children: [] },
      ],
      selectedIds: ['a', 'f'],
    });
  });
});

describe('HTTP chat source frames', () => {
  it('yields text, op, text and the changes in order, then ends', async () => {
    const more = frame('text', { delta: '已添加。' });
    const done = frame('done', { changes: CHANGES });
    const { events, error } = await runChat(sourceOf(TEXT + frame('op', OP) + more + done));
    expect({ events, error }).toStrictEqual({
      events: [
        TEXT_EVENT,
        { type: 'op', op: OP },
        { type: 'text', delta: '已添加。' },
        { type: 'changes', changes: CHANGES },
      ],
      error: undefined,
    });
  });

  it('yields the text before an error frame, then throws its code and source only', async () => {
    const failure = frame('error', { code: 'refused', source: 'user', message: SENTINEL });
    const { events, error } = await runChat(sourceOf(TEXT + failure));
    expect(events).toStrictEqual([TEXT_EVENT]);
    expect(error).toBeInstanceOf(GenerateError);
    expect(error).toMatchObject({ code: 'refused', source: 'user' });
    expect(String(error)).not.toContain(SENTINEL);
  });

  it.each([
    ['done without changes', frame('done', {})],
    ['non-chat completion', frame('done', { truncated: false })],
    ['changes missing a count', frame('done', { changes: { added: 1, updated: 0, deleted: 0 } })],
    ['a negative count', frame('done', { changes: { ...CHANGES, deleted: -1 } })],
    ['a fractional count', frame('done', { changes: { ...CHANGES, moved: 0.5 } })],
    ['an extra changes key', frame('done', { changes: { ...CHANGES, kept: 0 } })],
    ['an extra done key', frame('done', { changes: CHANGES, reply: 'x' })],
    ['text data that is not JSON', 'event: text\ndata: oops\n\n'],
    ['a delta that is not a string', frame('text', { delta: 1 })],
    ['an unknown event', frame('ping', {})],
    ['text then EOF without done', TEXT],
  ])('fails %s with provider-error', async (_case, body) => {
    const { events, error } = await runChat(sourceOf(body));
    expect(events).toStrictEqual(body === TEXT ? [TEXT_EVENT] : []);
    expect(codeOf(error)).toBe('provider-error');
  });
});

describe('HTTP chat source status', () => {
  it.each([
    [404, null, 'not-found'],
    [413, null, 'too-large'],
    [401, null, 'unauthenticated'],
    [429, null, 'provider-error'],
    [500, null, 'provider-error'],
    [503, '{"error":"ai-unavailable"}', 'ai-unavailable'],
    [503, '{"error":"provider-settings-unavailable"}', 'provider-settings-unavailable'],
  ])('maps HTTP %i with body %s to %s', async (status, body, code) => {
    const { events, error } = await runChat(sourceOf(body, status));
    expect({ events, code: codeOf(error) }).toStrictEqual({ events: [], code });
  });
});
