import type { TreeOp } from '../../src/contexts/ai/acl/map';
import { generateTask } from '../../src/contexts/ai/application/generate-prompt';
import { growTask } from '../../src/contexts/ai/application/grow-prompt';
import type { AiEvent, AiTask, Provider } from '../../src/contexts/ai/application/provider';
import type { GrowAction } from '../../src/contexts/ai/domain/ai-mode';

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

export function growRequest(
  action: GrowAction,
  signal: AbortSignal = new AbortController().signal,
  subject = '生长目标',
  childTexts: readonly string[] = ['旧 1', '旧 2', '旧 3', '旧 4'],
): AttemptInput {
  return [
    growTask(action, {
      action,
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
    }),
    signal,
  ];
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
