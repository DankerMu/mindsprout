import type { Page } from '@playwright/test';

// Browser init script for Stop and leaving: wraps fetch so the chosen stream passes through every
// SSE frame up to and including the first `op`, then holds the rest. It records 'done' when
// the server's `done` reaches the relay, 'abort' when the request aborts and 'put' for each
// map write, so leaving can neither race the turn's end nor save edits after the first.
export function relayChat(endpoint = '/api/ai/chat') {
  const nativeFetch = window.fetch.bind(window);
  const events: string[] = [];
  Object.assign(window, { chatRelay: events });
  const relay = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    let output: ReadableStreamDefaultController<Uint8Array> | undefined;
    let open = true;
    init.signal?.addEventListener(
      'abort',
      () => {
        events.push('abort');
        if (open) output?.error(new DOMException('relayed request aborted', 'AbortError'));
        open = false;
      },
      { once: true },
    );
    const response = await nativeFetch(input, init);
    if (response.body === null) return response;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let text = '';
    let holding = false;
    const pump = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        for (let end = text.indexOf('\n\n'); end >= 0; end = text.indexOf('\n\n')) {
          const frame = text.slice(0, end + 2);
          text = text.slice(end + 2);
          if (frame.startsWith('event: done\n')) events.push('done');
          if (holding) continue;
          if (open) controller.enqueue(encoder.encode(frame));
          holding = frame.startsWith('event: op\n');
        }
      }
      // A held stream stays open, so leaving still has a running request to abort.
      if (!holding && open) controller.close();
      if (!holding) open = false;
    };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        output = controller;
        // The native read rejects once the request aborts; the relayed stream is already errored.
        pump(controller).catch(() => undefined);
      },
    });
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, window.location.href).pathname;
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (/^\/api\/maps\/[^/]+$/.test(path) && method === 'PUT') events.push('put');
    return path === endpoint && method === 'POST' ? relay(input, init) : nativeFetch(input, init);
  };
}

export async function readRelay(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { chatRelay: string[] }).chatRelay);
}
