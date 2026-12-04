// Untrusted endpoints can otherwise force unbounded SDK buffering, exhausting memory or blocking
// the event loop while a large JSON error is parsed.
const MAX_USER_RESPONSE_BYTES = 64 * 1024;

interface UserTransportOptions {
  mode: 'all' | 'errors';
  onOverflow: () => Error;
}

// User-selected endpoints must never forward credentials or topics through redirects, and the
// public Vercel fetch option keeps their URLs out of automatic span names and attributes.
export function createUserFetch(
  next: typeof globalThis.fetch,
  { mode, onOverflow }: UserTransportOptions,
): typeof globalThis.fetch {
  return async (input, init) => {
    const response = await next(input, {
      ...init,
      redirect: 'manual',
      opentelemetry: { ...init?.opentelemetry, ignore: true },
    });
    // Successful generation SSE stays on its original streaming body; every probe body is capped.
    if (mode === 'errors' && response.ok) return response;
    const { body } = response;
    if (Number(response.headers.get('content-length')) > MAX_USER_RESPONSE_BYTES) {
      // Cancellation is deliberately nonblocking, with rejection handled before reporting overflow.
      void body?.cancel().catch(() => undefined);
      throw onOverflow();
    }
    if (body === null) return response;
    let bytes = 0;
    const limit = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > MAX_USER_RESPONSE_BYTES) throw onOverflow();
        controller.enqueue(chunk);
      },
    });
    // Overflow, downstream cancellation and request abort all cancel the original response body.
    const options = init?.signal == null ? {} : { signal: init.signal };
    return new Response(body.pipeThrough(limit, options), response);
  };
}
