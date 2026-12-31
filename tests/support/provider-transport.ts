import { vi } from 'vitest';
import type { TreeOp } from '../../src/contexts/ai/acl/map';
import { chatTask, type ChatTaskInput } from '../../src/contexts/ai/application/chat-prompt';
import { generateTask } from '../../src/contexts/ai/application/generate-prompt';
import { growTask } from '../../src/contexts/ai/application/grow-prompt';
import { importTask, materialImportTask } from '../../src/contexts/ai/application/import-prompt';
import { parseMaterialInput } from '../../src/contexts/ai/application/material-input';
import type { AiEvent, AiTask, Provider } from '../../src/contexts/ai/application/provider';
import { summaryTask } from '../../src/contexts/ai/application/summary-prompt';
import type { TurnEnd } from '../../src/contexts/ai/application/turn-loop';
import type { GrowAction, ImportScope } from '../../src/contexts/ai/domain/ai-mode';
import type { ChatNode } from '../../src/contexts/ai/domain/chat-tool';
import type { ChatTurnText } from '../../src/contexts/ai/domain/chat-turn';

// Generic provider adapter test helpers: an id counter, a drain helper, a request
// builder, a tool-call builder and the injected per-turn fetch transport. Each adapter test keeps
// only its wire-specific parts: its `Reply` shape, its `respond` and its body and event builders.

export const ROOT_ID = 'primary-root';

export interface ToolCall {
  parentId: string;
  children: { id: string; text: string }[];
}

export interface SentRequest {
  url: URL;
  headers: Headers;
  body: Record<string, unknown>;
  text: string;
  signal: AbortSignal | undefined;
}

// One model turn: text deltas `texts`, then completed tool inputs in order, each named by `names`
// at its index (`add_children` when absent), then how the turn ended. `stall` is a turn whose
// request never answers until its own signal aborts.
export type CanonicalTurn<Input = unknown> =
  { texts?: readonly string[]; names?: readonly string[]; calls: Input[]; end: TurnEnd } | 'stall';

// What the shared contract tests drive: an adapter over canonical turns (provider-contract.ts).
export interface ProviderHarness {
  provider: Provider;
  // Turn requests the transport has received so far.
  turnsRequested(): number;
  // Resolves once a stalled turn's transport is waiting on the signal.
  waiting: Promise<void>;
  wire: 'script' | { protocol: 'claude' | 'openai'; model: string; sent: readonly SentRequest[] };
}

export function counterIds(prefix: string) {
  let issued = 0;
  return () => `${prefix}${String((issued += 1))}`;
}

export function call(parentId: string, ...ids: string[]): ToolCall {
  return { parentId, children: ids.map((id) => ({ id, text: `节点 ${id}` })) };
}

type AttemptInput = readonly [task: AiTask, signal: AbortSignal];

// The ops of an event stream, in order. usage and activity are skipped by name; any other tag,
// text included, fails the test instead of vanishing, so a `none` task proves text is discarded.
export async function* opsOf(
  events: AsyncIterable<AiEvent>,
): AsyncGenerator<TreeOp, void, undefined> {
  for await (const event of events) {
    switch (event.type) {
      case 'op':
        yield event.op;
        break;
      case 'usage':
      case 'activity':
        break;
      default:
        throw new Error(`unexpected event ${(event as { type: string }).type}`);
    }
  }
}

export function collectOps(provider: Provider, input: AttemptInput): AsyncIterable<TreeOp> {
  return opsOf(provider.streamEvents(...input));
}

export function request(
  topic: string,
  signal: AbortSignal = new AbortController().signal,
  rootId = ROOT_ID,
): AttemptInput {
  return [generateTask(topic, rootId), signal];
}

// The Grow and node-scope Import outline: one root whose child `grow-target` holds `childTexts`.
function growForest(subject: string, childTexts: readonly string[]) {
  return {
    targetId: 'grow-target',
    title: '契约导图',
    roots: [
      {
        id: 'grow-root',
        text: '根节点',
        children: [
          {
            id: 'grow-target',
            text: subject,
            children: childTexts.map((text, index) => ({
              id: `n${String(index + 1)}`,
              text,
              children: [],
            })),
          },
        ],
      },
    ],
  };
}

export function growRequest(
  action: GrowAction,
  signal: AbortSignal = new AbortController().signal,
  subject = '生长目标',
  childTexts: readonly string[] = ['旧 1', '旧 2', '旧 3', '旧 4'],
): AttemptInput {
  return [growTask(action, { action, ...growForest(subject, childTexts) }), signal];
}

// Map scope imports under a single childless primary root; node scope under Grow's target.
export function importRequest(
  scope: ImportScope,
  text: string,
  signal: AbortSignal = new AbortController().signal,
): AttemptInput {
  const target =
    scope === 'map'
      ? { targetId: ROOT_ID, title: '', roots: [{ id: ROOT_ID, text: '', children: [] }] }
      : growForest('导入目标', ['旧 1', '旧 2', '旧 3', '旧 4']);
  return [importTask({ text, scope, ...target }), signal];
}

// Same ordered scans and table for both protocols, with one note sink per attempt suite.
export function materialRequest(
  scope: ImportScope | 'segment' | 'paste' = 'map',
  onSegment = vi.fn(),
) {
  const roots = [{ id: ROOT_ID, text: 'private', children: [] }];
  const target = {
    scope: scope === 'node' ? ('node' as const) : ('map' as const),
    targetId: ROOT_ID,
    title: 'private',
    roots,
  };
  if (scope === 'paste') return materialImportTask(target, { kind: 'paste', text: 'private' });
  const scan = { kind: 'image', width: 1, height: 1 };
  const parts = [
    { ...scan, id: 1, page: 1, mediaType: 'image/png', bytes: Uint8Array.of(1, 2) },
    { kind: 'table', id: 2, page: 2, text: 'private\t2' },
    { ...scan, id: 3, page: 2, mediaType: 'image/jpeg', bytes: Uint8Array.of(3) },
  ];
  const kind = scope === 'segment' ? { kind: 'segment', segment: 1 } : { kind: 'whole' };
  const input = parseMaterialInput({ ...kind, pages: 2, parts });
  if (input?.kind === 'segment')
    return materialImportTask(target, { kind: 'segment', input, onSegment });
  if (input?.kind === 'whole') return materialImportTask(target, { kind: 'file', input });
  throw Error('invalid material fixture');
}

// The Chat forest, aliased n1..n5 in pre-order: the primary root with 节点甲 (noted), 节点乙
// (noted) and 节点丙 below it, then one floating root.
export const CHAT_ROOTS: readonly ChatNode[] = [
  {
    id: ROOT_ID,
    text: '契约根',
    children: [
      { id: 'chat-a', text: '节点甲', note: '私密备注', children: [] },
      { id: 'chat-b', text: '节点乙', note: '隐藏备注', children: [] },
      { id: 'chat-c', text: '节点丙', children: [] },
    ],
  },
  { id: 'chat-f', text: '浮动节点', children: [] },
];

// A Chat task over CHAT_ROOTS titled 私密导图, with no selection, summary or prior messages and
// every note shown, unless `input` says otherwise.
export function chatRequest(
  message: string,
  {
    signal = new AbortController().signal,
    ...input
  }: Partial<ChatTaskInput> & {
    signal?: AbortSignal;
  } = {},
): AttemptInput {
  const defaults = { title: '私密导图', roots: CHAT_ROOTS, selectedIds: [], summary: null };
  return [chatTask({ ...defaults, messages: [], hideNotes: false, ...input, message }), signal];
}

// A Summary task condensing `turns` after `previousSummary`.
export function summaryRequest(
  previousSummary: string | null,
  turns: readonly ChatTurnText[],
  signal: AbortSignal = new AbortController().signal,
): AttemptInput {
  return [summaryTask(previousSummary, turns), signal];
}

// Drains an attempt, keeping the items emitted before it settled and how it settled.
export async function attempt<Item = TreeOp>(items: AsyncIterable<Item>) {
  const emitted: Item[] = [];
  try {
    for await (const item of items) emitted.push(item);
    return { emitted, error: undefined };
  } catch (error) {
    return { emitted, error };
  }
}

// Attributes injected fetches to each public streamEvents invocation. generate() retries serially,
// so the next attempt's starting offset closes the previous attempt's request count.
export function trackAttemptRequests(provider: Provider, sent: readonly SentRequest[]) {
  const offsets: number[] = [];
  return {
    provider: {
      streamEvents(task: AiTask, signal: AbortSignal): AsyncIterable<AiEvent> {
        offsets.push(sent.length);
        return provider.streamEvents(task, signal);
      },
    } satisfies Provider,
    requests(): number[] {
      return offsets.map((offset, index) => (offsets[index + 1] ?? sent.length) - offset);
    },
  };
}

// Wraps a provider, recording the tag of every event it emits, in order.
export function tapEvents(inner: Provider) {
  const tags: string[] = [];
  const provider: Provider = {
    async *streamEvents(task, signal) {
      for await (const event of inner.streamEvents(task, signal)) {
        tags.push(event.type);
        yield event;
      }
    },
  };
  return { provider, tags };
}

// An adapter's wire answer for one turn; a stalled body calls `started` once it waits on `signal`.
export type Respond<Reply> = (
  answer: Reply,
  signal: AbortSignal | undefined,
  started: () => void,
) => Response;

function recorded(input: string | URL | Request, init?: RequestInit): SentRequest {
  const text = typeof init?.body === 'string' ? init.body : '';
  return {
    url: new URL(input instanceof Request ? input.url : input),
    headers: new Headers(init?.headers),
    body: JSON.parse(text) as Record<string, unknown>,
    text,
    signal: init?.signal ?? undefined,
  };
}

// The injected transport: records each request and answers turn n with `respond(reply(n), …)`,
// passing the request's own init.signal. `waiting` resolves once `respond` calls `started`, which
// a stalled turn's body does when it starts waiting on that signal.
export function transport<Reply>(reply: (turn: number) => Reply, respond: Respond<Reply>) {
  const sent: SentRequest[] = [];
  const box: { release?: () => void } = {};
  const waiting = new Promise<void>((resolve) => {
    box.release = resolve;
  });
  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = recorded(input, init);
    sent.push(request);
    return Promise.resolve(respond(reply(sent.length), request.signal, () => box.release?.()));
  };
  return { fetch, sent, waiting };
}

export function sequence<Reply>(turns: readonly Reply[], respond: Respond<Reply>) {
  return transport((turn) => {
    const answer = turns[turn - 1];
    if (answer === undefined) throw new Error(`turn ${String(turn)} has no fixture`);
    return answer;
  }, respond);
}

export function sentAt(sent: readonly SentRequest[], turn: number): SentRequest {
  const found = sent[turn - 1];
  if (found === undefined) throw new Error(`turn ${String(turn)} was not requested`);
  return found;
}

// One 2xx SSE response over `next`, one chunk per pull until it returns undefined, with its pull
// and cancel spies.
function spiedSse(next: () => Uint8Array | undefined) {
  const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
    const chunk = next();
    if (chunk === undefined) controller.close();
    else controller.enqueue(chunk);
  });
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
  const response = new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  return { response, body, pull, cancel };
}

// A 2xx SSE response serving `sse` one frame per body chunk (each `\n\n`-terminated frame is its
// own chunk), pulled on demand, so an adapter that counts body chunks sees one per frame.
export function framedSse(sse: string): Response {
  const encoder = new TextEncoder();
  const frames = sse.split(/(?<=\n\n)/).filter((frame) => frame !== '');
  return spiedSse(() => {
    const frame = frames.shift();
    return frame === undefined ? undefined : encoder.encode(frame);
  }).response;
}

// A 2xx SSE response whose body the test drives: each `push` enqueues one body chunk per string and
// `end` closes it; until then the body stays open. `cancel` spies on the body's cancellation.
export function liveSse() {
  const encoder = new TextEncoder();
  const box: { body?: ReadableStreamDefaultController<Uint8Array> } = {};
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      box.body = controller;
    },
    cancel,
  });
  return {
    response: new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
    push(...chunks: string[]) {
      for (const chunk of chunks) box.body?.enqueue(encoder.encode(chunk));
    },
    end() {
      box.body?.close();
    },
    cancel,
  };
}

// Successful 2xx SSE bodies that each write 8 MiB + 1 byte with no newline in 64 KiB pulls,
// opening with `prefix`; each keeps its pull and cancel spies (ai-provider "User endpoint
// responses are byte-bounded").
export function oversizedSuccesses(prefix: string, count = 2) {
  const head = new TextEncoder().encode(prefix);
  return Array.from({ length: count }, () => {
    let supplied = 0;
    return spiedSse(() => {
      const remaining = 8_388_609 - supplied;
      if (remaining === 0) return undefined;
      const chunk = new Uint8Array(Math.min(65_536, remaining));
      chunk.fill(120);
      if (supplied === 0) chunk.set(head);
      supplied += chunk.byteLength;
      return chunk;
    });
  });
}

// Successful 2xx SSE bodies of the valid frame `head`, then `frames` chunks of one frame each: an
// invalid `data:{}` frame, then `rest` (by default the invalid frame again), then the end; each
// keeps its pull and cancel spies (ai-provider "A failed stream is not read to its end").
export function invalidSuccesses(head: string, count = 2, frames = 2000, rest = 'data:{}\n\n') {
  const encoder = new TextEncoder();
  return Array.from({ length: count }, () => {
    let sent = -1;
    return spiedSse(() => {
      sent += 1;
      if (sent > frames) return undefined;
      if (sent === 0) return encoder.encode(head);
      return encoder.encode(sent === 1 ? 'data:{}\n\n' : rest);
    });
  });
}
