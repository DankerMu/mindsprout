import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type * as AccountServices from '@/app/server/account-services';
import { UnsupportedSchemaVersionError } from '@/contexts/account/acl/map';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  mapsForUser: vi.fn(),
  get: vi.fn(),
  aiServiceFor: vi.fn(),
  info: vi.fn(),
  warnLog: vi.fn(),
  errorLog: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser: mocks.requireUser,
  mapsForUser: mocks.mapsForUser,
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
  mocks.mapsForUser.mockReturnValue({ get: mocks.get });
  mocks.get.mockResolvedValue({ id: 'r1' });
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

// Admission order: 415, 401, 413, 400, the optional map check (404), then provider resolution (503).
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

  it('Validation first: a blank topic is 400 before provider resolution', async () => {
    const response = await admitError(post(JSON.stringify({ topic: '   ', rootId: 'r1' })));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'invalid-input' });
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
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
    },
  );
});

describe('admitAiRequest without a quota', () => {
  it('Platform source: admitted with the parsed body and the platform service', async () => {
    const admitted = await admitSuccess(post(JSON.stringify(VALID)));

    expect(admitted.body).toEqual(VALID);
    expect(admitted.resolved.source).toBe('platform');
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
    expect(mocks.warnLog).not.toHaveBeenCalled();
    expectNoProviderWork();
  });

  it('Administrator: a platform-source request is admitted like any other', async () => {
    mocks.requireUser.mockResolvedValue({ id: 'admin-id', username: 'root', isAdmin: true });

    const admitted = await admitSuccess(post(JSON.stringify(VALID)));

    expect(admitted.resolved.source).toBe('platform');
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('admin-id');
  });

  it('User source: admitted with the resolved user service', async () => {
    const service = {
      provider: { streamEvents },
      providerId: 'mock' as const,
      model: 'mock',
      log: { info: mocks.info },
    };
    mocks.aiServiceFor.mockReturnValue({ kind: 'service', service, source: 'user' });

    const admitted = await admitSuccess(post(JSON.stringify(VALID)));

    expect(admitted.resolved).toEqual({ kind: 'service', service, source: 'user' });
    expect(mocks.warnLog).not.toHaveBeenCalled();
  });
});

// The map check runs only for a route that names the body's map id (Chat); `rootId` stands in.
describe('admitAiRequest map check', () => {
  const admitOwned = (request: Request) =>
    admitAiRequest(request, { schema, maxBytes: 16384, mapId: (body) => body.rootId });

  it('Invalid body for a map not owned: 400 before the map is read', async () => {
    mocks.get.mockResolvedValue(undefined);

    const response = await admitOwned(post(JSON.stringify({ topic: '   ', rootId: 'r1' })));

    expect(response).toBeInstanceOf(Response);
    expect((response as Response).status).toBe(400);
    expect(mocks.mapsForUser).not.toHaveBeenCalled();
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
  });

  it('Map not owned: 404 not-found before provider resolution, even with AI disabled', async () => {
    mocks.get.mockResolvedValue(undefined);
    mocks.aiServiceFor.mockReturnValue({ kind: 'ai-unavailable' });

    const response = await admitOwned(post(JSON.stringify(VALID)));

    expect(response).toBeInstanceOf(Response);
    expect((response as Response).status).toBe(404);
    await expect((response as Response).json()).resolves.toEqual({ error: 'not-found' });
    expect(mocks.mapsForUser).toHaveBeenCalledExactlyOnceWith('user-id');
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith('r1');
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
    expectNoProviderWork();
  });

  it.each([
    ['an owned map', () => mocks.get.mockResolvedValue({ id: 'r1' })],
    [
      'a newer-schema map',
      () => mocks.get.mockRejectedValue(new UnsupportedSchemaVersionError(2, 1)),
    ],
  ])('admits %s and then resolves the provider', async (_name, arrange) => {
    arrange();

    const admitted = await admitOwned(post(JSON.stringify(VALID)));

    expect(admitted).not.toBeInstanceOf(Response);
    // Chat reads the signed-in user's history with this id after admission.
    expect(admitted).toHaveProperty('userId', 'user-id');
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith('r1');
    expect(mocks.aiServiceFor).toHaveBeenCalledExactlyOnceWith('user-id');
  });

  it('A failing map read propagates to the route and resolves no provider', async () => {
    const failure = new Error('database down');
    mocks.get.mockRejectedValue(failure);

    await expect(admitOwned(post(JSON.stringify(VALID)))).rejects.toBe(failure);
    expect(mocks.aiServiceFor).not.toHaveBeenCalled();
  });

  it('Without mapId the map is never read', async () => {
    await admitSuccess(post(JSON.stringify(VALID)));

    expect(mocks.mapsForUser).not.toHaveBeenCalled();
  });
});
