import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseMaterialInput, type MaterialReader } from '@/contexts/ai/application/material-input';
import { aiServiceFor } from './ai-services';
import { materialResponse } from './material-route';

const credentials = vi.hoisted(() => vi.fn<(owner: string) => Promise<unknown>>());
vi.mock('./account-services', () => ({
  providerSettingsForUser: (owner: string) => ({
    resolveProviderCredentials: () => credentials(owner),
  }),
}));
const network = vi.fn();
const log = vi.hoisted(() => vi.fn());
vi.mock('@/shared/logger', () => ({ logger: { info: log, warn: log, error: log } }));
const selection = {
  protocol: 'openai-compatible',
  baseUrl: 'https://example.invalid:8443/private-path',
  model: 'chosen',
  apiKey: 'private-fixture',
  contextTokens: 3000,
};
const session = { user: { id: 'private-owner' }, token: 'private-session' };
const control = {
  phase: 'plan',
  scope: 'map',
  targetId: 'r',
  title: 'private-title',
  roots: [{ id: 'r', text: 'private-root', children: [] }],
} as const;
const text = 'private-文';
const endpoint = 'http://localhost/api/ai/material';

beforeEach(() => {
  vi.stubGlobal('fetch', network);
  vi.stubEnv('AI_PROVIDER', '');
  vi.stubEnv('NODE_ENV', 'test');
  credentials.mockReset().mockResolvedValue(selection);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  expect(network).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});

function request(value: unknown = control, source: string | File = text, signal?: AbortSignal) {
  const body = new FormData();
  body.set('control', JSON.stringify(value));
  if (typeof source === 'string') body.set('text', source);
  else body.set('file', source);
  return new Request(endpoint, { method: 'POST', body, signal: signal ?? null });
}

async function response(result: Promise<Response>, status: number) {
  const reply = await result;
  expect(reply.headers.get('cache-control')).toBe('no-store');
  expect(reply.status).toBe(status);
  const json = await reply.text();
  expect(json).not.toMatch(/private|diagnostic/);
  return JSON.parse(json) as unknown;
}

const whole = {
  scope: 'map',
  targetId: 'r',
  source: { format: 'paste', bytes: 11, textBytes: 11, pages: 0, visuals: 0 },
  destination: { kind: 'user', origin: 'https://example.invalid:8443', model: 'chosen' },
  strategy: 'whole',
  segments: 1,
  maxCalls: 16,
  contextTokens: 3000,
  binding: expect.stringMatching(/^[A-Za-z0-9+/]{54}==$/u) as unknown,
};

it('discloses only the selected destination, scope, totals and call ceiling without inference', async () => {
  expect(await response(materialResponse(request(), session), 200)).toStrictEqual(whole);
  expect(credentials).toHaveBeenCalledExactlyOnceWith(session.user.id);
});

const pdf = new File(['private-binary'], 'private-name.PDF');
function scanReader(pages: number): MaterialReader {
  return (source, signal) => {
    expect(signal.aborted).toBe(false);
    expect(source).toStrictEqual({
      kind: 'file',
      filename: pdf.name,
      bytes: Buffer.from('private-binary'),
    });
    const parts = Array.from({ length: pages }, (_, i) => ({
      kind: 'image',
      page: i + 1,
      id: i + 1,
      width: 512,
      height: 512,
      mediaType: 'image/png',
      bytes: Buffer.from('private-image'),
    }));
    const input = parseMaterialInput({ kind: 'whole', pages, parts });
    if (input?.kind !== 'whole') throw Error('bad fixture');
    return Promise.resolve({
      input,
      original: Buffer.from('private-binary'),
      source: { format: 'pdf', bytes: pdf.size, textBytes: 0, pages, visuals: pages },
    } as const);
  };
}

it.each([
  [3000, 1, 'whole', 16],
  [1650, 1, 'segmented', 18],
  [2000, 3, 'segmented', 22],
] as const)(
  'counts extraction, synthesis and retries for %i tokens and %i scans',
  async (contextTokens, pages, strategy, maxCalls) => {
    credentials.mockResolvedValue({ ...selection, contextTokens });
    const result = materialResponse(request(control, pdf), session, scanReader(pages));
    expect(await response(result, 200)).toStrictEqual({
      ...whole,
      source: { format: 'pdf', bytes: 14, pages, visuals: pages, textBytes: 0 },
      strategy,
      segments: pages,
      maxCalls,
      contextTokens,
    });
  },
);

it('binds the selected node without disclosing its title, outline, settings or original filename', async () => {
  const node = {
    ...control,
    scope: 'node',
    targetId: 'child',
    roots: [
      { ...control.roots[0], children: [{ id: 'child', text: 'private-child', children: [] }] },
    ],
  };
  const body = request(node, new File(['\uFEFF' + text], 'private.md'));
  expect(await response(materialResponse(body, session), 200)).toStrictEqual({
    ...whole,
    scope: 'node',
    targetId: 'child',
    source: { ...whole.source, format: 'md', bytes: 14 },
  });
});

it('does not probe even the mock provider', async () => {
  vi.stubEnv('AI_PROVIDER', 'mock');
  vi.stubEnv('AI_CONTEXT_TOKENS', '3000');
  const selected = await aiServiceFor(session.user.id);
  if (selected.kind !== 'service') throw Error('expected mock');
  const send = vi.spyOn(selected.service.provider, 'streamEvents');
  expect(await response(materialResponse(request(), session), 200)).toStrictEqual({
    ...whole,
    destination: { kind: 'mock', origin: null, model: 'mock' },
  });
  expect(send).not.toHaveBeenCalled();
  send.mockRestore();
  expect(credentials).not.toHaveBeenCalled();
});

it.each([
  ['none', 'ai-unavailable'],
  ['unavailable', 'provider-settings-unavailable'],
])('does not convert or fall back when credentials resolve to %s', async (value, error) => {
  credentials.mockResolvedValue(value);
  const read = vi.fn(scanReader(1));
  const result = materialResponse(request(control, pdf), session, read);
  expect(await response(result, 503)).toStrictEqual({ error });
  expect(read).not.toHaveBeenCalled();
});

it('refuses invalid control and non-multipart input before resolving a service', async () => {
  for (const [body, status, error] of [
    [request({ ...control, extra: 'private-field' }), 400, 'invalid-material'],
    [new Request(endpoint), 415, 'unsupported-media-type'],
  ] as const) {
    expect(await response(materialResponse(body, session), status)).toStrictEqual({ error });
  }
  expect(credentials).not.toHaveBeenCalled();
});

it('never discloses a plan for invalid text bytes or an unsupported file', async () => {
  for (const file of [
    new File([Uint8Array.of(255)], 'private.md'),
    new File([text], 'private.bin'),
  ]) {
    expect(await response(materialResponse(request(control, file), session), 422)).toStrictEqual({
      error: 'unsupported-material',
    });
  }
});

it.each([
  [422, 'conversion-failed'],
  [503, 'conversion-busy'],
  [413, 'material-too-large'],
  [400, 'invalid-material'],
] as const)('exposes only a fixed %i intake failure for %s', async (status, code) => {
  const read: MaterialReader = () =>
    Promise.reject(
      Object.assign(Error('private diagnostic'), { status, code, filename: pdf.name }),
    );
  const result = materialResponse(request(control, pdf), session, read);
  expect(await response(result, status)).toStrictEqual({ error: code });
});

it('refuses a scan that cannot fit even alone without a call or a partial plan', async () => {
  credentials.mockResolvedValue({ ...selection, contextTokens: 1000 });
  const result = materialResponse(request(control, pdf), session, scanReader(2));
  expect(await response(result, 413)).toStrictEqual({ error: 'material-too-large' });
});

it('never reveals configuration or diagnostics on an unexpected service failure', async () => {
  credentials.mockRejectedValue(
    Object.assign(Error('private diagnostic'), {
      name: 'private credentials',
      code: 'private-field',
      status: 200,
    }),
  );
  expect(await response(materialResponse(request(), session), 500)).toStrictEqual({
    error: 'internal',
  });
});

it('stops before extracting after the session is cancelled during resolution', async () => {
  const stop = new AbortController();
  credentials.mockImplementationOnce(() => {
    stop.abort('private-cancel');
    return Promise.resolve(selection);
  });
  const read = vi.fn(scanReader(1));
  const result = materialResponse(request(control, pdf, stop.signal), session, read);
  expect(await response(result, 400)).toStrictEqual({ error: 'invalid-material' });
  expect(read).not.toHaveBeenCalled();
});

it('propagates cancellation and drops a conversion that completes after disconnect', async () => {
  const stop = new AbortController();
  const body = request(control, pdf, stop.signal);
  const result = materialResponse(body, session, async (source, signal) => {
    expect(signal).toBe(body.signal);
    const extracted = await scanReader(1)(source, signal);
    stop.abort('private-cancel');
    return extracted;
  });
  expect(await response(result, 400)).toStrictEqual({ error: 'invalid-material' });
});

it('does not issue a new plan in response to a run echo', async () => {
  const plan = await response(materialResponse(request(), session), 200);
  const echo = request({ ...control, phase: 'run', plan });
  expect(await response(materialResponse(echo, session), 400)).toStrictEqual({
    error: 'invalid-material',
  });
});

// UTF-8 length is independent of key order. The opaque 40-byte binding is 56
// ASCII characters including padding. Keep incoming control pretty-printed.
const runBytes = Buffer.byteLength(
  JSON.stringify({
    ...control,
    phase: 'run',
    plan: { ...whole, binding: 'x'.repeat(56) },
  }),
);
const mebibyte = 1_048_576;

it.each([0, 1])('checks projected control at one MiB plus %i byte', async (extra) => {
  const title = control.title + 'x'.repeat(mebibyte + extra - runBytes);
  const submitted = materialResponse(request({ ...control, title }), session);
  if (extra)
    expect(await response(submitted, 413)).toStrictEqual({
      error: 'material-too-large',
      limit: 'control',
    });
  else expect(await response(submitted, 200)).toStrictEqual(whole);
});

it.each([0, 1])('checks the full projected body at 22 MiB plus %i byte', async (extra) => {
  const start = '--x\r\nContent-Disposition: form-data; name="control"\r\nX-Pad: ';
  const end =
    '\r\n--x\r\nContent-Disposition: form-data; name="text"\r\n\r\n' + text + '\r\n--x--\r\n';
  const padding = 22 * mebibyte + extra - runBytes - Buffer.byteLength(start + '\r\n\r\n' + end);
  const header = start + 'x'.repeat(padding) + '\r\n\r\n';
  const body = new Request(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'multipart/form-data; boundary=x' },
    body: header + JSON.stringify(control, null, 1) + end,
  });
  const submitted = materialResponse(body, session);
  if (extra) expect(await response(submitted, 413)).toStrictEqual({ error: 'material-too-large' });
  else expect(await response(submitted, 200)).toStrictEqual(whole);
});
