export const MAX_JSON_BODY_BYTES = 16384;
export const MAX_MAP_BODY_BYTES = 1_048_576;

type InvalidBodyError = 'invalid-input' | 'invalid-map';

export async function readBoundedBody(
  request: Request,
  maxBytes: number,
  invalidBodyError: InvalidBodyError = 'invalid-input',
): Promise<string | Response> {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    return Response.json({ error: 'too-large' }, { status: 413 });
  }
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    let chunk = await reader.read();
    while (!chunk.done) {
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) {
        return Response.json({ error: 'too-large' }, { status: 413 });
      }
      try {
        text += decoder.decode(chunk.value, { stream: true });
      } catch {
        return Response.json({ error: invalidBodyError }, { status: 400 });
      }
      chunk = await reader.read();
    }
    try {
      return text + decoder.decode();
    } catch {
      return Response.json({ error: invalidBodyError }, { status: 400 });
    }
  } finally {
    reader.releaseLock();
  }
}
