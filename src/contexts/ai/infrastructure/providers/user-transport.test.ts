import { FetchInstrumentation } from '@vercel/otel';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUserFetch } from './user-transport';

interface StartedSpan {
  name: string;
  attributes: Record<string, unknown>;
}

function fakeTracerProvider(spans: StartedSpan[]) {
  const provider = {
    getTracer: () => ({
      startSpan(name: string, options: { attributes?: Record<string, unknown> }) {
        spans.push({ name, attributes: options.attributes ?? {} });
        return {
          end: vi.fn(),
          isRecording: () => false,
          spanContext: () => ({ traceFlags: 0 }),
        };
      },
    }),
  };
  return provider as unknown as Parameters<FetchInstrumentation['setTracerProvider']>[0];
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('user transport isolation', () => {
  it('forces manual redirect and merges opentelemetry.ignore without dropping caller options', async () => {
    const next = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );
    const fetch = createUserFetch(next, {
      mode: 'errors',
      onOverflow: () => new Error('fixture overflow'),
    });

    await fetch('https://user-endpoint.example.test/v1', {
      opentelemetry: { spanName: 'caller-span-name' },
    });

    expect(next).toHaveBeenCalledOnce();
    expect(next.mock.calls[0]?.[1]).toMatchObject({
      redirect: 'manual',
      opentelemetry: { spanName: 'caller-span-name', ignore: true },
    });
  });

  it('suppresses actual FetchInstrumentation URL spans for wrapped calls and logs nothing', async () => {
    const spans: StartedSpan[] = [];
    const original = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );
    const logged = (['debug', 'info', 'log', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    vi.stubGlobal('fetch', original);
    vi.stubEnv('NEXT_OTEL_FETCH_DISABLED', '');
    const instrumentation = new FetchInstrumentation();
    instrumentation.setTracerProvider(fakeTracerProvider(spans));
    instrumentation.instrumentFetch();
    try {
      const platformUrl = 'https://platform.example.test/v1/chat';
      await globalThis.fetch(platformUrl);
      expect(spans).toHaveLength(1);
      expect(spans[0]?.name).toContain(platformUrl);
      expect(spans[0]?.attributes['http.url']).toBe(platformUrl);

      const generation = createUserFetch(globalThis.fetch, {
        mode: 'errors',
        onOverflow: () => new Error('generation overflow'),
      });
      const probe = createUserFetch(globalThis.fetch, {
        mode: 'all',
        onOverflow: () => new Error('probe overflow'),
      });
      await generation('https://user-generation.example.test/v1/chat');
      await probe('https://user-probe.example.test/v1/chat');

      expect(spans).toHaveLength(1);
      expect(original).toHaveBeenCalledTimes(3);
      for (const call of original.mock.calls.slice(1)) {
        expect(call[1]).toMatchObject({ redirect: 'manual', opentelemetry: { ignore: true } });
      }
      for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    } finally {
      instrumentation.disable();
    }
  });
});

describe('user transport response limit', () => {
  it('cancels a declared oversize error response before SDK consumption', async () => {
    const overflow = new Error('declared overflow');
    const pull = vi.fn();
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
    const next = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response(body, { status: 500, headers: { 'content-length': '65537' } })),
    );
    const fetch = createUserFetch(next, { mode: 'errors', onOverflow: () => overflow });

    await expect(fetch('https://user-endpoint.example.test')).rejects.toBe(overflow);

    expect(pull).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
  });

  it('handles a rejected declared-body cancellation without hiding the overflow', async () => {
    const overflow = new Error('declared overflow');
    const body = new ReadableStream<Uint8Array>({ pull: () => undefined });
    const cancel = vi.spyOn(body, 'cancel').mockRejectedValue(new Error('cancellation rejected'));
    const next = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response(body, { status: 500, headers: { 'content-length': '65537' } })),
    );
    const fetch = createUserFetch(next, { mode: 'errors', onOverflow: () => overflow });

    await expect(fetch('https://user-endpoint.example.test')).rejects.toBe(overflow);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('rejects a streamed cap+1 response before enqueueing its last chunk and cancels the source', async () => {
    const overflow = new Error('streamed overflow');
    const chunks = [new Uint8Array(65_536), new Uint8Array(1)];
    const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
      const chunk = chunks.shift();
      if (chunk === undefined) controller.close();
      else controller.enqueue(chunk);
    });
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
    const next = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response(body)));
    const fetch = createUserFetch(next, { mode: 'all', onOverflow: () => overflow });

    const response = await fetch('https://user-endpoint.example.test');
    await expect(response.text()).rejects.toBe(overflow);

    expect(pull).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
  });

  it('accepts null and exactly 64 KiB probe responses', async () => {
    const empty = new Response(null, { status: 204 });
    const exact = new Response(new Uint8Array(65_536));
    const next = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(exact);
    const onOverflow = vi.fn(() => new Error('unexpected overflow'));
    const fetch = createUserFetch(next, { mode: 'all', onOverflow });

    expect(await fetch('https://user-endpoint.example.test/empty')).toBe(empty);
    const bounded = await fetch('https://user-endpoint.example.test/exact');
    expect((await bounded.arrayBuffer()).byteLength).toBe(65_536);
    expect(onOverflow).not.toHaveBeenCalled();
  });

  it('cancels a declared oversize successful generation response before SDK consumption', async () => {
    const overflow = new Error('declared generation overflow');
    const pull = vi.fn();
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
    const next = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response(body, { headers: { 'content-length': '8388609' } })),
    );
    const fetch = createUserFetch(next, { mode: 'errors', onOverflow: () => overflow });

    await expect(fetch('https://user-endpoint.example.test')).rejects.toBe(overflow);

    expect(pull).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
  });

  it('rejects a streamed successful generation cap+1 response before its offending chunk and cancels the source', async () => {
    const overflow = new Error('streamed generation overflow');
    const chunk = new Uint8Array(65_536);
    let supplied = 0;
    const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
      const remaining = 8_388_609 - supplied;
      if (remaining === 0) {
        controller.close();
        return;
      }
      const size = Math.min(remaining, chunk.byteLength);
      supplied += size;
      controller.enqueue(chunk.subarray(0, size));
    });
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
    const next = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response(body)));
    const fetch = createUserFetch(next, { mode: 'errors', onOverflow: () => overflow });

    const response = await fetch('https://user-endpoint.example.test');
    if (response.body === null) throw new Error('expected a response body');
    const reader = response.body.getReader();
    let received = 0;
    const consuming = (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        received += value.byteLength;
      }
    })();

    await expect(consuming).rejects.toBe(overflow);

    expect(received).toBe(8_388_608);
    expect(pull).toHaveBeenCalledTimes(129);
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
  });

  it('accepts exactly 8 MiB successful generation responses', async () => {
    const response = new Response(new Uint8Array(8_388_608), {
      headers: { 'content-length': '8388608' },
    });
    const onOverflow = vi.fn(() => new Error('unexpected overflow'));
    const fetch = createUserFetch(() => Promise.resolve(response), {
      mode: 'errors',
      onOverflow,
    });

    const bounded = await fetch('https://user-endpoint.example.test');

    expect((await bounded.arrayBuffer()).byteLength).toBe(8_388_608);
    expect(onOverflow).not.toHaveBeenCalled();
  });

  it('accepts a successful generation body larger than 64 KiB', async () => {
    const response = new Response('x'.repeat(65_537), {
      headers: { 'content-length': '65537' },
    });
    const onOverflow = vi.fn(() => new Error('unexpected overflow'));
    const fetch = createUserFetch(() => Promise.resolve(response), {
      mode: 'errors',
      onOverflow,
    });

    const bounded = await fetch('https://user-endpoint.example.test');

    expect(await bounded.text()).toHaveLength(65_537);
    expect(onOverflow).not.toHaveBeenCalled();
  });

  it('delivers a successful generation chunk before the source closes', async () => {
    const first = new TextEncoder().encode('first chunk');
    let source: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        source = controller;
        controller.enqueue(first);
      },
    });
    const onOverflow = vi.fn(() => new Error('unexpected overflow'));
    const fetch = createUserFetch(() => Promise.resolve(new Response(body)), {
      mode: 'errors',
      onOverflow,
    });

    const response = await fetch('https://user-endpoint.example.test');
    if (response.body === null) throw new Error('expected a response body');
    const reader = response.body.getReader();
    const initial = await reader.read();

    expect(initial.done).toBe(false);
    expect(initial.value).toStrictEqual(first);
    expect(source).toBeDefined();
    source?.close();
    expect((await reader.read()).done).toBe(true);
    expect(onOverflow).not.toHaveBeenCalled();
  });
});
