import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type * as AccountServices from '@/app/server/account-services';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  consumeQuota: vi.fn(),
  aiServiceFor: vi.fn(),
  info: vi.fn(),
  warnLog: vi.fn(),
  errorLog: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser: mocks.requireUser,
  consumeAiQuota: mocks.consumeQuota,
}));
vi.mock('@/app/server/ai-services', () => ({ aiServiceFor: mocks.aiServiceFor }));
vi.mock('@/shared/logger', () => ({
  logger: { warn: mocks.warnLog, error: mocks.errorLog },
}));

import { admitAiRequest } from './ai-route';

const VALID = { topic: 'Learning plan', rootId: 'r1' };
const schema = z.strictObject({
  topic: z.string().refine((topic) => topic.trim() !== ''),
  rootId: z.string().min(1),
});

let streamEvents: ReturnType<typeof vi.fn>;

function post(
  body: BodyInit,
  init: {
    contentType?: string;
    headers?: Record<string, string>;
  } = {},
): Request {
  return new Request('http://localhost/api/ai/generate', {
    method: 'POST',
    headers: { 'content-type': init.contentType ?? 'application/json', ...init.headers },
    body,
  });
}

async function admit(request: Request) {
  return admitAiRequest(request, { schema, maxBytes: 16384 });
}

async function admitError(request: Request): Promise<Response> {
  const admitted = await admit(request);
  if (!(admitted instanceof Response)) throw new Error('expected admission to fail');
  return admitted;
}

async function admitSuccess(request: Request) {
  const admitted = await admit(request);
  if (admitted instanceof Response) throw new Error('expected admission to succeed');
  return admitted;
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('AI_PROVIDER', 'mock');
  mocks.requireUser.mockResolvedValue({ id: 'user-id', username: 'alice', isAdmin: false });
  streamEvents = vi.fn();
  mocks.aiServiceFor.mockReturnValue({
    kind: 'service',
    service: {
      provider: { streamEvents },
      providerId: 'mock',
      model: 'mock',
      log: { info: mocks.info },
    },
    source: 'platform',
  });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

function expectNoProviderWork(): void {
  expect(streamEvents).not.toHaveBeenCalled();
  expect(mocks.info).not.toHaveBeenCalled();
}

// Admission order: 415, 401, 413, 400, then provider resolution (503); no ledger is ever called.
describe('admitAiRequest checks', () => {
  it('Form-encoded body: 415 before session, service or provider', async () => {
    const request = post('topic=x&rootId=r1', {
      contentType: 'application/x-www-form-urlencoded',
    });
    const response = await admitError(request);
    expect(response.status).toBe(415);
    await expect(response.json()).resolves.toEqual({ error: 'unsupported-media-type' });
    expect(mocks.requireUser).not.toHaveBeenCalled();
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expect(request.bodyUsed).toBe(false);
    expectNoProviderWork();
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
  });

  it.each([
    ['Signed out', {}],
    [
      'Binding mismatch',
      { cookie: 'mindsprout_session=t', 'x-mindsprout-session-binding': 'other' },
    ],
    ['Empty binding', { cookie: 'mindsprout_session=t', 'x-mindsprout-session-binding': '' }],
  ])('%s: passes the 401 through before reading the body', async (_name, headers) => {
    const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
    mocks.requireUser.mockResolvedValue(denied);
    const request = post(JSON.stringify(VALID), { headers });
    const response = await admitError(request);
    expect(mocks.requireUser).toHaveBeenCalledExactlyOnceWith(request);
    expect(response).toBe(denied);
    await expect(response.json()).resolves.toEqual({ error: 'unauthenticated' });
    expect(request.bodyUsed).toBe(false);
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
  });

  it('rejects declared body overflow before reading or resolving a provider', async () => {
    const json = JSON.stringify(VALID);
    const input = post(json + ' '.repeat(16385 - json.length), {
      headers: { 'content-length': '16385' },
    });
    const bodyRead = vi.spyOn(input, 'body', 'get');

    const response = await admitError(input);

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: 'too-large' });
    expect(bodyRead).not.toHaveBeenCalled();
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('rejects malformed UTF-8 as invalid input without resolving a provider', async () => {
    const response = await admitError(post(new Uint8Array([0xc3, 0x28])));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
  });

  it('invalid JSON: 400 invalid-input without a provider call', async () => {
    const response = await admitError(post('{"topic":'));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('Validation first: a blank topic is 400 before provider resolution', async () => {
    const response = await admitError(post(JSON.stringify({ topic: '   ', rootId: 'r1' })));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
  });

  it.each(['ai-unavailable', 'provider-settings-unavailable'] as const)(
    'Provider resolution: 503 %s is the last check',
    async (kind) => {
      mocks.aiServiceFor.mockReturnValue({ kind });
      const response = await admitError(post(JSON.stringify(VALID)));

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ error: kind });
      expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
      expect(mocks.errorLog).not.toHaveBeenCalled();
      expectNoProviderWork();
      expect(mocks.consumeQuota).not.toHaveBeenCalled();
    },
  );
});

describe('admitAiRequest without a quota', () => {
  it.each([
    ['refuse', () => mocks.consumeQuota.mockResolvedValue('exceeded')],
    ['fail', () => mocks.consumeQuota.mockRejectedValue(new Error('ledger unavailable'))],
  ])(
    'Platform source: admitted with no ledger call, even if the ledger would %s',
    async (_name, arrange) => {
      arrange();

      const admitted = await admitSuccess(post(JSON.stringify(VALID)));

      expect(admitted.body).toEqual(VALID);
      expect(admitted.resolved.source).toBe('platform');
      expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
      expect(mocks.consumeQuota).not.toHaveBeenCalled();
      expect(mocks.warnLog).not.toHaveBeenCalled();
      expectNoProviderWork();
    },
  );

  it('Administrator: a platform-source request is admitted with no ledger call', async () => {
    mocks.requireUser.mockResolvedValue({ id: 'admin-id', username: 'root', isAdmin: true });
    mocks.consumeQuota.mockResolvedValue('exceeded');

    const admitted = await admitSuccess(post(JSON.stringify(VALID)));

    expect(admitted.resolved.source).toBe('platform');
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('admin-id');
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
  });

  it('User source: admitted with the resolved user service and no ledger call', async () => {
    const service = {
      provider: { streamEvents },
      providerId: 'mock' as const,
      model: 'mock',
      log: { info: mocks.info },
    };
    mocks.aiServiceFor.mockReturnValue({ kind: 'service', service, source: 'user' });

    const admitted = await admitSuccess(post(JSON.stringify(VALID)));

    expect(admitted.resolved).toEqual({ kind: 'service', service, source: 'user' });
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
    expect(mocks.warnLog).not.toHaveBeenCalled();
  });
});
