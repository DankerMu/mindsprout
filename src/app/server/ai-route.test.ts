import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type * as AccountServices from '@/app/server/account-services';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  aiServiceFor: vi.fn(),
  info: vi.fn(),
  errorLog: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser: mocks.requireUser,
}));
vi.mock('@/app/server/ai-services', () => ({ aiServiceFor: mocks.aiServiceFor }));
vi.mock('@/shared/logger', () => ({ logger: { error: mocks.errorLog } }));

import { admitAiRequest } from './ai-route';

const VALID = { topic: 'Learning plan', rootId: 'r1' };
const schema = z.strictObject({ topic: z.string(), rootId: z.string() });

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

async function admitError(request: Request): Promise<Response> {
  const admitted = await admitAiRequest(request, { schema, maxBytes: 16384 });
  if (!(admitted instanceof Response)) throw new Error('expected admission to fail');
  return admitted;
}

beforeEach(() => {
  mocks.requireUser.mockResolvedValue({ id: 'user-id', username: 'alice', isAdmin: false });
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
afterEach(() => vi.resetAllMocks());

function expectNoProviderWork(): void {
  expect(streamOps).not.toHaveBeenCalled();
  expect(mocks.info).not.toHaveBeenCalled();
}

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
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('rejects malformed UTF-8 as invalid input without resolving a provider', async () => {
    const response = await admitError(post(new Uint8Array([0xc3, 0x28])));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
  });

  it('invalid JSON: 400 invalid-input without a provider call', async () => {
    const response = await admitError(post('{"topic":'));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
    expect(mocks.errorLog).not.toHaveBeenCalled();
  });

  it('AI disabled with no user configuration: 503 ai-unavailable', async () => {
    mocks.aiServiceFor.mockReturnValue({ kind: 'ai-unavailable' });
    const response = await admitError(post(JSON.stringify(VALID)));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: 'ai-unavailable' });
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
    expect(mocks.errorLog).not.toHaveBeenCalled();
    expectNoProviderWork();
  });
});
