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
    const maxBytes = mode === 'errors' && response.ok ? 8 * 1024 * 1024 : MAX_USER_RESPONSE_BYTES;
    const { body } = response;
    if (Number(response.headers.get('content-length')) > maxBytes) {
      // Cancellation is deliberately nonblocking, with rejection handled before reporting overflow.
      void body?.cancel().catch(() => undefined);
      throw onOverflow();
    }
    if (body === null) return response;
    let bytes = 0;
    const limit = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > maxBytes) throw onOverflow();
        controller.enqueue(chunk);
      },
    });
    // Overflow, downstream cancellation and request abort all cancel the original response body.
    const options = init?.signal == null ? {} : { signal: init.signal };
    return new Response(body.pipeThrough(limit, options), response);
  };
}

export function redirect(status: unknown) {
  return typeof status === 'number' && status >= 300 && status < 400;
}

// Strip 3xx bodies before the user size guard or SDK reads them. A large or stalled
// redirect must not turn a terminal refusal into a retryable transport failure.
export function guardRedirects(next: typeof globalThis.fetch): typeof globalThis.fetch {
  return async (input, init) => {
    const response = await next(input, init);
    if (!redirect(response.status)) return response;
    void response.body?.cancel().catch(() => undefined);
    return new Response(null, { status: response.status });
  };
}

export function unsupportedImages(message: unknown) {
  const unsupported =
    /\b(?:does(?: not|n['’]t) support (?:images?|vision)|(?:images?|vision)(?: inputs?)? (?:is |are )?(?:not supported|unsupported)|unsupported (?:image|vision) inputs?)\b/iu;
  return typeof message === 'string' && unsupported.test(message);
}
