import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMaterialInput, type MaterialReader } from '@/contexts/ai/application/material-input';
import type { MaterialPlan } from '@/contexts/ai/application/material-control';
import { parseFrames } from '../../../tests/support/chat-route';
import { call, framedSse, sequence, liveSse } from '../../../tests/support/provider-transport';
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

const node = {
  ...control,
  scope: 'node',
  targetId: 'child',
  roots: [
    { ...control.roots[0], children: [{ id: 'child', text: 'private-child', children: [] }] },
  ],
};
it('binds the selected node without disclosing its title, outline, settings or original filename', async () => {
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

async function confirmed(source: string | File = text, read?: MaterialReader) {
  const plan = await response(materialResponse(request(control, source), session, read), 200);
  return { ...control, phase: 'run', plan: plan as MaterialPlan };
}

it.each(['material', 'owner', 'session', 'path', 'cost', 'expiry', 'outline', 'model'] as const)(
  'requires fresh consent before any provider work after a change of %s',
  async (change) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const echo = await confirmed();
      if (change === 'cost') echo.plan.maxCalls++;
      if (change === 'path')
        credentials.mockResolvedValue({ ...selection, baseUrl: selection.baseUrl + '/changed' });
      if (change === 'model') credentials.mockResolvedValue({ ...selection, model: 'next' });
      if (change === 'expiry') vi.setSystemTime(Date.now() + 300_000);
      const caller =
        change === 'owner'
          ? { ...session, user: { id: 'other' } }
          : change === 'session'
            ? { ...session, token: 'other' }
            : session;
      const body = request(
        change === 'outline' ? { ...echo, title: 'other' } : echo,
        change === 'material' ? 'private-字' : text,
      );
      expect(await response(materialResponse(body, caller), 409)).toStrictEqual({
        error: 'material-plan-stale',
      });
    } finally {
      vi.useRealTimers();
    }
  },
);

function reply(name: string, args: unknown, finish = 'stop') {
  const delta = {
    tool_calls: [
      {
        index: 0,
        id: 'call',
        type: 'function',
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  };
  return framedSse(
    'data: ' +
      JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] }) +
      '\n\ndata: [DONE]\n\n',
  );
}

const add = () => reply('add_children', call('root', 'a'));

function streamBody(reply: Response) {
  if (!reply.body) throw Error('missing run stream');
  return reply.body;
}

async function run(source: string | File, turns: Response[], read?: MaterialReader) {
  const echo = await confirmed(source, read);
  const wire = sequence(turns, (r, _signal, started) => {
    if (r === turns.at(-1)) started();
    return r;
  });
  vi.stubGlobal('fetch', wire.fetch);
  const caller = new AbortController();
  const reply = await materialResponse(request(echo, source, caller.signal), session, read);
  expect(reply.status).toBe(200);
  expect(reply.headers.get('cache-control')).toBe('no-store');
  expect(reply.headers.get('content-type')).toBe('text/event-stream');
  return { ...wire, reply, caller };
}

describe('confirmed material stream', () => {
  afterEach(() => {
    vi.useRealTimers();
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|diagnostic/);
    log.mockClear();
  });

  it('uses the confirmed node and the mock override without a credential lookup', async () => {
    vi.stubEnv('AI_PROVIDER', 'mock');
    vi.stubEnv('AI_CONTEXT_TOKENS', '3000');
    const file = new File([text], 'private.md');
    const plan = await response(materialResponse(request(node, file), session), 200);
    const result = await materialResponse(request({ ...node, phase: 'run', plan }, file), session);
    expect(result.status).toBe(200);
    const frames = parseFrames(await result.text());
    expect(frames[0]?.event).toBe('op');
    expect(JSON.parse(frames[0]?.data ?? 'null')).toMatchObject({
      op: 'add_children',
      parentId: 'child',
    });
    expect(frames.slice(0, -1).every((f) => f.event === 'op')).toBe(true);
    expect(frames.at(-1)).toEqual({ event: 'done', data: '{"truncated":false}' });
    expect(credentials).not.toHaveBeenCalled();
  });

  it('does not issue a new plan on run and sends only Import frames for a whole paste', async () => {
    const { reply, sent } = await run(text, [add()]);
    const frames = parseFrames(await reply.text());
    expect(frames.map((f) => f.event)).toEqual(['op', 'done']);
    expect(JSON.parse(frames[0]?.data ?? 'null')).toMatchObject({
      op: 'add_children',
      parentId: 'r',
      children: [{ text: '节点 a' }],
    });
    expect(frames[1]?.data).toBe('{"truncated":false}');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url.href).toBe(selection.baseUrl + '/chat/completions');
    expect(log).toHaveBeenCalledOnce();
  });

  function note(segment: number, summary = 'private summary') {
    return reply('record_segment', {
      segment,
      summary,
      visuals: [{ id: segment, observation: 'private observation' }],
    });
  }
  function onlyError(code: string, message: string) {
    return [{ event: 'error', data: JSON.stringify({ code, message, source: 'user' }) }];
  }

  it.each([1, 3])('re-extracts %i scans in order then synthesises only once', async (pages) => {
    credentials.mockResolvedValue({ ...selection, contextTokens: pages === 1 ? 1650 : 2000 });
    const read = vi.fn(scanReader(pages));
    const { reply, sent } = await run(
      pdf,
      [...Array.from({ length: pages }, (_, i) => note(i + 1)), add()],
      read,
    );
    expect(read).toHaveBeenCalledTimes(2);
    const body = await reply.text();
    expect(body).not.toContain('private');
    expect(parseFrames(body).map((frame) => frame.event)).toEqual(['op', 'done']);
    expect(sent).toHaveLength(pages + 1);
    expect(sent.at(-1)?.text).toContain('private summary');
    expect(sent.at(-1)?.text).not.toContain('image_url');
    expect(sent.every((item) => item.url.href === selection.baseUrl + '/chat/completions')).toBe(
      true,
    );
  });

  it('keeps segmented paste private until the notes produce a complete tree', async () => {
    credentials.mockResolvedValue({ ...selection, contextTokens: 1000 });
    const material = 'first line\n' + 'x'.repeat(2400);
    const notes = [1, 2].map((segment) =>
      reply('record_segment', { segment, summary: 'private fact', visuals: [] }),
    );
    const job = await run(material, [...notes, add()]);
    const body = await job.reply.text();
    expect(body).not.toContain('private');
    expect(parseFrames(body).map((f) => f.event)).toEqual(['op', 'done']);
    expect(job.sent).toHaveLength(3);
    expect(job.sent.at(-1)?.text).not.toContain('first line');
  });

  it('keeps visual observations and raw files off the wire to the editor', async () => {
    const evidence = reply(
      'record_visuals',
      { visuals: [{ id: 1, observation: 'private chart' }] },
      'tool_calls',
    );
    const job = await run(pdf, [evidence, add()], scanReader(1));
    const body = await job.reply.text();
    expect(body).not.toContain('private');
    expect(parseFrames(body).map((f) => f.event)).toEqual(['op', 'done']);
    expect(job.sent).toHaveLength(2);
    expect(job.sent[0]?.text).toContain('image_url');
    expect(job.sent[0]?.text).not.toMatch(/private-name|private-binary|private-title|private-root/);
  });

  it('never synthesises oversized observations or replays their extraction', async () => {
    credentials.mockResolvedValue({ ...selection, contextTokens: 2000 });
    const job = await run(pdf, [note(1, '稿'.repeat(1500)), note(2)], scanReader(2));
    expect(parseFrames(await job.reply.text())).toEqual(
      onlyError('material-too-large', 'The material exceeds the model context limit'),
    );
    expect(job.sent).toHaveLength(2);
  });

  it('refuses a visual task without the required evidence before publishing anything', async () => {
    const job = await run(pdf, [add()], scanReader(1));
    expect(parseFrames(await job.reply.text())).toEqual(
      onlyError('material-incomplete', 'The model did not cover the complete material'),
    );
    expect(job.sent).toHaveLength(1);
  });

  it('does not fall back or retry an explicit image refusal', async () => {
    const refusal = Response.json(
      { error: { code: 'unsupported_image_input', message: 'private diagnostic' } },
      { status: 400 },
    );
    const job = await run(pdf, [refusal], scanReader(1));
    expect(parseFrames(await job.reply.text())).toEqual(
      onlyError('vision-unavailable', 'The selected model cannot process images'),
    );
    expect(job.sent).toHaveLength(1);
  });

  it('terminates only once on an idle second segment, without any tree ops or remaining work', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    credentials.mockResolvedValue({ ...selection, contextTokens: 2000 });
    const stall = liveSse();
    const job = await run(pdf, [note(1), stall.response], scanReader(3));
    await job.waiting;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(parseFrames(await job.reply.text())).toEqual(
      onlyError('timeout', 'The generation exceeded its time limit'),
    );
    expect(job.sent).toHaveLength(2);
    expect(job.sent.at(-1)?.signal?.aborted).toBe(true);
  });

  it('forwards complete file truncation distinctly from a missing part', async () => {
    const root = call('root', ...Array.from({ length: 11 }, (_, i) => 'c' + String(i)));
    const job = await run(new File([text], 'private.md'), [reply('add_children', root)]);
    const frames = parseFrames(await job.reply.text());
    expect(frames.map((f) => f.event)).toEqual(['op', 'done']);
    expect(frames.at(-1)?.data).toBe('{"truncated":true}');
    expect(job.sent).toHaveLength(1);
  });

  it.each(['paste', 'file'] as const)(
    'keeps the %s delivery rule on failure after an op',
    async (mode) => {
      const stall = liveSse();
      const source = mode === 'paste' ? text : new File([text], 'private.txt');
      const job = await run(source, [
        reply('add_children', call('root', 'a'), 'tool_calls'),
        stall.response,
      ]);
      await job.waiting;
      const reader = streamBody(job.reply).getReader();
      if (mode === 'paste') {
        const chunk = await reader.read();
        expect(parseFrames(new TextDecoder().decode(chunk.value)).map((f) => f.event)).toEqual([
          'op',
        ]);
      }
      stall.push('data: {"error":{"message":"private diagnostic"}}\n\ndata: [DONE]\n\n');
      stall.end();
      const last = await reader.read();
      expect(parseFrames(new TextDecoder().decode(last.value))).toEqual(
        onlyError('provider-error', 'The AI provider request failed'),
      );
      expect(await reader.read()).toStrictEqual({ done: true, value: undefined });
      expect(job.sent).toHaveLength(2);
    },
  );

  it.each(['request', 'stream'])(
    'aborts the active segment on %s cancellation without later calls',
    async (via) => {
      credentials.mockResolvedValue({ ...selection, contextTokens: 2000 });
      const stall = liveSse();
      const job = await run(pdf, [note(1), stall.response], scanReader(3));
      await job.waiting;
      const signal = job.sent.at(-1)?.signal;
      expect(signal?.aborted).toBe(false);
      if (via === 'request') job.caller.abort('private reason');
      else await streamBody(job.reply).cancel('private reason');
      try {
        await vi.waitFor(() => {
          expect(signal?.aborted).toBe(true);
        });
        if (via === 'request') expect(await job.reply.text()).toBe('');
        await vi.waitFor(() => {
          expect(log).toHaveBeenLastCalledWith(expect.objectContaining({ outcome: 'aborted' }));
        });
        expect(job.sent).toHaveLength(2);
      } finally {
        job.caller.abort();
      }
    },
  );

  it('drops all remaining file frames when disconnected after the first delivered op', async () => {
    const job = await run(new File([text], 'private.txt'), [
      reply('set_title', { text: 'report' }, 'tool_calls'),
      add(),
    ]);
    const reader = streamBody(job.reply).getReader();
    const first = await reader.read();
    expect(parseFrames(new TextDecoder().decode(first.value)).map((f) => f.event)).toEqual(['op']);
    job.caller.abort();
    expect(await reader.read()).toStrictEqual({ done: true, value: undefined });
    expect(job.sent).toHaveLength(2);
  });

  it('does not send a terminal error when the request aborts at provider completion', async () => {
    const caller = new AbortController();
    const read = scanReader(1);
    const echo = await confirmed(pdf, read);
    const wire = sequence([add()], (r) => r);
    vi.stubGlobal('fetch', wire.fetch);
    // At this boundary generate has classified the failed evidence but not published it.
    log.mockImplementationOnce(() => {
      caller.abort('private cancellation');
    });
    const result = await materialResponse(request(echo, pdf, caller.signal), session, read);
    expect(result.status).toBe(200);
    expect(await result.text()).toBe('');
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: 'material-incomplete' }),
    );
    expect(wire.sent).toHaveLength(1);
  });

  it('turns an unexpected stream failure into one fixed error without diagnostics', async () => {
    log.mockImplementationOnce(() => {
      throw Error('private diagnostic');
    });
    const job = await run(new File([text], 'private.txt'), [add()]);
    expect(parseFrames(await job.reply.text())).toEqual(
      onlyError('provider-error', 'The AI provider request failed'),
    );
    expect(job.sent).toHaveLength(1);
  });
});

it('rechecks even a same-size file before provider contact', async () => {
  const file = (suffix: string) => new File(['private ' + suffix], 'private.md');
  const echo = await confirmed(file('a'));
  expect(await response(materialResponse(request(echo, file('b')), session), 409)).toStrictEqual({
    error: 'material-plan-stale',
  });
});

it('rejects a previously fitting file as stale when a new context cannot admit it', async () => {
  const read = scanReader(1);
  const echo = await confirmed(pdf, read);
  credentials.mockResolvedValue({ ...selection, contextTokens: 1000 });
  expect(await response(materialResponse(request(echo, pdf), session, read), 409)).toStrictEqual({
    error: 'material-plan-stale',
  });
});
