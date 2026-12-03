import { getEventListeners } from 'node:events';
import type { Message } from '@anthropic-ai/sdk/resources/messages';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sentAt, sequence, transport } from '../../../../../tests/support/provider-transport';
import type { ConnectionCheck, ConnectionResult } from '../../application/provider';
import { createAnthropicConnectionCheck } from './anthropic';

const SETTINGS = {
  apiKey: 'fixture-probe-credential',
  model: 'claude-opus-5-5',
  baseURL: 'https://probe.example.test',
};
const DETAIL = 'private-probe-response-marker';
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

describe('Claude connection check: wire and outcomes', () => {
  let caller: AbortController;

  beforeEach(() => {
    caller = new AbortController();
    vi.useFakeTimers();
    vi.stubEnv('ANTHROPIC_CUSTOM_HEADERS', 'authorization: Bearer decoy\nx-api-key: decoy');
  });

  afterEach(() => {
    try {
      expect(vi.getTimerCount()).toBe(0);
      expect(getEventListeners(caller.signal, 'abort')).toHaveLength(0);
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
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
    const fetch: typeof globalThis.fetch = (input, init) => {
      capturedRedirect = init?.redirect;
      return wire.fetch(input, init);
    };
    await expectResult(fetch, { result: 'ok' });

    expect(capturedRedirect).toBe('manual');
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
    expect([...headers].filter(([, value]) => value.includes(SETTINGS.apiKey))).toStrictEqual([
      ['x-api-key', SETTINGS.apiKey],
    ]);
    expect(text).not.toContain(SETTINGS.apiKey);
    expect(url.href).not.toContain(SETTINGS.apiKey);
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
});
