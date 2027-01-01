import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseMaterialInput } from '@/contexts/ai/application/material-input';
import type { MaterialControl } from '@/contexts/ai/application/material-control';
import { aiServiceFor } from './ai-services';

const credentials = vi.hoisted(() => vi.fn());
vi.mock('./account-services', () => ({
  providerSettingsForUser: () => ({ resolveProviderCredentials: credentials }),
}));
const transport = vi.fn();
const settings = {
  protocol: 'openai-compatible',
  baseUrl: 'https://account:private@EXAMPLE.invalid:8443/private',
  model: 'chosen',
  apiKey: 'fixture-only',
  contextTokens: 2000,
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
  vi.stubGlobal('fetch', transport);
  for (const key of [
    'AI_PROVIDER',
    'AI_MODEL',
    'AI_CONTEXT_TOKENS',
    'OPENAI_BASE_URL',
    'OPENAI_API_KEY',
    'ANTHROPIC_BASE_URL',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_CUSTOM_HEADERS',
    'PROVIDER_KEY_ENCRYPTION_SECRET',
  ])
    vi.stubEnv(key, '');
  vi.stubEnv('NODE_ENV', 'test');
  credentials.mockReset().mockResolvedValue(settings);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  expect(transport).not.toHaveBeenCalled();
});

const control: Extract<MaterialControl, { phase: 'plan' }> = {
  phase: 'plan',
  scope: 'node',
  targetId: 'r',
  title: 'private',
  roots: [{ id: 'r', text: 'first', children: [{ id: 'n', text: 'second', children: [] }] }],
};
const source = { format: 'pdf', bytes: 3, pages: 2, visuals: 1, textBytes: 6 } as const;
const image = {
  kind: 'image',
  id: 2,
  page: 2,
  width: 800,
  height: 1600,
  mediaType: 'image/png',
  bytes: Uint8Array.of(1),
};
const text = { kind: 'table', id: 1, page: 1, text: 'marked' };
function read(parts: unknown[] = [text, image]) {
  const input = parseMaterialInput({ kind: 'whole', pages: 2, parts });
  if (input?.kind !== 'whole') throw Error('invalid fixture');
  return { source, original: Uint8Array.of(1, 2, 3), input };
}
const cost = { strategy: 'whole', segments: 1, maxCalls: 16 } as const;
async function resolve(user = 'owner', sessionToken = 'private-session') {
  const result = await aiServiceFor(user, { sessionToken });
  if (result.kind !== 'service') throw Error(result.kind);
  return result.consent;
}
it('issues only the public disclosure and a five-minute binding for the chosen user service', async () => {
  const issued = (await resolve()).issue(control, read(), cost);
  expect(issued).toStrictEqual({
    ...cost,
    targetId: 'r',
    scope: 'node',
    source,
    contextTokens: 2000,
    destination: { kind: 'user', origin: 'https://example.invalid:8443', model: 'chosen' },
    binding: issued.binding,
  });
  expect(issued.binding).toMatch(/^[a-zA-Z0-9+/]{54}==$/u);
  expect(JSON.stringify(issued)).not.toMatch(/private|fixture|account|session|owner|marked/);
  vi.advanceTimersByTime(299999);
  const run = { ...control, phase: 'run', plan: issued } as const;
  expect((await resolve()).confirm(run, read(), cost)).toBe(true);
  vi.advanceTimersByTime(1);
  expect((await resolve()).confirm(run, read(), cost)).toBe(false);
});

async function prepared() {
  const plan = (await resolve()).issue(control, read(), cost);
  return { ...control, phase: 'run', plan } as const;
}
it.each([
  ['equal-length replacement', { ...read(), original: Uint8Array.of(3, 2, 1) }],
  ['picture replacement', read([text, { ...image, bytes: Uint8Array.of(2) }])],
  ['picture type', read([text, { ...image, mediaType: 'image/jpeg' }])],
  ['picture width', read([text, { ...image, width: 700 }])],
  ['picture height', read([text, { ...image, height: 1500 }])],
  ['page position', read([text, { ...image, page: 1 }])],
  ['part type', read([{ ...text, kind: 'text' }, image])],
  ['table text', read([{ ...text, text: 'differ' }, image])],
  ['page count', { ...read(), input: { ...read().input, pages: 3 } }],
] as const)('refuses %s even with unchanged public counts', async (_label, changed) => {
  const run = await prepared();
  expect((await resolve()).confirm(run, changed, cost)).toBe(false);
});

it('binds segment membership even with identical disclosed costs', async () => {
  function segment(value: string, range?: number[]) {
    const chunk = parseMaterialInput({
      kind: 'segment',
      segment: 1,
      pages: 2,
      parts: [{ ...text, text: value, ...(range && { range }) }, image],
    });
    if (chunk?.kind !== 'segment') throw Error('invalid segment fixture');
    return {
      strategy: 'segmented' as const,
      segments: 1,
      maxCalls: 18,
      chunks: [chunk],
      contextTokens: 2000,
    };
  }
  const plan = (await resolve()).issue(control, read(), segment(text.text));
  expect(plan).not.toHaveProperty('chunks');
  const run = { ...control, phase: 'run', plan } as const;
  expect((await resolve()).confirm(run, read(), segment(text.text))).toBe(true);
  expect((await resolve()).confirm(run, read(), segment('differ'))).toBe(false);
  expect((await resolve()).confirm(run, read(), segment(text.text, [0, 6]))).toBe(false);
  expect(
    (await resolve()).confirm(run, read(), { ...segment(text.text), contextTokens: 3000 }),
  ).toBe(false);
});

it('always resolves material against live platform settings while ordinary requests retain their cache', async () => {
  credentials.mockResolvedValue('none');
  vi.stubEnv('AI_PROVIDER', 'anthropic');
  vi.stubEnv('ANTHROPIC_API_KEY', 'fixture-platform');
  vi.stubEnv('AI_MODEL', 'model');
  const cached = await aiServiceFor('owner');
  const run = await prepared();
  expect(run.plan.destination).toStrictEqual({
    kind: 'platform',
    origin: 'https://api.anthropic.com:443',
    model: 'model',
  });
  expect((await resolve()).confirm(run, read(), cost)).toBe(true);
  vi.stubEnv('ANTHROPIC_CUSTOM_HEADERS', 'x-org: fixture-private');
  expect((await resolve()).confirm(run, read(), cost)).toBe(false);
  vi.stubEnv('ANTHROPIC_CUSTOM_HEADERS', '');
  vi.stubEnv('ANTHROPIC_API_KEY', 'rotated');
  expect((await resolve()).confirm(run, read(), cost)).toBe(false);
  vi.stubEnv('ANTHROPIC_API_KEY', 'fixture-platform');
  vi.stubEnv('ANTHROPIC_BASE_URL', 'https://api.anthropic.com/private?choice=account#hidden');
  expect((await resolve()).confirm(run, read(), cost)).toBe(false);
  expect((await prepared()).plan.destination).toStrictEqual(run.plan.destination);
  vi.stubEnv('AI_PROVIDER', 'openai-compatible');
  vi.stubEnv('OPENAI_BASE_URL', 'http://[::1]/models');
  vi.stubEnv('OPENAI_API_KEY', 'fixture-only');
  expect((await prepared()).plan.destination.origin).toBe('http://[::1]:80');
  expect(await aiServiceFor('owner')).toEqual(cached);
});

it('keeps the mock override and both unavailable outcomes without provider traffic', async () => {
  credentials.mockResolvedValue('unavailable');
  vi.stubEnv('AI_PROVIDER', 'mock');
  const mock = await prepared();
  expect(mock.plan.destination).toStrictEqual({ kind: 'mock', model: 'mock', origin: null });
  expect(credentials).not.toHaveBeenCalled();
  expect((await resolve()).confirm(mock, read(), cost)).toBe(true);
  vi.stubEnv('AI_PROVIDER', '');
  const session = { sessionToken: 'session' };
  await expect(aiServiceFor('owner', session)).resolves.toEqual({
    kind: 'provider-settings-unavailable',
  });
  credentials.mockResolvedValue('none');
  await expect(aiServiceFor('owner', session)).resolves.toEqual({ kind: 'ai-unavailable' });
});

it('binds the authenticated owner and actual session, including re-login by the same owner', async () => {
  const run = await prepared();
  expect((await resolve('another')).confirm(run, read(), cost)).toBe(false);
  expect((await resolve('owner', 'relogin')).confirm(run, read(), cost)).toBe(false);
  vi.resetModules();
  const fresh = await import('./ai-services');
  const result = await fresh.aiServiceFor('owner', { sessionToken: 'private-session' });
  if (result.kind !== 'service') throw Error(result.kind);
  expect(result.consent.confirm(run, read(), cost)).toBe(false);
});

it.each([
  { baseUrl: settings.baseUrl + '-changed' },
  { apiKey: 'fixture-rotated' },
  { apiKey: undefined },
  { protocol: 'anthropic' },
  { contextTokens: 3000 },
  { model: 'another' },
])('rejects provider revision %#', async (change) => {
  vi.stubEnv('AI_PROVIDER', 'anthropic');
  vi.stubEnv('AI_MODEL', 'other');
  vi.stubEnv('ANTHROPIC_API_KEY', 'fixture-platform');
  const run = await prepared();
  expect(run.plan.destination.kind).toBe('user');
  credentials.mockResolvedValue({ ...settings, ...change });
  expect((await resolve()).confirm(run, read(), cost)).toBe(false);
});

it('rejects stale scope, title, target, outline, metadata, part order and newly calculated cost', async () => {
  const run = await prepared();
  const fresh = await resolve();
  for (const change of [
    { title: 'changed' },
    { scope: 'map' as const },
    { targetId: 'n' },
    { roots: [{ id: 'r', text: 'changed', children: [] }] },
  ]) {
    expect(fresh.confirm({ ...run, ...change }, read(), cost)).toBe(false);
  }
  for (const change of [
    { format: 'doc' as const },
    { bytes: 4 },
    { textBytes: 7 },
    { pages: 3 },
    { visuals: 2 },
  ]) {
    expect(fresh.confirm(run, { ...read(), source: { ...source, ...change } }, cost)).toBe(false);
  }
  expect(fresh.confirm(run, read(), { ...cost, maxCalls: 17 })).toBe(false);
  const pair = [text, { ...text, id: 2, text: 'second' }, { ...image, id: 3 }];
  const plan = fresh.issue(control, read(pair), cost);
  expect(
    fresh.confirm(
      { ...run, plan },
      read([{ ...text, text: 'second' }, { ...text, id: 2 }, pair[2]]),
      cost,
    ),
  ).toBe(false);
});

it('rejects changes to the public echo, malformed bindings, or an altered expiry or tag', async () => {
  const run = await prepared();
  const fresh = await resolve();
  const { plan } = run;
  const token = Buffer.from(plan.binding, 'base64');
  expect(token).toHaveLength(40);
  expect(token.readBigUInt64BE()).toBe(BigInt(Date.now() + 300_000));
  for (const change of [
    { maxCalls: 17 },
    { targetId: 'n' },
    { scope: 'map' as const },
    { contextTokens: 3000 },
    { segments: 2 },
    { strategy: 'segmented' as const },
    { source: { ...source, visuals: 0 } },
    { destination: { ...plan.destination, model: 'swapped' } },
    { binding: 'invalid' },
    { binding: plan.binding + ' ' },
  ]) {
    expect(fresh.confirm({ ...run, plan: { ...plan, ...change } }, read(), cost)).toBe(false);
  }
  for (const i of [7, 39]) {
    const altered = Buffer.from(token);
    altered.writeUInt8(altered.readUInt8(i) ^ 1, i);
    expect(
      fresh.confirm(
        { ...run, plan: { ...plan, binding: altered.toString('base64') } },
        read(),
        cost,
      ),
    ).toBe(false);
  }
});

it('preserves deep outlines and accepts reordering of JSON object fields', async () => {
  const deep = structuredClone(control);
  for (let i = 0; i < 15000; i++) deep.roots = [{ id: String(i), text: '', children: deep.roots }];
  const plan = (await resolve()).issue(deep, read(), cost);
  const reordered = deep.roots.map(({ id, text, children }) => ({ children, text, id }));
  const run = { ...deep, phase: 'run', roots: reordered, plan } as const;
  expect((await resolve()).confirm(run, read(), cost)).toBe(true);
  expect(
    (await resolve()).confirm(
      { ...run, roots: reordered.reverse().concat(control.roots) },
      read(),
      cost,
    ),
  ).toBe(false);
});
