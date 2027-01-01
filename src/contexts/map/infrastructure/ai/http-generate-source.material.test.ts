import { setImmediate as drain } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import type { MaterialInput, MaterialPlan } from '../../domain/generate-source';
import type { MindNode } from '../../domain/types';
import { HttpAiSource } from './http-generate-source';

const target = {
  scope: 'map',
  targetId: 'r',
  title: 'Map',
  roots: [{ id: 'r', text: 'R', note: 'private', collapsed: true, children: [] }],
} as const satisfies Omit<MaterialInput, 'text' | 'file'>;
const paste = { ...target, text: ' 文\n\rA\r\n ' };
const plan = {
  destination: { kind: 'user', origin: 'https://example.org:443', model: 'M' },
  source: { format: 'paste', bytes: 10, pages: 0, visuals: 0, textBytes: 10 },
  strategy: 'whole',
  segments: 1,
  maxCalls: 16,
  contextTokens: 4000,
  binding: 'issued',
  scope: 'map',
  targetId: 'r',
} as const satisfies MaterialPlan;
const signal = new AbortController().signal;
const headers = { 'cache-control': 'no-store', 'content-type': 'application/json' };
function json(value: unknown, status = 200) {
  return Response.json(value, { headers, status });
}

function client(response = json(plan)) {
  const send = vi.fn<typeof fetch>(() => Promise.resolve(response));
  const source = new HttpAiSource(send, 'session');
  return { source, send };
}

it('plans once with session binding, canonical control and the exact pasted bytes', async () => {
  const { source, send } = client();
  await expect(
    source.planMaterial({ ...paste, layout: 'TB' } as MaterialInput, signal),
  ).resolves.toEqual(plan);
  expect(send).toHaveBeenCalledTimes(1);
  const [url, init] = send.mock.calls[0] ?? [];
  expect(url).toBe('/api/ai/material');
  expect(init).toMatchObject({
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    mode: 'same-origin',
    signal,
  });
  expect(new Headers(init?.headers).get('x-mindsprout-session-binding')).toBe('session');
  const form = await new Request('http://localhost/', init).formData();
  expect(Array.from(form.keys())).toEqual(['control', 'text']);
  expect(form.get('control')).toBe(
    '{"phase":"plan","roots":[{"children":[],"id":"r","text":"R"}],"scope":"map","targetId":"r","title":"Map"}',
  );
  expect(form.get('text')).toBe(paste.text);
});

const node = {
  scope: 'node',
  targetId: 'b',
  title: 'Map',
  roots: [
    ...target.roots,
    {
      id: 'f',
      text: 'F',
      position: { x: 42, y: 1 },
      children: [{ id: 'b', text: 'B', color: 'red', children: [] }],
    },
  ],
  file: new File([Uint8Array.of(0, 255, 42)], 'private.PDF'),
} as const satisfies MaterialInput;
const scan = {
  ...plan,
  destination: { kind: 'mock', origin: null, model: 'mock' },
  scope: 'node',
  targetId: 'b',
  source: { format: 'pdf', bytes: 3, pages: 5, visuals: 2, textBytes: 0 },
  strategy: 'segmented',
  segments: 1,
  maxCalls: 18,
} as const satisfies MaterialPlan;

it('preserves opaque file bytes and the entire forest, including a nested floating target', async () => {
  const { source, send } = client(json(scan));
  await expect(source.planMaterial(node, signal)).resolves.toEqual(scan);
  expect(send).toHaveBeenCalledTimes(1);
  const form = await new Request('http://localhost/', send.mock.calls[0]?.[1]).formData();
  expect(Array.from(form.keys())).toEqual(['control', 'file']);
  expect(form.get('control')).toBe(
    '{"phase":"plan","roots":[{"children":[],"id":"r","text":"R"},{"children":[{"children":[],"id":"b","text":"B"}],"id":"f","text":"F"}],"scope":"node","targetId":"b","title":"Map"}',
  );
  const file = form.get('file') as File;
  expect(file.name).toBe('source.pdf');
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(Uint8Array.of(0, 255, 42));
});

it('keeps the deepest target without recursion and rejects duplicate IDs', async () => {
  let root: MindNode = { id: 'r', text: '', children: [] };
  for (let i = 0; i < 12000; i++) root = { id: String(i), text: '', children: [root] };
  const input = { ...paste, scope: 'node' as const, roots: [root] };
  const { source, send } = client(json({ ...plan, scope: 'node' }));
  await expect(source.planMaterial(input, signal)).resolves.toMatchObject({ targetId: 'r' });
  await expect(
    source.planMaterial({ ...input, roots: [root, ...target.roots] }, signal),
  ).rejects.toMatchObject({ code: 'invalid-material' });
  expect(send).toHaveBeenCalledTimes(1);
});

const mib = 1048576;
it('accepts one MiB of UTF-8 paste, a 20 MiB file and the largest possible echo', async () => {
  const { source } = client(
    json({ ...plan, source: { ...plan.source, bytes: mib, textBytes: mib } }),
  );
  await expect(
    source.planMaterial({ ...paste, text: '文'.repeat(349525) + 'a' }, signal),
  ).resolves.toMatchObject({ source: { bytes: mib } });
  const file = new File([new Uint8Array(20 * mib)], 'large.docx');
  await expect(
    client(
      json({ ...scan, source: { ...scan.source, bytes: 20 * mib, format: 'docx' } }),
    ).source.planMaterial({ ...node, file }, signal),
  ).resolves.toMatchObject({ source: { bytes: 20 * mib } });
  const run = {
    phase: 'run',
    scope: 'map',
    targetId: 'r',
    title: '',
    roots: [{ id: 'r', text: 'R', children: [] }],
    plan,
  };
  const title = 'x'.repeat(mib - Buffer.byteLength(JSON.stringify(run)));
  await expect(client().source.planMaterial({ ...paste, title }, signal)).resolves.toEqual(plan);
  const limit = { code: 'material-too-large', limit: 'control' };
  await expect(
    client().source.planMaterial({ ...paste, title: title + 'x' }, signal),
  ).rejects.toMatchObject(limit);
  const oversized = client();
  await expect(
    oversized.source.planMaterial({ ...paste, title: 'x'.repeat(mib) }, signal),
  ).rejects.toMatchObject(limit);
  expect(oversized.send).not.toHaveBeenCalled();
});

it.each([
  [target, 'invalid-material'],
  [{ ...node, text: 'paste' }, 'invalid-material'],
  [{ ...paste, targetId: 'absent' }, 'invalid-material'],
  [{ ...paste, roots: node.roots }, 'invalid-material'],
  [{ ...paste, text: ' \t\n ' }, 'invalid-material'],
  [{ ...paste, text: 'x\0y' }, 'invalid-material'],
  [{ ...paste, text: 'x\ud800' }, 'invalid-material'],
  [{ ...node, file: new File([], 'a.pdf') }, 'invalid-material'],
  [{ ...node, file: new File(['a'], 'a.zip') }, 'unsupported-material'],
  [{ ...node, file: new File([new Uint8Array(20 * mib + 1)], 'a.doc') }, 'material-too-large'],
  [{ ...paste, text: '文'.repeat(349525) + 'aa' }, 'material-too-large'],
] as const)('refuses invalid material before upload %#', async (input, code) => {
  const { source, send } = client();
  await expect(source.planMaterial(input as MaterialInput, signal)).rejects.toMatchObject({ code });
  expect(send).not.toHaveBeenCalled();
});

it.each([
  { scope: 'node' },
  { targetId: 'wrong' },
  { strategy: 'other' },
  { strategy: 'segmented' },
  { segments: 2 },
  { strategy: 'segmented', segments: 17, maxCalls: 50 },
  { maxCalls: 15 },
  { binding: '  ' },
  { contextTokens: 0 },
  { extra: 'hidden' },
  ...[
    'https://host',
    'https://host:443/path',
    'https://user@host:443',
    'https://host:443?query',
  ].map((origin) => ({ destination: { ...plan.destination, origin } })),
  { destination: { ...plan.destination, model: ' ' } },
  { destination: { ...plan.destination, kind: 'mock' } },
  ...[
    { format: 'md' },
    { bytes: 1 },
    { textBytes: 8 },
    { pages: 1 },
    { visuals: 1 },
    { path: 'private' },
  ].map((p) => ({ source: { ...plan.source, ...p } })),
])('rejects malformed or inconsistent plan %#', async (change) => {
  await expect(
    client(json({ ...plan, ...change })).source.planMaterial(paste, signal),
  ).rejects.toMatchObject({ code: 'provider-error' });
});

it.each([
  { pages: 0 },
  { pages: 101 },
  { visuals: 6 },
  { visuals: 0 },
  { textBytes: 2 * mib + 1 },
  { format: 'doc' },
])('checks the returned document range %#', async (change) => {
  await expect(
    client(json({ ...scan, source: { ...scan.source, ...change } })).source.planMaterial(
      node,
      signal,
    ),
  ).rejects.toMatchObject({ code: 'provider-error' });
});

it.each([
  ['txt', 3],
  ['md', 0],
] as const)('checks extracted literal bytes with optional BOM for %s', async (format, bom) => {
  const file = new File([...(bom ? ['\uFEFF'] : []), 'x'], 'a.' + format);
  const source = { format, bytes: file.size, pages: 0, visuals: 0, textBytes: 1 };
  const input = { ...target, file };
  await expect(
    client(json({ ...plan, source })).source.planMaterial(input, signal),
  ).resolves.toMatchObject({ source });
  await expect(
    client(json({ ...plan, source: { ...source, textBytes: 2 } })).source.planMaterial(
      input,
      signal,
    ),
  ).rejects.toMatchObject({ code: 'provider-error' });
});

it.each([
  new Response('{}', { headers }),
  new Response('{', { headers }),
  new Response(null, { headers }),
  Response.json(plan),
  Response.json(plan, { headers: { 'cache-control': 'x-no-store' } }),
  new Response(JSON.stringify(plan), { headers: { 'cache-control': 'no-store' } }),
  json(plan, 201),
  new Response(null, { status: 307, headers: { location: 'https://example.org' } }),
])('never discloses an invalid plan response or retries %#', async (response) => {
  const { source, send } = client(response);
  await expect(source.planMaterial(paste, signal)).rejects.toMatchObject({
    code: 'provider-error',
  });
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [415, 'unsupported-media-type'],
  [400, 'invalid-material'],
  [422, 'conversion-failed'],
  [422, 'unsupported-material'],
  [503, 'conversion-busy'],
  [503, 'ai-unavailable'],
  [503, 'provider-settings-unavailable'],
  [409, 'material-plan-stale'],
  [413, 'material-too-large'],
] as const)('preserves safe errors for %i %s', async (status, code) => {
  const error = code === 'material-too-large' ? { code, limit: 'control' } : { code };
  const { source, send } = client(
    json({ error: code, limit: 'control', message: 'private' }, status),
  );
  await expect(source.planMaterial(paste, signal)).rejects.toMatchObject(error);
  expect(send).toHaveBeenCalledTimes(1);
});

it('fails closed without binding, on transport failure and on a mismatched error', async () => {
  const send = vi.fn<typeof fetch>().mockRejectedValue(new Error('private'));
  await expect(new HttpAiSource(send).planMaterial(paste, signal)).rejects.toMatchObject({
    code: 'unauthenticated',
  });
  expect(send).not.toHaveBeenCalled();
  await expect(new HttpAiSource(send, 'bound').planMaterial(paste, signal)).rejects.toMatchObject({
    code: 'network',
  });
  await expect(
    client(json({ error: 'private' }, 422)).source.planMaterial(paste, signal),
  ).rejects.toMatchObject({ code: 'provider-error' });
});

it('aborts before sending, ignores late results and cancels a stalled response read', async () => {
  const cancelled = vi.fn();
  const { source, send } = client(
    new Response(new ReadableStream({ cancel: cancelled }), { headers }),
  );
  await expect(source.planMaterial(paste, AbortSignal.abort())).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(send).not.toHaveBeenCalled();
  const pending = new AbortController();
  const result = source.planMaterial(paste, pending.signal);
  await drain();
  pending.abort();
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(cancelled).toHaveBeenCalledOnce();
  const late = new AbortController();
  const waiting = client().source.planMaterial(paste, late.signal);
  late.abort();
  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
});

it.each(['late', 'bad headers'] as const)('cancels an unread response on %s', async (reason) => {
  const cancel = vi.fn();
  const { source } = client(new Response(new ReadableStream({ cancel })));
  const controller = new AbortController();
  const result = source.planMaterial(paste, controller.signal);
  if (reason === 'late') controller.abort();
  await expect(result).rejects.toMatchObject(
    reason === 'late' ? { name: 'AbortError' } : { code: 'provider-error' },
  );
  expect(cancel).toHaveBeenCalledOnce();
});

it('rejects a cyclic outline before transmission', async () => {
  const root: MindNode = { id: 'r', text: '', children: [] };
  root.children.push(root);
  const { source, send } = client();
  await expect(source.planMaterial({ ...paste, roots: [root] }, signal)).rejects.toMatchObject({
    code: 'invalid-material',
  });
  expect(send).not.toHaveBeenCalled();
});

it('rejects an oversized response without reading beyond a possible confirmation', async () => {
  const cancel = vi.fn();
  const response = new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(mib + 1));
      },
      cancel,
    }),
    { headers },
  );
  const controller = new AbortController();
  const result = client(response).source.planMaterial(paste, controller.signal);
  const outcome = expect(result).rejects.toMatchObject({
    code: 'material-too-large',
    limit: 'control',
  });
  await drain();
  controller.abort();
  await outcome;
  expect(cancel).toHaveBeenCalledOnce();
});
