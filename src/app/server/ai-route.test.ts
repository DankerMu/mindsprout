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

let streamOps: ReturnType<typeof vi.fn>;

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

async function admitForMode(request: Request, mode: 'generate' | 'grow') {
  return admitAiRequest(request, { schema, maxBytes: 16384, mode });
}

async function admitErrorForMode(request: Request, mode: 'generate' | 'grow'): Promise<Response> {
  const admitted = await admitForMode(request, mode);
  if (!(admitted instanceof Response)) throw new Error('expected admission to fail');
  return admitted;
}

async function admitSuccessForMode(request: Request, mode: 'generate' | 'grow') {
  const admitted = await admitForMode(request, mode);
  if (admitted instanceof Response) throw new Error('expected admission to succeed');
  return admitted;
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('AI_PROVIDER', 'mock');
  vi.stubEnv('AI_DAILY_QUOTA', '3');
  mocks.requireUser.mockResolvedValue({ id: 'user-id', username: 'alice', isAdmin: false });
  mocks.consumeQuota.mockResolvedValue('counted');
  streamOps = vi.fn();
  mocks.aiServiceFor.mockReturnValue({
    kind: 'service',
    service: {
      provider: { streamOps },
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
  expect(streamOps).not.toHaveBeenCalled();
  expect(mocks.info).not.toHaveBeenCalled();
}

describe.each(['generate', 'grow'] as const)('admitAiRequest %s checks', (mode) => {
  const admitError = (request: Request) => admitErrorForMode(request, mode);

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

  it('Validation first: a blank Generate topic is 400 and is not counted', async () => {
    const response = await admitError(post(JSON.stringify({ topic: '   ', rootId: 'r1' })));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
  });

  it.each(['ai-unavailable', 'provider-settings-unavailable'] as const)(
    'Provider resolution: 503 %s before quota',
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

describe.each(['generate', 'grow'] as const)('admitAiRequest %s quota', (mode) => {
  const admitError = (request: Request) => admitErrorForMode(request, mode);
  const admitSuccess = (request: Request) => admitSuccessForMode(request, mode);

  it('Over quota: resolves the provider before consumption and returns exact 429 JSON', async () => {
    mocks.consumeQuota.mockResolvedValue('exceeded');

    const response = await admitError(post(JSON.stringify(VALID)));

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toEqual({ error: 'quota-exceeded' });
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
    expect(mocks.consumeQuota).toHaveBeenCalledExactlyOnceWith(
      'user-id',
      mode,
      3,
      expect.any(Date),
    );
    const resolutionOrder = mocks.aiServiceFor.mock.invocationCallOrder.at(0);
    const consumptionOrder = mocks.consumeQuota.mock.invocationCallOrder.at(0);
    if (resolutionOrder === undefined || consumptionOrder === undefined) {
      throw new Error('expected resolution followed by consumption');
    }
    expect(resolutionOrder).toBeLessThan(consumptionOrder);
    expectNoProviderWork();
    expect(mocks.warnLog).not.toHaveBeenCalled();
  });

  it(`counts an admitted platform-source ${mode} request once`, async () => {
    const admitted = await admitSuccess(post(JSON.stringify(VALID)));

    expect(admitted.body).toEqual(VALID);
    expect(admitted.resolved.source).toBe('platform');
    expect(mocks.consumeQuota).toHaveBeenCalledExactlyOnceWith(
      'user-id',
      mode,
      3,
      expect.any(Date),
    );
    expect(mocks.warnLog).not.toHaveBeenCalled();
  });

  it('User provider not counted: an exceeded platform ledger is bypassed', async () => {
    const service = {
      provider: { streamOps },
      providerId: 'mock' as const,
      model: 'mock',
      log: { info: mocks.info },
    };
    mocks.aiServiceFor.mockReturnValue({ kind: 'service', service, source: 'user' });
    mocks.consumeQuota.mockResolvedValue('exceeded');

    const admitted = await admitSuccess(post(JSON.stringify(VALID)));

    expect(admitted.resolved).toEqual({ kind: 'service', service, source: 'user' });
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
    expect(mocks.warnLog).not.toHaveBeenCalled();
  });

  it('Administrator: the platform quota still applies', async () => {
    mocks.requireUser.mockResolvedValue({ id: 'admin-id', username: 'root', isAdmin: true });
    mocks.consumeQuota.mockResolvedValue('exceeded');

    const response = await admitError(post(JSON.stringify(VALID)));

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toEqual({ error: 'quota-exceeded' });
    expect(mocks.consumeQuota).toHaveBeenCalledExactlyOnceWith(
      'admin-id',
      mode,
      3,
      expect.any(Date),
    );
    expectNoProviderWork();
  });

  it('Ledger unavailable at admission: fails open with one safe warning', async () => {
    const secret = 'fixture-quota-secret';
    const failure = new Error(`ledger unavailable: ${VALID.topic} ${secret}`);

    mocks.consumeQuota.mockRejectedValue(failure);

    const admitted = await admitSuccess(post(JSON.stringify(VALID)));

    expect(admitted.body).toEqual(VALID);
    expect(admitted.resolved.source).toBe('platform');
    expect(mocks.consumeQuota).toHaveBeenCalledOnce();
    expect(mocks.warnLog).toHaveBeenCalledExactlyOnceWith({
      event: 'ai.quota.failed',
      errorName: 'Error',
    });
    const logs = JSON.stringify(mocks.warnLog.mock.calls);
    expect(logs).not.toContain(VALID.topic);
    expect(logs).not.toContain(secret);
    expect(logs).not.toContain('ledger unavailable');
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });
});
