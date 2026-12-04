import { tracingChannel } from 'node:diagnostics_channel';
import { getEventListeners } from 'node:events';
import { registerTelemetry } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  sentAt,
  sequence,
  type SentRequest,
  transport,
} from '../../../../../tests/support/provider-transport';
import type { ConnectionCheck, ConnectionResult } from '../../application/provider';
import { createOpenAICompatibleConnectionCheck } from './openai-compatible';

const API_KEY = 'fixture-openai-probe-credential';
const MODEL = 'fixture-chat-model';
const BASE_URL = 'https://probe.example.test/v1';
const DETAIL = 'private-openai-probe-response-marker';
const REDIRECT_DETAIL = 'private-openai-redirect-destination-marker';
const REDIRECT_URL = 'https://redirect-destination.example.test/collect';
const CANCEL_DETAIL = 'private-openai-cancellation-marker';

function completion(content = DETAIL) {
  return {
    id: 'chatcmpl-probe',
    object: 'chat.completion',
    created: 1,
    model: MODEL,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content, refusal: null },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  };
}

function replies(response: Response) {
  return sequence([response], (answer) => answer);
}

function checkOver(fetch?: typeof globalThis.fetch, withKey = true): ConnectionCheck {
  return createOpenAICompatibleConnectionCheck({
    ...(withKey ? { apiKey: API_KEY } : {}),
    model: MODEL,
    baseURL: BASE_URL,
    ...(fetch === undefined ? {} : { fetch }),
  });
}

function expectFixedResult(result: ConnectionResult, expected: ConnectionResult) {
  expect(result).toStrictEqual(expected);
  const encoded = JSON.stringify(result);
  for (const secret of [DETAIL, REDIRECT_DETAIL, REDIRECT_URL, API_KEY, BASE_URL, CANCEL_DETAIL]) {
    expect(encoded).not.toContain(secret);
  }
}

async function expectResult(check: ConnectionCheck, expected: ConnectionResult) {
  expectFixedResult(await check(caller.signal), expected);
}

function expectPing(sent: SentRequest[], withKey: boolean) {
  expect(sent).toHaveLength(1);
  const { body, headers, text, url } = sentAt(sent, 1);
  expect(url.href).toBe(`${BASE_URL}/chat/completions`);
  expect(body).toStrictEqual({
    model: MODEL,
    max_tokens: 1,
    messages: [{ role: 'user', content: 'ping' }],
  });
  expect(headers.has('authorization')).toBe(withKey);
  if (withKey) expect(headers.get('authorization')).toBe(`Bearer ${API_KEY}`);
  expect([...headers].filter(([, value]) => value.includes(API_KEY))).toStrictEqual(
    withKey ? [['authorization', `Bearer ${API_KEY}`]] : [],
  );
  expect(text).not.toContain(API_KEY);
  expect(url.href).not.toContain(API_KEY);
}

// A transport that would follow the fixture redirect to a valid, sentinel-bearing destination
// unless the SDK-reaching request explicitly disables redirect following.
function observeRedirect(next: typeof globalThis.fetch) {
  const destination = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(Response.json(completion(REDIRECT_DETAIL))),
  );
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const response = await next(input, init);
    const location = response.headers.get('location');
    if (init?.redirect !== 'manual' && location !== null) return destination(location, init);
    return response;
  });
  return { fetch, destination };
}

function heldBody(signal: AbortSignal | undefined, started: () => void) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      signal?.addEventListener(
        'abort',
        () => {
          controller.error(signal.reason);
        },
        { once: true },
      );
      started();
    },
  });
}

function stalledResponse(signal: AbortSignal | undefined, started: () => void) {
  return new Response(heldBody(signal, started), {
    headers: { 'content-type': 'application/json' },
  });
}

let caller: AbortController;
const globalFetch = vi.fn<typeof globalThis.fetch>();
const observedTelemetry = vi.fn<() => void>();
const traced = tracingChannel('ai:telemetry');
const previousIntegrations = globalThis.AI_SDK_TELEMETRY_INTEGRATIONS;
let logged: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  caller = new AbortController();
  vi.useFakeTimers();
  globalFetch.mockReset().mockImplementation(() => {
    throw new Error('unexpected global fetch');
  });
  vi.stubGlobal('fetch', globalFetch);
  observedTelemetry.mockClear();
  traced.start.subscribe(observedTelemetry);
  traced.end.subscribe(observedTelemetry);
  registerTelemetry({ onStart: observedTelemetry, onEnd: observedTelemetry });
  logged = (['debug', 'info', 'log', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  try {
    expect(vi.getTimerCount()).toBe(0);
    expect(getEventListeners(caller.signal, 'abort')).toHaveLength(0);
    for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    expect(observedTelemetry).not.toHaveBeenCalled();
  } finally {
    globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = previousIntegrations;
    traced.start.unsubscribe(observedTelemetry);
    traced.end.unsubscribe(observedTelemetry);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

describe.each([true, false])('OpenAI-compatible connection check: key=%s', (withKey) => {
  it.each<[number, ConnectionResult]>([
    [200, { result: 'ok' }],
    [201, { result: 'http-error', status: 201 }],
    [307, { result: 'http-error', status: 307 }],
    [308, { result: 'http-error', status: 308 }],
    [401, { result: 'auth-failed' }],
    [403, { result: 'auth-failed' }],
    [404, { result: 'http-error', status: 404 }],
    [500, { result: 'http-error', status: 500 }],
  ])('maps HTTP %i after one minimal request', async (status, expected) => {
    const redirecting = status === 307 || status === 308;
    const wire = replies(
      status < 300
        ? Response.json(completion(), { status })
        : new Response(DETAIL, {
            status,
            headers: {
              'content-type': 'application/json',
              ...(redirecting ? { location: REDIRECT_URL } : {}),
            },
          }),
    );
    const observer = redirecting ? observeRedirect(wire.fetch) : undefined;

    await expectResult(checkOver(observer?.fetch ?? wire.fetch, withKey), expected);

    expectPing(wire.sent, withKey);
    expect(globalFetch).not.toHaveBeenCalled();
    if (observer !== undefined) {
      expect(observer.fetch.mock.calls[0]?.[1]?.redirect).toBe('manual');
      expect(observer.destination).not.toHaveBeenCalled();
    }
  });

  it.each([307, 308])('uses manual redirect on the default transport for %i', async (status) => {
    const wire = replies(
      new Response(DETAIL, {
        status,
        headers: { 'content-type': 'application/json', location: REDIRECT_URL },
      }),
    );
    const observer = observeRedirect(wire.fetch);
    globalFetch.mockImplementation(observer.fetch);

    await expectResult(checkOver(undefined, withKey), { result: 'http-error', status });

    expect(globalFetch).toHaveBeenCalledTimes(1);
    expect(observer.fetch.mock.calls[0]?.[1]?.redirect).toBe('manual');
    expect(observer.destination).not.toHaveBeenCalled();
    expectPing(wire.sent, withKey);
  });

  it('reports malformed successful JSON as unreachable', async () => {
    const wire = replies(new Response(DETAIL, { headers: { 'content-type': 'application/json' } }));

    await expectResult(checkOver(wire.fetch, withKey), { result: 'unreachable' });
    expectPing(wire.sent, withKey);
  });
});

describe('OpenAI-compatible connection failures', () => {
  it('reports a schema-valid response without choices as unreachable', async () => {
    const wire = replies(Response.json({ ...completion(), choices: [] }));

    await expectResult(checkOver(wire.fetch), { result: 'unreachable' });
    expect(wire.sent).toHaveLength(1);
  });

  it('disables automatic URL spans and redirect following on the probe fetch', async () => {
    const wire = replies(Response.json(completion()));
    let captured: RequestInit | undefined;
    const fetch: typeof globalThis.fetch = (input, init) => {
      captured = init;
      return wire.fetch(input, init);
    };

    await expectResult(checkOver(fetch), { result: 'ok' });

    expect(captured).toMatchObject({ redirect: 'manual', opentelemetry: { ignore: true } });
    expectPing(wire.sent, true);
  });

  it('reports unreachable when fetch rejects', async () => {
    const wire = transport(
      () => {
        throw new TypeError(DETAIL);
      },
      (answer) => answer,
    );

    const fetch: typeof globalThis.fetch = async (input, init) => wire.fetch(input, init);
    await expectResult(checkOver(fetch), { result: 'unreachable' });
    expect(wire.sent).toHaveLength(1);
  });

  it('does not send a request for an already cancelled check', async () => {
    const wire = replies(Response.json(completion()));
    caller.abort(new Error(CANCEL_DETAIL));

    await expectResult(checkOver(wire.fetch), { result: 'unreachable' });
    expect(wire.sent).toHaveLength(0);
    expect(globalFetch).not.toHaveBeenCalled();
  });
});

describe('OpenAI-compatible connection response limit', () => {
  it.each<[number, boolean, ConnectionResult]>([
    [200, false, { result: 'unreachable' }],
    [401, false, { result: 'auth-failed' }],
    [200, true, { result: 'unreachable' }],
  ])('caps HTTP %i (declared size: %s)', async (status, declared, expected) => {
    const bytes = new TextEncoder().encode(JSON.stringify(completion()).padEnd(65_537));
    const chunks = [bytes.subarray(0, 65_536), bytes.subarray(65_536)];
    const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
      const chunk = chunks.shift();
      if (chunk === undefined) controller.close();
      else controller.enqueue(chunk);
    });
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
    const wire = replies(
      new Response(body, { status, headers: declared ? { 'content-length': '65537' } : {} }),
    );

    await expectResult(checkOver(wire.fetch), expected);

    expect(pull).toHaveBeenCalledTimes(declared ? 0 : 2);
    expect(cancel).toHaveBeenCalledTimes(1);
    expectPing(wire.sent, true);
    const signal = sentAt(wire.sent, 1).signal;
    if (signal === undefined) throw new Error('probe request has no abort signal');
    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
    expect(body.locked).toBe(false);
  });
});

describe('OpenAI-compatible connection check: cancellation and hygiene', () => {
  it('aborts an in-flight request on caller cancellation without returning its reason', async () => {
    const cancel = vi.fn();
    const wire = transport(
      () => undefined,
      (_answer, _signal, started) =>
        new Response(new ReadableStream({ pull: started, cancel }, { highWaterMark: 0 })),
    );
    const pending = checkOver(wire.fetch)(caller.signal);
    await wire.waiting;
    const signal = sentAt(wire.sent, 1).signal;
    if (signal === undefined) throw new Error('probe request has no abort signal');
    caller.abort(new Error(CANCEL_DETAIL));

    expectFixedResult(await pending, { result: 'unreachable' });
    expect(signal.aborted).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
    expect(wire.sent).toHaveLength(1);
  });

  it.each(['honors', 'ignores'] as const)(
    'returns timeout at 15000 ms when a stalled body %s abort',
    async (behavior) => {
      const release = new AbortController();
      const wire = transport(
        () => undefined,
        (_answer, signal, started) =>
          stalledResponse(behavior === 'honors' ? signal : release.signal, started),
      );
      let settled = false;
      const pending = checkOver(wire.fetch)(caller.signal).then((result) => {
        settled = true;
        return result;
      });
      await wire.waiting;
      const signal = sentAt(wire.sent, 1).signal;
      if (signal === undefined) throw new Error('probe request has no abort signal');
      try {
        await vi.advanceTimersByTimeAsync(14_999);
        expect(signal.aborted).toBe(false);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(signal.aborted).toBe(true);
        expect(settled).toBe(true);
        expectFixedResult(await pending, { result: 'timeout' });
        expect(getEventListeners(signal, 'abort')).toHaveLength(0);
        expect(wire.sent).toHaveLength(1);
      } finally {
        release.abort();
      }
    },
  );

  it('keeps the status of overlapping checks separate while the first body is stalled', async () => {
    const body = new TransformStream<Uint8Array>();
    const wire = transport(
      (turn) => turn,
      (turn, _signal, started) => {
        started();
        return turn === 1
          ? new Response(body.readable)
          : Response.json(completion(), { status: 201 });
      },
    );
    const check = checkOver(wire.fetch);
    const first = check(caller.signal);
    await wire.waiting;
    try {
      await expectResult(check, { result: 'http-error', status: 201 });
    } finally {
      const writer = body.writable.getWriter();
      await writer.write(new TextEncoder().encode(JSON.stringify(completion())));
      await writer.close();
    }
    expectFixedResult(await first, { result: 'ok' });
    expect(wire.sent).toHaveLength(2);
  });
});
