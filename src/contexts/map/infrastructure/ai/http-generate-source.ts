import { z } from 'zod';
import { SESSION_BINDING_HEADER } from '@/shared/session-binding';
import { outlineOf, prepareMaterial } from '../../acl/material';
import { GenerateError, MaterialRequestError } from '../../domain/errors';
import type {
  MaterialInput,
  MaterialPlan,
  AiSourceEvent,
  ChatInput,
  GenerateInput,
  GrowInput,
  ImportInput,
  AiSource,
} from '../../domain/generate-source';
import { chatChangesSchema } from '../../domain/parse-chat-entry';
import { parseTreeOp, type TreeOp } from '../../domain/tree-op';
import type { MindNode } from '../../domain/types';

type BodyReader = ReadableStreamDefaultReader<Uint8Array>;
type SourceMethod = 'generate' | 'grow' | 'import' | 'chat';
// One parsed frame: the event to yield, if any, and whether it ends the stream.
interface FrameResult {
  event?: AiSourceEvent;
  end: boolean;
}
// Reads a frame that is neither `op` nor `error`, by the request's mode.
type ModeFrame = (event: string | undefined, data: string) => FrameResult;

interface ChatOutline extends Pick<MindNode, 'id' | 'text' | 'note' | 'color'> {
  children: ChatOutline[];
}

const GENERATE_PATH = '/api/ai/generate';
const GROW_PATH = '/api/ai/grow';
const IMPORT_PATH = '/api/ai/import';
const CHAT_PATH = '/api/ai/chat';
const FRAME_END = '\n\n';
// Exactly the two lines `frame()` in the route writes. `[^\n]`, not `.`: JSON.stringify leaves
// U+2028 and U+2029 raw, and `.` stops at them.
const FRAME = /^event: ([^\n]*)\ndata: ([^\n]*)$/;
// `z.object` drops every other key, so the server's diagnostic `message` is never read.
const errorFrameSchema = z.object({
  code: z.enum([
    'timeout',
    'provider-error',
    'invalid-output',
    'refused',
    'context-too-large',
    'summary-failed',
  ]),
  // An invalid optional source must not discard an otherwise valid code.
  source: z.enum(['platform', 'user']).optional().catch(undefined),
});
const textFrameSchema = z.strictObject({ delta: z.string() });
const doneSchema = z.strictObject({ truncated: z.boolean() });
const chatDoneSchema = z.strictObject({ changes: chatChangesSchema });
const providerSettingsUnavailableSchema = z.object({
  error: z.literal('provider-settings-unavailable'),
});

async function readAiJson(
  response: Response,
  signal: AbortSignal,
  remaining = Infinity,
): Promise<unknown> {
  if (signal.aborted || response.body === null) return;
  const reader = response.body.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '';
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      remaining -= next.value.length;
      if (remaining < 0) throw new MaterialRequestError('material-too-large', 'control');
      text += decoder.decode(next.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

async function unavailableErrorCode(response: Response, signal: AbortSignal) {
  const body = await readAiJson(response, signal).catch(() => undefined);
  return providerSettingsUnavailableSchema.safeParse(body).success
    ? ('provider-settings-unavailable' as const)
    : ('ai-unavailable' as const);
}

function materialFailure(status: number, value: unknown) {
  const details = z
    .object({ error: z.string(), limit: z.literal('control').optional().catch(undefined) })
    .safeParse(value).data;
  const code = details?.error;
  if (status === 401) return new GenerateError('unauthenticated');
  if (status === 403) return new MaterialRequestError('forbidden');
  if (status === 413) return new MaterialRequestError('material-too-large', details?.limit);
  if (status === 503) {
    if (code === 'conversion-busy') return new MaterialRequestError(code);
    if (code === 'ai-unavailable' || code === 'provider-settings-unavailable')
      return new GenerateError(code);
  }
  return otherMaterialFailure(status, code);
}

function otherMaterialFailure(status: number, code: string | undefined) {
  if (status === 415) return new MaterialRequestError('unsupported-media-type');
  if (
    (status === 400 && code === 'invalid-material') ||
    (status === 422 && (code === 'conversion-failed' || code === 'unsupported-material')) ||
    (status === 409 && code === 'material-plan-stale')
  )
    return new MaterialRequestError(code);
  return new GenerateError('provider-error');
}

function checkPlanHeaders(response: Response) {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  const directives = response.headers.get('cache-control')?.toLowerCase().split(',');
  if (
    response.redirected ||
    type !== 'application/json' ||
    !directives?.some((d) => d.trim() === 'no-store')
  )
    throw new GenerateError('provider-error');
}

// Notes and colours as stored, an empty note included; never collapse state or a position.
function chatOutlineOf(node: MindNode): ChatOutline {
  return {
    id: node.id,
    text: node.text,
    ...(node.note === undefined ? {} : { note: node.note }),
    ...(node.color === undefined ? {} : { color: node.color }),
    children: node.children.map(chatOutlineOf),
  };
}

function responseReader(response: Response, method: SourceMethod): BodyReader {
  if (response.status === 401) throw new GenerateError('unauthenticated');
  if (response.status === 404 && method === 'chat') throw new GenerateError('not-found');
  if (response.status === 413 && method !== 'generate') throw new GenerateError('too-large');
  if (response.status !== 200 || response.body === null) throw new GenerateError('provider-error');
  return response.body.getReader();
}

// Returns undefined when the read ended because `signal` aborted.
async function readChunk(reader: BodyReader, signal: AbortSignal): Promise<Uint8Array | undefined> {
  let result: ReadableStreamReadResult<Uint8Array>;
  try {
    result = await reader.read();
  } catch {
    if (signal.aborted) return undefined;
    throw new GenerateError('network');
  }
  if (!result.done || signal.aborted) return result.value;
  throw new GenerateError('provider-error');
}

function opOf(data: string): TreeOp {
  try {
    return parseTreeOp(JSON.parse(data));
  } catch {
    // JSON.parse throws SyntaxError and parseTreeOp throws TreeOpError: unusable content.
    throw new GenerateError('invalid-output');
  }
}

function errorFrame(data: string): GenerateError {
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return new GenerateError('provider-error');
  }
  const frame = errorFrameSchema.safeParse(payload);
  return frame.success
    ? new GenerateError(frame.data.code, frame.data.source)
    : new GenerateError('provider-error');
}

// The server builds every frame, so a malformed one is a provider error, not invalid output.
function payloadOf<T>(schema: z.ZodType<T>, data: string): T {
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    throw new GenerateError('provider-error');
  }
  const result = schema.safeParse(payload);
  if (result.success) return result.data;
  throw new GenerateError('provider-error');
}

// Generate, Grow and Import finish with the completing attempt's truncation flag.
function plainFrame(event: string | undefined, data: string): FrameResult {
  if (event !== 'done') throw new GenerateError('provider-error');
  return { event: { type: 'done', truncated: payloadOf(doneSchema, data).truncated }, end: true };
}

// Chat: `text` carries a reply delta; `done` carries the changes and ends the stream.
function chatFrame(event: string | undefined, data: string): FrameResult {
  if (event === 'text') {
    return { event: { type: 'text', delta: payloadOf(textFrameSchema, data).delta }, end: false };
  }
  if (event === 'done') {
    return {
      event: { type: 'changes', changes: payloadOf(chatDoneSchema, data).changes },
      end: true,
    };
  }
  throw new GenerateError('provider-error');
}

// Throws for `error` and any malformed frame.
function frameOf(frame: string, modeFrame: ModeFrame): FrameResult {
  const [, event, data = ''] = FRAME.exec(frame) ?? [];
  if (event === 'op') return { event: { type: 'op', op: opOf(data) }, end: false };
  if (event === 'error') throw errorFrame(data);
  return modeFrame(event, data);
}

// Each op or text frame becomes exactly one event; Chat's `done` becomes the changes event.
async function* readEvents(
  reader: BodyReader,
  signal: AbortSignal,
  modeFrame: ModeFrame,
): AsyncGenerator<AiSourceEvent, void> {
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  for (;;) {
    const chunk = await readChunk(reader, signal);
    if (chunk === undefined) return;
    buffer += decoder.decode(chunk, { stream: true });
    for (let end = buffer.indexOf(FRAME_END); end >= 0; end = buffer.indexOf(FRAME_END)) {
      // Checked before every frame, including on resuming from `yield`: a Stop drops the
      // frames already buffered.
      if (signal.aborted) return;
      const next = frameOf(buffer.slice(0, end), modeFrame);
      buffer = buffer.slice(end + FRAME_END.length);
      if (next.event !== undefined) yield next.event;
      if (next.end) return;
    }
  }
}

export class HttpAiSource implements AiSource {
  constructor(
    private readonly fetchSource: typeof fetch = globalThis.fetch.bind(globalThis),
    private readonly binding?: string,
  ) {}

  async planMaterial(input: MaterialInput, signal: AbortSignal): Promise<MaterialPlan> {
    signal.throwIfAborted();
    if (!this.binding?.trim()) throw new GenerateError('unauthenticated');
    const { body, contentType, disclose, maxPlanBytes } = prepareMaterial(input);
    const headers = new Headers({
      'Content-Type': contentType,
      [SESSION_BINDING_HEADER]: this.binding,
    });
    const response = await this.fetchSource('/api/ai/material', {
      method: 'POST',
      mode: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      body,
      headers,
      signal,
    }).catch(() => {
      signal.throwIfAborted();
      throw new GenerateError('network');
    });
    try {
      signal.throwIfAborted();
      if (response.status === 200) checkPlanHeaders(response);
    } catch (error) {
      void response.body?.cancel().catch(() => undefined);
      throw error;
    }
    const value = await readAiJson(response, signal, maxPlanBytes).catch((error: unknown) => {
      signal.throwIfAborted();
      if (error instanceof MaterialRequestError) throw error;
      return undefined;
    });
    signal.throwIfAborted();
    if (response.status !== 200) throw materialFailure(response.status, value);
    return disclose(value);
  }

  async *generate(input: GenerateInput, signal: AbortSignal): AsyncGenerator<AiSourceEvent, void> {
    const body = JSON.stringify({ topic: input.topic, rootId: input.rootId });
    yield* this.stream(GENERATE_PATH, 'generate', body, signal);
  }

  async *grow(input: GrowInput, signal: AbortSignal): AsyncGenerator<AiSourceEvent, void> {
    const body = JSON.stringify({
      action: input.action,
      targetId: input.targetId,
      title: input.title,
      roots: outlineOf(input.roots),
    });
    yield* this.stream(GROW_PATH, 'grow', body, signal);
  }

  // Text and title go as typed; nodes as id/text/children only (spec ai-import-api).
  async *importText(input: ImportInput, signal: AbortSignal): AsyncGenerator<AiSourceEvent, void> {
    const body = JSON.stringify({
      text: input.text,
      scope: input.scope,
      targetId: input.targetId,
      title: input.title,
      roots: outlineOf(input.roots),
    });
    yield* this.stream(IMPORT_PATH, 'import', body, signal);
  }

  // Message and title go as typed, with the selection taken at send time (spec ai-chat-api).
  async *chat(input: ChatInput, signal: AbortSignal): AsyncGenerator<AiSourceEvent, void> {
    const body = JSON.stringify({
      mapId: input.mapId,
      message: input.message,
      title: input.title,
      roots: input.roots.map(chatOutlineOf),
      selectedIds: input.selectedIds,
    });
    yield* this.stream(CHAT_PATH, 'chat', body, signal);
  }

  private async *stream(
    path: string,
    method: SourceMethod,
    body: string,
    signal: AbortSignal,
  ): AsyncGenerator<AiSourceEvent, void> {
    const response = await this.request(path, body, signal);
    if (response === undefined) return;
    if (response.status === 503) {
      const code = await unavailableErrorCode(response, signal);
      // Abort wins even if it lands after the body-read helper resolves.
      if (signal.aborted) return;
      throw new GenerateError(code);
    }
    // Abort wins over any status, even from a fetch that ignores the signal. The listener is
    // added in this same synchronous run, so no abort falls between the check and it.
    if (signal.aborted) return;
    const reader = responseReader(response, method);
    const cancel = (): void => {
      // Swallows the stored error `cancel()` rejects with on an already-errored stream.
      reader.cancel().catch(() => undefined);
    };
    signal.addEventListener('abort', cancel);
    try {
      yield* readEvents(reader, signal, method === 'chat' ? chatFrame : plainFrame);
    } finally {
      signal.removeEventListener('abort', cancel);
      // Swallows the stored error `cancel()` rejects with on an errored stream (after a read
      // rejection), so it never replaces the generator's own outcome.
      reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }

  // Returns undefined when the fetch rejected because `signal` aborted.
  private async request(
    path: string,
    body: string,
    signal: AbortSignal,
  ): Promise<Response | undefined> {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (this.binding !== undefined) headers.set(SESSION_BINDING_HEADER, this.binding);
    try {
      // An already-aborted signal never fetches; the signal is checked again if fetch rejects.
      if (signal.aborted) return undefined;
      return await this.fetchSource(path, { method: 'POST', headers, body, signal });
    } catch {
      if (signal.aborted) return undefined;
      throw new GenerateError('network');
    }
  }
}
