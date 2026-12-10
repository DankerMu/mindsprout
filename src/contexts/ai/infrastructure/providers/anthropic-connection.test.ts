import { getEventListeners } from 'node:events';
import type { Message } from '@anthropic-ai/sdk/resources/messages';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attempt,
  collectOps,
  counterIds,
  opsOf,
  request,
  sentAt,
  sequence,
  transport,
} from '../../../../../tests/support/provider-transport';
import { GenerationError, generate } from '../../application/generate';
import { GENERATE_TOOL_DEFINITION } from '../../application/generate-prompt';
import type { ConnectionCheck, ConnectionResult } from '../../application/provider';
import { ProviderTransportError } from '../../domain/errors';
import { createAnthropicConnectionCheck, createAnthropicProvider } from './anthropic';

const SETTINGS = {
  apiKey: 'fixture-probe-credential',
  model: 'claude-opus-5-5',
  baseURL: 'https://probe.example.test',
};
const DETAIL = 'private-probe-response-marker';
const COLLIDING_HEADERS = [
  'x-api-key: ambient-key-one',
  'X-Api-Key: ambient-key-two',
  'AnThRoPiC-VeRsIoN: 2000-01-01',
  'X-Duplicate-Alias: ambient-alias-one',
  'x-DuPlIcAtE-AlIaS: ambient-alias-two',
  'authorization: Bearer ambient-authorization',
].join('\n');
const AMBIENT_VALUES = [
  'ambient-key-one',
  'ambient-key-two',
  '2000-01-01',
  'ambient-alias-one',
  'ambient-alias-two',
  'ambient-authorization',
];
const MESSAGE: Message = {
  id: 'msg_probe',
  type: 'message',
  role: 'assistant',
  model: SETTINGS.model,
  content: [{ type: 'text', text: DETAIL, citations: null }],
  container: null,
  diagnostics: null,
  stop_details: null,
  stop_reason: 'end_turn',
  stop_sequence: null,
  usage: {
    cache_creation: null,
    cache_creation_input_tokens: null,
    cache_read_input_tokens: null,
    inference_geo: null,
    input_tokens: 1,
    output_tokens: 1,
    output_tokens_details: null,
    server_tool_use: null,
    service_tier: null,
    speed: null,
  },
};

function replies(response: Response) {
  return sequence([response], (answer) => answer);
}

function generationOver(fetch: typeof globalThis.fetch, userEndpoint = false) {
  return createAnthropicProvider({
    ...SETTINGS,
    idFactory: counterIds('srv-generation-'),
    fetch,
    ...(userEndpoint ? { userEndpoint: true } : {}),
  });
}

function expectPinnedUserHeaders(headers: Headers): void {
  expect(headers.get('x-api-key')).toBe(SETTINGS.apiKey);
  expect(headers.get('anthropic-version')).toBe('2026-10-21');
  expect(headers.has('authorization')).toBe(false);
  expect(headers.has('x-duplicate-alias')).toBe(false);
  const serialized = JSON.stringify([...headers]);
  for (const value of AMBIENT_VALUES) expect(serialized).not.toContain(value);
}

describe('Claude connection check: wire and outcomes', () => {
  let caller: AbortController;

  beforeEach(() => {
    caller = new AbortController();
    vi.useFakeTimers();
    vi.stubEnv(
      'ANTHROPIC_CUSTOM_HEADERS',
      'authorization: Bearer decoy\nx-api-key: decoy\nx-unpinned: platform-sentinel',
    );
  });

  afterEach(() => {
    try {
      expect(vi.getTimerCount()).toBe(0);
      expect(getEventListeners(caller.signal, 'abort')).toHaveLength(0);
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  });

  async function expectResult(
    fetch: typeof globalThis.fetch,
    expected: ConnectionResult,
    secrets: readonly string[] = [],
  ) {
    const check: ConnectionCheck = createAnthropicConnectionCheck({ ...SETTINGS, fetch });
    const result = await check(caller.signal);
    expect(result).toStrictEqual(expected);
    const encoded = JSON.stringify(result);
    for (const secret of [DETAIL, SETTINGS.apiKey, SETTINGS.baseURL, ...secrets]) {
      expect(encoded).not.toContain(secret);
    }
  }

  it('sends one non-beta ping with only the configured key header and returns ok', async () => {
    const wire = replies(Response.json(MESSAGE));
    let capturedRedirect: RequestInit['redirect'];
    let capturedIgnore: boolean | undefined;
    const fetch: typeof globalThis.fetch = (input, init) => {
      capturedRedirect = init?.redirect;
      capturedIgnore = init?.opentelemetry?.ignore;
      return wire.fetch(input, init);
    };
    await expectResult(fetch, { result: 'ok' });

    expect(capturedRedirect).toBe('manual');
    expect(capturedIgnore).toBe(true);
    expect(wire.sent).toHaveLength(1);
    const { body, headers, url, text } = sentAt(wire.sent, 1);
    expect(url.href).toBe(`${SETTINGS.baseURL}/v1/messages`);
    expect(body).toStrictEqual({
      model: SETTINGS.model,
      max_tokens: 1,
      messages: [{ role: 'user', content: 'ping' }],
    });
    expect(headers.has('anthropic-beta')).toBe(false);
    expect(headers.has('authorization')).toBe(false);
    expect(headers.has('x-unpinned')).toBe(false);
    expect([...headers].filter(([, value]) => value.includes(SETTINGS.apiKey))).toStrictEqual([
      ['x-api-key', SETTINGS.apiKey],
    ]);
    expect(text).not.toContain(SETTINGS.apiKey);
    expect(url.href).not.toContain(SETTINGS.apiKey);
  });

  it('keeps the configured key and normal protocol version after ambient alias collisions', async () => {
    vi.stubEnv('ANTHROPIC_CUSTOM_HEADERS', COLLIDING_HEADERS);
    const wire = replies(Response.json(MESSAGE));

    await expectResult(wire.fetch, { result: 'ok' });

    expect(wire.sent).toHaveLength(1);
    expectPinnedUserHeaders(sentAt(wire.sent, 1).headers);
    expect(process.env.ANTHROPIC_CUSTOM_HEADERS).toBe(COLLIDING_HEADERS);
  });

  it.each<[number, ConnectionResult]>([
    [201, { result: 'http-error', status: 201 }],
    [307, { result: 'http-error', status: 307 }],
    [308, { result: 'http-error', status: 308 }],
    [401, { result: 'auth-failed' }],
    [403, { result: 'auth-failed' }],
    [404, { result: 'http-error', status: 404 }],
    [500, { result: 'http-error', status: 500 }],
  ])('reports HTTP %i without a retry or provider details', async (status, expected) => {
    const redirecting = status === 307 || status === 308;
    const redirectDetail = 'private-redirect-response-marker';
    const redirectLocation = 'https://redirect-destination.example.test/collect';
    const body =
      status === 201
        ? MESSAGE
        : {
            type: 'error',
            error: {
              type: 'api_error',
              message: redirecting ? redirectDetail : DETAIL,
            },
          };
    const wire = replies(
      Response.json(body, {
        status,
        ...(redirecting ? { headers: { location: redirectLocation } } : {}),
      }),
    );

    await expectResult(wire.fetch, expected, redirecting ? [redirectDetail, redirectLocation] : []);
    expect(wire.sent).toHaveLength(1);
  });

  it('reports unreachable when fetch rejects', async () => {
    const wire = transport(
      () => {
        throw new TypeError(DETAIL);
      },
      (answer) => answer,
    );

    await expectResult(async (input, init) => wire.fetch(input, init), { result: 'unreachable' });
    expect(wire.sent).toHaveLength(1);
  });

  it('reports unreachable when the SDK cannot parse a message', async () => {
    const wire = replies(new Response(DETAIL, { headers: { 'content-type': 'application/json' } }));

    await expectResult(wire.fetch, { result: 'unreachable' });
    expect(wire.sent).toHaveLength(1);
  });

  it('does not send a request for an already cancelled check', async () => {
    const wire = replies(Response.json(MESSAGE));
    caller.abort(new Error(DETAIL));

    await expectResult(wire.fetch, { result: 'unreachable' });
    expect(wire.sent).toHaveLength(0);
  });

  describe('response limit', () => {
    it.each<[number, boolean, ConnectionResult]>([
      [200, false, { result: 'unreachable' }],
      [401, false, { result: 'auth-failed' }],
      [200, true, { result: 'unreachable' }],
    ])('caps HTTP %i (declared size: %s)', async (status, declared, expected) => {
      const bytes = new TextEncoder().encode(JSON.stringify(MESSAGE).padEnd(65_537));
      const chunks = [bytes.subarray(0, 65_536), bytes.subarray(65_536)];
      const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
        const chunk = chunks.shift();
        if (chunk === undefined) controller.close();
        else controller.enqueue(chunk);
      });
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
      const wire = replies(
        new Response(body, {
          status,
          headers: {
            'content-type': 'application/json',
            ...(declared ? { 'content-length': '65537' } : {}),
          },
        }),
      );

      await expectResult(wire.fetch, expected);

      expect(pull).toHaveBeenCalledTimes(declared ? 0 : 2);
      expect(cancel).toHaveBeenCalledOnce();
      expect(wire.sent).toHaveLength(1);
      const signal = sentAt(wire.sent, 1).signal;
      if (signal !== undefined) expect(getEventListeners(signal, 'abort')).toHaveLength(0);
      expect(body.locked).toBe(false);
    });
  });

  describe('user generation isolation', () => {
    const failure = () =>
      Response.json(
        { type: 'error', error: { type: 'api_error', message: DETAIL } },
        { status: 500 },
      );

    function observeRedirect(next: typeof globalThis.fetch) {
      const destination = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(failure()));
      const fetch: typeof globalThis.fetch = async (input, init) => {
        const response = await next(input, init);
        const location = response.headers.get('location');
        if (init?.redirect !== 'manual' && location !== null) return destination(location, init);
        return response;
      };
      return { fetch, destination };
    }

    it('suppresses ambient headers for concurrent user calls without mutating the environment', async () => {
      const customHeaders =
        ' x-UnPinned : platform-sentinel\nx-api-key: decoy\nauthorization: Bearer decoy';
      vi.stubEnv('ANTHROPIC_CUSTOM_HEADERS', customHeaders);
      const userWire = replies(failure());
      const platformWire = replies(failure());

      const [user, platform] = await Promise.all([
        attempt(collectOps(generationOver(userWire.fetch, true), request('user topic'))),
        attempt(collectOps(generationOver(platformWire.fetch), request('platform topic'))),
      ]);

      expect(user.error).toBeInstanceOf(ProviderTransportError);
      expect(platform.error).toBeInstanceOf(ProviderTransportError);
      const userHeaders = sentAt(userWire.sent, 1).headers;
      expect(userHeaders.get('x-api-key')).toBe(SETTINGS.apiKey);
      expect(userHeaders.has('authorization')).toBe(false);
      expect(userHeaders.has('x-unpinned')).toBe(false);
      expect(sentAt(platformWire.sent, 1).headers.get('x-unpinned')).toBe('platform-sentinel');
      expect(process.env.ANTHROPIC_CUSTOM_HEADERS).toBe(customHeaders);
    });

    it('keeps the configured key and normal protocol version after exact alias collisions', async () => {
      vi.stubEnv('ANTHROPIC_CUSTOM_HEADERS', COLLIDING_HEADERS);
      const wire = replies(failure());

      const result = await attempt(
        collectOps(generationOver(wire.fetch, true), request('user topic')),
      );

      expect(result.error).toBeInstanceOf(ProviderTransportError);
      expectPinnedUserHeaders(sentAt(wire.sent, 1).headers);
      expect(process.env.ANTHROPIC_CUSTOM_HEADERS).toBe(COLLIDING_HEADERS);
    });

    it('prevents a user redirect from forwarding the key or topic to another origin', async () => {
      const location = 'https://redirect-destination.example.test/collect';
      const wire = replies(new Response(DETAIL, { status: 307, headers: { location } }));
      const observer = observeRedirect(wire.fetch);
      let ignore: boolean | undefined;
      const fetch: typeof globalThis.fetch = (input, init) => {
        ignore = init?.opentelemetry?.ignore;
        return observer.fetch(input, init);
      };

      const result = await attempt(collectOps(generationOver(fetch, true), request('user topic')));

      expect(result.error).toBeInstanceOf(ProviderTransportError);
      expect((result.error as Error).message).toBe('Claude request failed');
      expect(String((result.error as Error).stack)).not.toContain(DETAIL);
      expect(observer.destination).not.toHaveBeenCalled();
      expect(wire.sent).toHaveLength(1);
      expect(ignore).toBe(true);
    });

    it('retains platform redirect and ambient-header behavior', async () => {
      const location = 'https://platform-redirect.example.test/collect';
      const wire = replies(new Response(null, { status: 307, headers: { location } }));
      const observer = observeRedirect(wire.fetch);

      const result = await attempt(
        collectOps(generationOver(observer.fetch), request('platform topic')),
      );

      expect(result.error).toBeInstanceOf(ProviderTransportError);
      expect(observer.destination).toHaveBeenCalledOnce();
      const init = observer.destination.mock.calls[0]?.[1];
      expect(init?.redirect).not.toBe('manual');
      expect(new Headers(init?.headers).get('x-unpinned')).toBe('platform-sentinel');
    });

    it.each([true, false])('caps a 500 response (declared size: %s)', async (declared) => {
      const logged = (['debug', 'info', 'log', 'warn', 'error'] as const).map((level) =>
        vi.spyOn(console, level).mockImplementation(() => undefined),
      );
      const bytes = new TextEncoder().encode(
        JSON.stringify({ type: 'error', error: { type: 'api_error', message: DETAIL } }).padEnd(
          65_537,
        ),
      );
      const chunks = [bytes.subarray(0, 65_536), bytes.subarray(65_536)];
      const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
        const chunk = chunks.shift();
        if (chunk === undefined) controller.close();
        else controller.enqueue(chunk);
      });
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
      const wire = replies(
        new Response(body, {
          status: 500,
          headers: {
            'content-type': 'application/json',
            ...(declared ? { 'content-length': '65537' } : {}),
          },
        }),
      );

      const result = await attempt(
        collectOps(generationOver(wire.fetch, true), request('user topic')),
      );

      expect(result.error).toBeInstanceOf(ProviderTransportError);
      expect((result.error as Error).message).toBe('Claude request failed');
      expect(String((result.error as Error).stack)).not.toContain(DETAIL);
      expect(pull).toHaveBeenCalledTimes(declared ? 0 : 2);
      expect(cancel).toHaveBeenCalledOnce();
      expect(body.locked).toBe(false);
      const { signal } = sentAt(wire.sent, 1);
      if (signal !== undefined) expect(getEventListeners(signal, 'abort')).toHaveLength(0);
      for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    });

    it('accepts a successful SSE body larger than 64 KiB within the generation limit', async () => {
      const input = JSON.stringify({ parentId: 'root', children: [{ id: 'a', text: 'a' }] });
      const events = [
        { type: 'message_start', message: { ...MESSAGE, content: [], stop_reason: null } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'x'.repeat(65_537) },
        },
        { type: 'content_block_stop', index: 0 },
        {
          type: 'content_block_start',
          index: 1,
          content_block: {
            type: 'tool_use',
            id: 'toolu_success',
            name: GENERATE_TOOL_DEFINITION.name,
            input: {},
          },
        },
        {
          type: 'content_block_delta',
          index: 1,
          delta: { type: 'input_json_delta', partial_json: input },
        },
        { type: 'content_block_stop', index: 1 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
        { type: 'message_stop' },
      ];
      const large = events
        .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        .join('');
      const wire = replies(
        new Response(large, {
          headers: {
            'content-type': 'text/event-stream',
            'content-length': String(new TextEncoder().encode(large).byteLength),
          },
        }),
      );

      const result = await attempt(
        collectOps(generationOver(wire.fetch, true), request('user topic')),
      );

      expect(result.error).toBeUndefined();
      expect(result.emitted).toHaveLength(1);
      expect(wire.sent).toHaveLength(1);
    });

    it('fails an unterminated successful SSE body over 8 MiB on each retry without leaking it', async () => {
      const marker = 'private-anthropic-generation-overflow';
      const topic = 'user topic';
      const prefix = new TextEncoder().encode(
        `data: ${marker} ${SETTINGS.apiKey} ${SETTINGS.baseURL} ${topic} `,
      );
      const responses = Array.from({ length: 2 }, () => {
        let supplied = 0;
        const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
          const remaining = 8_388_609 - supplied;
          if (remaining === 0) {
            controller.close();
            return;
          }
          const chunk = new Uint8Array(Math.min(65_536, remaining));
          chunk.fill(120);
          if (supplied === 0) chunk.set(prefix);
          supplied += chunk.byteLength;
          controller.enqueue(chunk);
        });
        const cancel = vi.fn();
        const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
        return {
          response: new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
          body,
          pull,
          cancel,
        };
      });
      const wire = sequence(
        responses.map(({ response }) => response),
        (answer) => answer,
      );
      const log = { info: vi.fn() };
      const logged = (['debug', 'info', 'log', 'warn', 'error'] as const).map((level) =>
        vi.spyOn(console, level).mockImplementation(() => undefined),
      );
      const platform = vi.fn<typeof globalThis.fetch>(() => {
        throw new Error('global fetch is not a transport');
      });
      vi.stubGlobal('fetch', platform);

      const result = await attempt(
        opsOf(
          generate(generationOver(wire.fetch, true), ...request(topic), {
            providerId: 'anthropic',
            model: SETTINGS.model,
            log,
            source: 'user',
          }),
        ),
      ).finally(() => vi.unstubAllGlobals());

      expect(result.emitted).toStrictEqual([]);
      expect(result.error).toBeInstanceOf(GenerationError);
      expect(result.error).toMatchObject({
        code: 'provider-error',
        message: 'The AI provider request failed',
      });
      expect((result.error as Error).cause).toBeUndefined();
      expect(wire.sent).toHaveLength(2);
      for (const { body, pull, cancel } of responses) {
        expect(pull).toHaveBeenCalledTimes(129);
        expect(cancel).toHaveBeenCalledOnce();
        expect(body.locked).toBe(false);
      }
      expect(platform).not.toHaveBeenCalled();
      expect(log.info).toHaveBeenCalledOnce();
      expect(log.info.mock.calls[0]?.[0]).toMatchObject({
        source: 'user',
        attempts: 2,
        ops: 0,
        outcome: 'provider-error',
      });
      const exposed = `${(result.error as Error).message}\n${String((result.error as Error).stack)}\n${JSON.stringify(log.info.mock.calls)}`;
      for (const secret of [marker, SETTINGS.apiKey, SETTINGS.baseURL, topic, DETAIL]) {
        expect(exposed).not.toContain(secret);
      }
      for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    });

    it('emits a valid first op while the rest of the successful stream remains open', async () => {
      const input = JSON.stringify({ parentId: 'root', children: [{ id: 'a', text: 'a' }] });
      const events = [
        { type: 'message_start', message: { ...MESSAGE, content: [], stop_reason: null } },
        {
          type: 'content_block_start',
          index: 0,
          content_block: {
            type: 'tool_use',
            id: 'toolu_streaming',
            name: GENERATE_TOOL_DEFINITION.name,
            input: {},
          },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: input },
        },
        { type: 'content_block_stop', index: 0 },
      ];
      const prefix = events
        .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        .join('');
      let source: ReadableStreamDefaultController<Uint8Array> | undefined;
      let sourceOpen = true;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          source = controller;
          controller.enqueue(new TextEncoder().encode(prefix));
        },
        cancel() {
          sourceOpen = false;
        },
      });
      const wire = replies(
        new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
      );
      const iterator = collectOps(generationOver(wire.fetch, true), request('user topic'))[
        Symbol.asyncIterator
      ]();

      try {
        const first = await iterator.next();

        expect(first).toStrictEqual({
          done: false,
          value: {
            op: 'add_children',
            parentId: 'primary-root',
            children: [{ id: 'srv-generation-1', text: 'a' }],
          },
        });
        expect(sourceOpen).toBe(true);
      } finally {
        sourceOpen = false;
        source?.close();
        await iterator.return?.();
      }
      expect(wire.sent).toHaveLength(1);
    });
  });
});
