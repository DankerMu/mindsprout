import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import {
  getProviderSettings,
  saveProviderSettings,
} from '@/contexts/account/application/provider-settings';
import { AccountError } from '@/contexts/account/domain/account';
import type {
  ProviderSettings,
  ProviderSettingsRepository,
  ProviderSettingsView,
} from '@/contexts/account/domain/provider-settings';

const {
  requireUser,
  providerSettingsForUser,
  get,
  clear,
  save,
  resolveProviderCredentials,
  resolveTestConfig,
  errorLog,
} = vi.hoisted(() => ({
  requireUser: vi.fn(),
  providerSettingsForUser: vi.fn(),
  get: vi.fn(),
  clear: vi.fn(),
  save: vi.fn(),
  resolveProviderCredentials: vi.fn(),
  resolveTestConfig: vi.fn(),
  errorLog: vi.fn(),
}));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  requireUser,
  providerSettingsForUser,
}));
vi.mock('@/shared/logger', () => ({ logger: { error: errorLog } }));

import { DELETE, GET, PUT } from './route';

const url = 'http://localhost/api/settings/provider';
const keySentinel = 'sk-test-provider-route-sentinel';
const keyedView: ProviderSettingsView = {
  protocol: 'openai-compatible',
  baseUrl: 'https://provider.example.test/v1',
  model: 'qwen2.5',
  hasKey: true,
  contextTokens: null,
};
const keylessView: ProviderSettingsView = { ...keyedView, hasKey: false };
const validInput = {
  protocol: 'openai-compatible',
  baseUrl: 'https://provider.example.test/v1',
  model: 'qwen2.5',
  apiKey: keySentinel,
};

function compose(available: boolean): void {
  providerSettingsForUser.mockReturnValue({
    available,
    get,
    clear,
    save,
    resolveProviderCredentials,
    resolveTestConfig,
  });
}

function request(
  method: 'GET' | 'DELETE' | 'PUT',
  headers?: HeadersInit,
  body?: BodyInit,
): Request {
  return new Request(url, {
    method,
    ...(headers === undefined ? {} : { headers }),
    ...(body === undefined ? {} : { body }),
    ...(typeof body === 'object' && body instanceof ReadableStream ? { duplex: 'half' } : {}),
  });
}

function jsonDelete(body = '{}'): Request {
  return request('DELETE', { 'content-type': 'application/json' }, body);
}

function jsonPut(body?: BodyInit): Request {
  return request('PUT', { 'content-type': 'application/json' }, body);
}

function observeBody(input: Request): MockInstance[] {
  return [
    vi.spyOn(input, 'body', 'get'),
    vi.spyOn(input, 'json'),
    vi.spyOn(input, 'text'),
    vi.spyOn(input, 'formData'),
    vi.spyOn(input, 'arrayBuffer'),
  ];
}

function expectBodyUnread(input: Request, readers: MockInstance[]): void {
  expect(input.bodyUsed).toBe(false);
  for (const reader of readers) expect(reader).not.toHaveBeenCalled();
}

function expectNoOtherProviderOperations(): void {
  expect(save).not.toHaveBeenCalled();
  expect(resolveProviderCredentials).not.toHaveBeenCalled();
  expect(resolveTestConfig).not.toHaveBeenCalled();
}

function expectNoProviderWork(): void {
  expect(providerSettingsForUser).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
  expect(clear).not.toHaveBeenCalled();
  expectNoOtherProviderOperations();
}

function expectSaveComposition(): void {
  expect(providerSettingsForUser).toHaveBeenCalledExactlyOnceWith('provider-owner');
  expect(get).not.toHaveBeenCalled();
  expect(clear).not.toHaveBeenCalled();
  expect(resolveProviderCredentials).not.toHaveBeenCalled();
  expect(resolveTestConfig).not.toHaveBeenCalled();
}

async function expectPutError(response: Response, status: number, error: string): Promise<string> {
  expect(response.status).toBe(status);
  const text = await response.text();
  expect(text).toBe(JSON.stringify({ error }));
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(errorLog).not.toHaveBeenCalled();
  return text;
}

beforeEach(() => {
  requireUser.mockResolvedValue({ id: 'provider-owner' });
  get.mockResolvedValue(null);
  clear.mockResolvedValue(undefined);
  compose(true);
});
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('GET /api/settings/provider', () => {
  it.each([
    ['secret configured and no row', true, null],
    ['no secret and no row', false, null],
    ['secret configured and a keyed row', true, keyedView],
    ['no secret and a keyless row', false, keylessView],
  ] as const)('returns the exact closed view with %s', async (_label, available, settings) => {
    compose(available);
    get.mockResolvedValue(settings);
    const input = request('GET');
    const readers = observeBody(input);

    const response = await GET(input);

    expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
    expect(providerSettingsForUser).toHaveBeenCalledExactlyOnceWith('provider-owner');
    expect(get).toHaveBeenCalledExactlyOnceWith();
    expect(clear).not.toHaveBeenCalled();
    expectNoOtherProviderOperations();
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toBe(JSON.stringify({ available, settings }));
    expect(JSON.parse(text)).toStrictEqual({ available, settings });
    expect(text).not.toContain(keySentinel);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
    expectBodyUnread(input, readers);
  });

  it.each([
    ['a missing session', {}],
    [
      'a Session binding mismatch',
      {
        cookie: 'mindsprout_session=valid-token',
        'x-mindsprout-session-binding': 'b3RoZXItdXNlcm5hbWU',
      },
    ],
  ])('passes through denial for %s without composition access', async (_label, headers) => {
    const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
    requireUser.mockResolvedValue(denied);
    const input = request('GET', headers);

    const response = await GET(input);

    expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
    expect(response).toBe(denied);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toStrictEqual({ error: 'unauthenticated' });
    expect(providerSettingsForUser).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each(['session', 'composition', 'get'])(
    'returns a safe internal failure for %s errors',
    async (source) => {
      const failure = new Error(`private database detail ${keySentinel}`);
      if (source === 'session') requireUser.mockRejectedValue(failure);
      if (source === 'composition') {
        providerSettingsForUser.mockImplementation(() => {
          throw failure;
        });
      }
      if (source === 'get') get.mockRejectedValue(failure);

      const response = await GET(request('GET'));

      expect(response.status).toBe(500);
      const text = await response.text();
      expect(text).toBe('{"error":"internal"}');
      expect(text).not.toContain('private database detail');
      expect(text).not.toContain(keySentinel);
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'settings.provider.get.failed',
        errorName: 'Error',
      });
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain(keySentinel);
      if (source === 'session') expect(providerSettingsForUser).not.toHaveBeenCalled();
      if (source !== 'get') expect(get).not.toHaveBeenCalled();
    },
  );
});

describe('PUT /api/settings/provider', () => {
  it('saves the exact input and reads back only the safe provider view', async () => {
    let stored: ProviderSettingsView | null = null;
    save.mockImplementation(() => {
      stored = keyedView;
      return Promise.resolve(keyedView);
    });
    get.mockImplementation(() => Promise.resolve(stored));

    const putResponse = await PUT(jsonPut(JSON.stringify(validInput)));
    expect(save).toHaveBeenCalledExactlyOnceWith(validInput);
    expect(get).not.toHaveBeenCalled();

    for (const response of [putResponse, await GET(request('GET'))]) {
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).toBe(JSON.stringify({ available: true, settings: keyedView }));
      expect(JSON.parse(text)).toStrictEqual({ available: true, settings: keyedView });
      expect(text).not.toContain(keySentinel);
      expect(text).not.toContain('apiKey');
    }
    expect(get).toHaveBeenCalledExactlyOnceWith();
    expect(providerSettingsForUser.mock.calls).toStrictEqual([
      ['provider-owner'],
      ['provider-owner'],
    ]);
    expect(clear).not.toHaveBeenCalled();
    expect(resolveProviderCredentials).not.toHaveBeenCalled();
    expect(resolveTestConfig).not.toHaveBeenCalled();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each([
    ['signed-out form', 'application/x-www-form-urlencoded', 415, 'unsupported-media-type'],
    ['missing session', 'application/json', 401, 'unauthenticated'],
    ['binding mismatch', 'application/json', 401, 'unauthenticated'],
  ] as const)(
    'rejects %s before body overflow or provider work',
    async (reason, mediaType, status, error) => {
      const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
      requireUser.mockResolvedValue(denied);
      const input = request('PUT', { 'content-type': mediaType, 'content-length': '8193' }, '{');
      if (reason === 'binding mismatch') {
        input.headers.set('cookie', 'mindsprout_session=valid-token');
        input.headers.set('x-mindsprout-session-binding', 'b3RoZXItdXNlcm5hbWU');
      }
      const readers = observeBody(input);
      const response = await PUT(input);
      await expectPutError(response, status, error);
      if (status === 401) {
        expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
        expect(response).toBe(denied);
      } else expect(requireUser).not.toHaveBeenCalled();
      expectNoProviderWork();
      expectBodyUnread(input, readers);
    },
  );

  it.each([
    ['declared', 8192, 400, 'invalid-input'],
    ['streamed', 8192, 400, 'invalid-input'],
    ['declared', 8193, 413, 'too-large'],
    ['streamed', 8193, 413, 'too-large'],
  ] as const)(
    'checks %s %i-byte bodies before availability',
    async (transport, size, status, code) => {
      compose(false);
      save.mockRejectedValue(new AccountError('invalid-input'));
      const json = '{}';
      const padding = ' '.repeat(size - json.length);
      const stream = () =>
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(json));
            controller.enqueue(new TextEncoder().encode(padding));
            controller.close();
          },
        });
      const input = jsonPut(transport === 'declared' ? json + padding : stream());
      if (transport === 'declared') input.headers.set('content-length', String(size));
      else expect(input.headers.get('content-length')).toBeNull();
      const readers = transport === 'declared' && size === 8193 ? observeBody(input) : [];

      await expectPutError(await PUT(input), status, code);
      expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
      if (size === 8192) {
        expect(save).toHaveBeenCalledExactlyOnceWith({});
        expectSaveComposition();
      } else {
        expectNoProviderWork();
        if (transport === 'declared') expectBodyUnread(input, readers);
        else expect(input.bodyUsed).toBe(true);
      }
    },
  );

  it.each([
    ['valid', validInput, 503, 'settings-unavailable'],
    ['invalid', { ...validInput, model: ' ' }, 400, 'invalid-input'],
  ] as const)(
    'returns the expected error for %s input without the encryption secret',
    async (kind, input, status, error) => {
      compose(false);
      if (kind === 'valid') save.mockResolvedValue('unavailable');
      else save.mockRejectedValue(new AccountError('invalid-input'));

      const response = await PUT(jsonPut(JSON.stringify(input)));

      const text = await expectPutError(response, status, error);
      expect(text).not.toContain(keySentinel);
      expect(text).not.toContain('apiKey');
      expect(save).toHaveBeenCalledExactlyOnceWith(input);
      expectSaveComposition();
    },
  );

  it('saves, reads back and clears a context length through real save and read', async () => {
    let record: ProviderSettings | undefined;
    const repository: ProviderSettingsRepository = {
      get: () => Promise.resolve(record),
      save: (mutation) => Promise.resolve((record = mutation(record))),
      clear: () => Promise.reject(new Error('unexpected repository clear')),
    };
    const unexpected = (): never => {
      throw new Error('unexpected cipher use');
    };
    const cipher = { encrypt: unexpected, decrypt: unexpected };
    save.mockImplementation((input: unknown) =>
      saveProviderSettings('provider-owner', input, { settings: repository, cipher }),
    );
    get.mockImplementation(() => getProviderSettings(repository));
    const keyless = { ...validInput, apiKey: '' };

    for (const contextTokens of [1000, 10_000_000, undefined]) {
      const body = contextTokens === undefined ? keyless : { ...keyless, contextTokens };
      const settings = { ...keylessView, contextTokens: contextTokens ?? null };
      for (const response of [
        await PUT(jsonPut(JSON.stringify(body))),
        await GET(request('GET')),
      ]) {
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toStrictEqual({ available: true, settings });
      }
    }
    expect(record).toStrictEqual({
      protocol: validInput.protocol,
      baseUrl: validInput.baseUrl,
      model: validInput.model,
      encryptedKey: null,
    });
    expect(errorLog).not.toHaveBeenCalled();
  });

  it.each([
    ['a base URL with trailing space', { baseUrl: 'https://x/v1 ' }],
    ['a base URL with leading space', { baseUrl: ' https://x/v1' }],
    ['a base URL with trailing newline', { baseUrl: 'https://x/v1\n' }],
    ['a base URL with query', { baseUrl: 'https://x/v1?a=1' }],
    ['a base URL with fragment', { baseUrl: 'https://x/v1#f' }],
    ['a base URL with embedded control character', { baseUrl: 'https://x/v1/\u0000tail' }],
    ['a context length of 999', { contextTokens: 999 }],
    ['a context length of 10000001', { contextTokens: 10_000_001 }],
    ['a fractional context length', { contextTokens: 128000.5 }],
    ['a string context length', { contextTokens: '128000' }],
  ])('rejects %s through real save validation', async (_name, override) => {
    const repository = {
      get: vi.fn(() => Promise.resolve(undefined)),
      save: vi.fn(() => Promise.reject(new Error('unexpected repository save'))),
      clear: vi.fn(() => Promise.resolve(undefined)),
    };
    const cipher = {
      encrypt: vi.fn(() => {
        throw new Error('unexpected encryption');
      }),
      decrypt: vi.fn(() => {
        throw new Error('unexpected decryption');
      }),
    };
    save.mockImplementation((input: unknown) =>
      saveProviderSettings('provider-owner', input, { settings: repository, cipher }),
    );
    const input = { ...validInput, ...override };

    const response = await PUT(jsonPut(JSON.stringify(input)));

    const text = await expectPutError(response, 400, 'invalid-input');
    expect(text).not.toContain(keySentinel);
    expect(text).not.toContain('apiKey');
    expect(save).toHaveBeenCalledExactlyOnceWith(input);
    expect(repository.get).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.clear).not.toHaveBeenCalled();
    expect(cipher.encrypt).not.toHaveBeenCalled();
    expect(cipher.decrypt).not.toHaveBeenCalled();
    expectSaveComposition();
  });

  it.each([
    ['UTF-8', new Uint8Array([0xc3])],
    ['JSON', '{'],
    ['empty JSON body', undefined],
  ] as const)('rejects malformed %s with 400 before provider work', async (_label, body) => {
    compose(false);
    const input = jsonPut(body);

    const response = await PUT(input);

    await expectPutError(response, 400, 'invalid-input');
    expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
    expectNoProviderWork();
  });

  it.each([
    ['session', new Error(`private session detail ${keySentinel}`), 'Error'],
    [
      'composition',
      Object.assign(new AccountError('invalid-input'), { cause: keySentinel }),
      'AccountError',
    ],
    ['save', new SyntaxError(`private save detail ${keySentinel}`), 'SyntaxError'],
  ] as const)(
    'returns a safe internal failure for %s errors without key or log detail',
    async (source, failure, errorName) => {
      if (source === 'session') requireUser.mockRejectedValue(failure);
      if (source === 'composition') {
        providerSettingsForUser.mockImplementation(() => {
          throw failure;
        });
      }
      if (source === 'save') save.mockRejectedValue(failure);
      const input = jsonPut(JSON.stringify(validInput));
      const readers = source === 'session' ? observeBody(input) : [];

      const response = await PUT(input);

      expect(response.status).toBe(500);
      const text = await response.text();
      expect(text).toBe('{"error":"internal"}');
      expect(text).not.toContain('private');
      expect(text).not.toContain(keySentinel);
      expect(text).not.toContain('apiKey');
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'settings.provider.put.failed',
        errorName,
      });
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain(keySentinel);
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain('private');
      if (source === 'session') {
        expectNoProviderWork();
        expectBodyUnread(input, readers);
      } else {
        expectSaveComposition();
      }
      if (source === 'composition') expect(save).not.toHaveBeenCalled();
      if (source === 'save') expect(save).toHaveBeenCalledExactlyOnceWith(validInput);
    },
  );
});

describe('DELETE /api/settings/provider', () => {
  it('returns 415 for a form request before session or composition access', async () => {
    const input = request(
      'DELETE',
      { 'content-type': 'application/x-www-form-urlencoded' },
      `apiKey=${keySentinel}`,
    );
    const readers = observeBody(input);

    const response = await DELETE(input);

    expect(response.status).toBe(415);
    await expect(response.json()).resolves.toStrictEqual({ error: 'unsupported-media-type' });
    expect(requireUser).not.toHaveBeenCalled();
    expect(providerSettingsForUser).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
    expectBodyUnread(input, readers);
  });

  it.each([
    ['a missing session', {}],
    [
      'a Session binding mismatch',
      {
        cookie: 'mindsprout_session=valid-token',
        'x-mindsprout-session-binding': 'b3RoZXItdXNlcm5hbWU',
      },
    ],
  ])('passes through JSON denial for %s without composition access', async (_label, headers) => {
    const denied = Response.json({ error: 'unauthenticated' }, { status: 401 });
    requireUser.mockResolvedValue(denied);
    const input = request(
      'DELETE',
      { ...headers, 'content-type': 'application/json' },
      `{"apiKey":"${keySentinel}"}`,
    );
    const readers = observeBody(input);

    const response = await DELETE(input);

    expect(requireUser).toHaveBeenCalledExactlyOnceWith(input);
    expect(response).toBe(denied);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toStrictEqual({ error: 'unauthenticated' });
    expect(providerSettingsForUser).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
    expectBodyUnread(input, readers);
  });

  it.each([true, false])(
    'clears twice with empty 204 responses and then reads null (available=%s)',
    async (available) => {
      compose(available);
      let current: ProviderSettingsView | null = keyedView;
      get.mockImplementation(() => Promise.resolve(current));
      clear.mockImplementation(() => {
        current = null;
        return Promise.resolve();
      });

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const input = jsonDelete(`{"apiKey":"${keySentinel}","malformed":`);
        const readers = observeBody(input);
        const response = await DELETE(input);
        expect(response.status).toBe(204);
        expect(await response.text()).toBe('');
        expect(response.headers.get('set-cookie')).toBeNull();
        expectBodyUnread(input, readers);
      }

      const response = await GET(request('GET'));
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toStrictEqual({ available, settings: null });
      expect(clear).toHaveBeenCalledTimes(2);
      expect(get).toHaveBeenCalledExactlyOnceWith();
      expect(providerSettingsForUser).toHaveBeenCalledTimes(3);
      expect(providerSettingsForUser).toHaveBeenNthCalledWith(1, 'provider-owner');
      expect(providerSettingsForUser).toHaveBeenNthCalledWith(2, 'provider-owner');
      expect(providerSettingsForUser).toHaveBeenNthCalledWith(3, 'provider-owner');
      expectNoOtherProviderOperations();
      expect(errorLog).not.toHaveBeenCalled();
    },
  );

  it.each(['session', 'composition', 'clear'])(
    'returns a safe internal failure for %s errors without consuming the body',
    async (source) => {
      const failure = new Error(`private database detail ${keySentinel}`);
      if (source === 'session') requireUser.mockRejectedValue(failure);
      if (source === 'composition') {
        providerSettingsForUser.mockImplementation(() => {
          throw failure;
        });
      }
      if (source === 'clear') clear.mockRejectedValue(failure);
      const input = jsonDelete(`{"apiKey":"${keySentinel}"}`);
      const readers = observeBody(input);

      const response = await DELETE(input);

      expect(response.status).toBe(500);
      const text = await response.text();
      expect(text).toBe('{"error":"internal"}');
      expect(text).not.toContain('private database detail');
      expect(text).not.toContain(keySentinel);
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(errorLog).toHaveBeenCalledExactlyOnceWith({
        event: 'settings.provider.delete.failed',
        errorName: 'Error',
      });
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain(keySentinel);
      if (source === 'session') expect(providerSettingsForUser).not.toHaveBeenCalled();
      if (source !== 'clear') expect(clear).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
      expectNoOtherProviderOperations();
      expectBodyUnread(input, readers);
    },
  );
});
