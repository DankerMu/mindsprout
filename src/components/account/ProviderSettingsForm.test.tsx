import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { heldResult } from '../../../tests/support/map-library';
import { ProviderSettingsForm } from './ProviderSettingsForm';

failOnConsoleNoise();
beforeEach(() => {
  setBinding(ALICE_BINDING);
});
afterEach(() => {
  clearBinding();
  vi.unstubAllGlobals();
});

const SETTINGS_URL = '/api/settings/provider';
const TEST_URL = '/api/settings/provider/test';
const SESSION_BINDING_COOKIE = 'mindsprout_session_binding';
const SESSION_BINDING_HEADER = 'x-mindsprout-session-binding';
const ALICE_BINDING = 'QWxpY2U';
const BOB_BINDING = 'Qm9i';

function setBinding(value: string) {
  document.cookie = `${SESSION_BINDING_COOKIE}=${value}; Path=/`;
}

function clearBinding() {
  document.cookie = `${SESSION_BINDING_COOKIE}=; Path=/; Max-Age=0`;
}

function expectedHeaders(binding: string, json = false) {
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    [SESSION_BINDING_HEADER]: binding,
  };
}

const INPUT_ERROR = '填写的内容不符合要求，请检查后重试';
const BASE_URL_ERROR =
  'Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment';
const SESSION_ERROR = '登录已过期，请在新标签页重新登录后继续编辑';
const GENERIC_ERROR = '操作失败，请稍后重试';
const UNAVAILABLE_ERROR = '服务器未配置加密密钥，暂时无法使用自定义模型';
const KEEP_KEY = '已设置，留空保持不变';
const CONTEXT = '上下文长度（tokens）';
interface EnteredValues {
  protocol: 'openai-compatible' | 'anthropic';
  baseUrl: string;
  model: string;
  apiKey: string;
  contextTokens?: string;
}
type ShownValues = Omit<EnteredValues, 'apiKey' | 'contextTokens'> & {
  contextTokens?: string | number | null;
};
const RAW_INPUT = {
  protocol: 'anthropic',
  baseUrl: 'HTTPS://Raw.Example.TEST:443/a/../v1',
  model: ' raw-model ',
  apiKey: ' raw-key ',
} as const;
const EDITED_INPUT = {
  protocol: 'openai-compatible',
  baseUrl: 'https://edited.example.test/v1',
  model: ' edited-model ',
  apiKey: ' edited-key ',
} as const;

interface StoredSettings {
  protocol: 'openai-compatible' | 'anthropic';
  baseUrl: string;
  model: string;
  hasKey: boolean;
  contextTokens: number | null;
}

const STORED: StoredSettings = {
  protocol: 'openai-compatible',
  baseUrl: 'https://stored.example.test/v1',
  model: 'stored-model',
  hasKey: true,
  contextTokens: null,
};

type FetchMock = Mock<typeof globalThis.fetch>;
type Action = 'load' | 'test' | 'save' | 'clear';
type Outcome =
  | number
  | 'network'
  | 'malformed'
  | 'malformed503'
  | { status: number; error: string }
  | { success: unknown };

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function input(label: string) {
  return screen.getByLabelText<HTMLInputElement>(label);
}

function setup(configure: (fetch: FetchMock) => void, reactStrictMode = false) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  configure(fetch);
  return { fetch, ...render(<ProviderSettingsForm />, { reactStrictMode }) };
}

async function ready(settings: StoredSettings | null = null, available = true) {
  const result = setup((fetch) => {
    fetch.mockResolvedValueOnce(Response.json({ available, settings }));
  });
  await waitFor(() => {
    expect(button('清除配置').disabled).toBe(false);
  });
  return result;
}

function edit(values: EnteredValues) {
  if (values.protocol === 'anthropic')
    fireEvent.click(screen.getByRole('radio', { name: 'Anthropic 原生' }));
  fireEvent.change(input('Base URL'), { target: { value: values.baseUrl } });
  fireEvent.change(input('API Key'), { target: { value: values.apiKey } });
  fireEvent.change(input('模型'), { target: { value: values.model } });
  if (values.contextTokens !== undefined)
    fireEvent.change(input(CONTEXT), { target: { value: values.contextTokens } });
}

function expectValues(values: ShownValues | null) {
  expect(input('Base URL').value).toBe(values?.baseUrl ?? '');
  expect(input('模型').value).toBe(values?.model ?? '');
  expect(input(CONTEXT).value).toBe(String(values?.contextTokens ?? ''));
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'OpenAI 兼容' }).checked).toBe(
    values?.protocol !== 'anthropic',
  );
}

function expectSource(custom: boolean) {
  expect(screen.getByText(custom ? '当前使用：自定义模型' : '当前使用：平台默认模型')).toBeTruthy();
}

function mockOutcome(fetch: FetchMock, outcome: Outcome) {
  if (outcome === 'network') fetch.mockRejectedValueOnce(new TypeError('offline'));
  else if (outcome === 'malformed' || outcome === 'malformed503')
    fetch.mockResolvedValueOnce(
      new Response('not JSON', { status: outcome === 'malformed503' ? 503 : 200 }),
    );
  else if (typeof outcome === 'number')
    fetch.mockResolvedValueOnce(new Response(null, { status: outcome }));
  else if ('success' in outcome) fetch.mockResolvedValueOnce(Response.json(outcome.success));
  else
    fetch.mockResolvedValueOnce(
      Response.json({ error: outcome.error }, { status: outcome.status }),
    );
}

// 清除配置 asks first (spec provider-settings "Settings page"); Clear is confirmed with 清除.
function trigger(action: Exclude<Action, 'load'>) {
  fireEvent.click(button({ test: '测试连接', save: '保存', clear: '清除配置' }[action]));
  if (action === 'clear') fireEvent.click(button('清除'));
}

const BINDING_SCENARIOS = [
  { name: 'present mount cookie', initial: ALICE_BINDING, changed: null, expected: ALICE_BINDING },
  { name: 'absent mount cookie', initial: null, changed: null, expected: '' },
  {
    name: 'original mount cookie after a later cookie change',
    initial: ALICE_BINDING,
    changed: BOB_BINDING,
    expected: ALICE_BINDING,
  },
] as const;

async function expectMutationBinding(
  action: Exclude<Action, 'load'>,
  scenario: (typeof BINDING_SCENARIOS)[number],
) {
  if (scenario.initial === null) clearBinding();
  else setBinding(scenario.initial);
  const { fetch } = await ready(action === 'clear' ? STORED : null);
  if (scenario.changed !== null) setBinding(scenario.changed);
  if (action !== 'clear') edit(EDITED_INPUT);
  const response =
    action === 'test'
      ? Response.json({ result: 'ok' })
      : action === 'save'
        ? Response.json({ available: true, settings: STORED })
        : new Response(null, { status: 204 });
  fetch.mockResolvedValueOnce(response);
  trigger(action);
  await screen.findByText(
    { test: '连接成功', save: '已保存', clear: '已清除，将使用平台默认模型' }[action],
  );
  expect(fetch).toHaveBeenNthCalledWith(2, action === 'test' ? TEST_URL : SETTINGS_URL, {
    method: { test: 'POST', save: 'PUT', clear: 'DELETE' }[action],
    headers: expectedHeaders(scenario.expected, true),
    body: action === 'clear' ? '{}' : JSON.stringify(EDITED_INPUT),
  });
}

async function expectFailure(action: Action, outcome: Outcome, text: string) {
  const href = window.location.href;
  let fetch: FetchMock;
  if (action === 'load')
    ({ fetch } = setup((mock) => {
      mockOutcome(mock, outcome);
    }));
  else {
    ({ fetch } = await ready(STORED));
    edit(EDITED_INPUT);
    mockOutcome(fetch, outcome);
    trigger(action);
  }
  await waitFor(() => {
    expect(screen.getByRole('alert').textContent).toBe(text);
  });
  await waitFor(() => {
    expect(button('清除配置').disabled).toBe(false);
  });
  expect(window.location.href).toBe(href);
  expect(fetch).toHaveBeenCalledTimes(action === 'load' ? 1 : 2);
  if (action === 'load') {
    expectValues(null);
    expect(input('API Key').value).toBe('');
    expectSource(false);
  } else {
    expectValues(EDITED_INPUT);
    expect(input('API Key').value).toBe(EDITED_INPUT.apiKey);
    expectSource(true);
  }
}

it('defaults to the OpenAI-compatible protocol', () => {
  const pending = heldResult<Response>();
  const { fetch } = setup((mock) => mock.mockReturnValue(pending.promise));
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'OpenAI 兼容' }).checked).toBe(true);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(SETTINGS_URL, {
    headers: expectedHeaders(ALICE_BINDING),
  });
});

it('loads once with an empty session binding when the cookie is absent in StrictMode', async () => {
  clearBinding();
  const pending = heldResult<Response>();
  const { fetch } = setup((mock) => mock.mockReturnValueOnce(pending.promise), true);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(SETTINGS_URL, {
    headers: expectedHeaders(''),
  });
  await act(async () => {
    pending.resolve(Response.json({ available: true, settings: null }));
    await pending.promise;
  });
  await waitFor(() => {
    expect(button('清除配置').disabled).toBe(false);
  });
  expect(fetch).toHaveBeenCalledOnce();
});

it('shows empty defaults, all labels, the Ollama hint and platform source', async () => {
  await ready();
  expectValues(null);
  expect(input('API Key').value).toBe('');
  expect(input('API Key').type).toBe('password');
  expectSource(false);
  expect(
    screen.getByText(
      'Ollama：填写部署服务器能访问到的地址（如 http://<主机>:11434/v1），Key 可留空；需要支持工具调用的模型',
    ),
  ).toBeTruthy();
  const context = screen.getByRole<HTMLInputElement>('textbox', {
    name: CONTEXT,
    description: '填写模型的真实上下文上限；留空则按 500000 计算',
  });
  expect([context.type, context.inputMode]).toEqual(['text', 'numeric']);
  expect(screen.getByRole('radio', { name: 'Anthropic 原生' })).toBeTruthy();
  expect(screen.getByRole('form', { name: '模型设置' })).toBeTruthy();
});

it('loads once in StrictMode and parses the shared response once', async () => {
  const pending = heldResult<Response>();
  const { fetch } = setup((mock) => mock.mockReturnValueOnce(pending.promise), true);
  const response = Response.json({
    available: true,
    settings: { ...STORED, contextTokens: 128000 },
  });
  const json = vi.spyOn(response, 'json');
  expect(fetch).toHaveBeenCalledExactlyOnceWith(SETTINGS_URL, {
    headers: expectedHeaders(ALICE_BINDING),
  });
  await act(async () => {
    pending.resolve(response);
    await pending.promise;
  });
  await waitFor(() => {
    expect(input('Base URL').value).toBe(STORED.baseUrl);
  });
  expect(input(CONTEXT).value).toBe('128000');
  expect(json).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledOnce();
  expectSource(true);
});

it('cancels the initial load state commit on unmount', async () => {
  const pending = heldResult<Response>();
  const { fetch, unmount } = setup((mock) => mock.mockReturnValueOnce(pending.promise));
  unmount();
  await act(async () => {
    pending.resolve(Response.json({ available: true, settings: STORED }));
    await pending.promise;
  });
  expect(document.body.textContent).toBe('');
  expect(fetch).toHaveBeenCalledOnce();
});

it('derives the stored-key placeholder from exact protocol and base URL equality', async () => {
  await ready(STORED);
  expect(input('API Key').value).toBe('');
  expect(input('API Key').placeholder).toBe(KEEP_KEY);
  fireEvent.change(input('模型'), { target: { value: 'another-model' } });
  expect(input('API Key').placeholder).toBe(KEEP_KEY);
  fireEvent.change(input('Base URL'), { target: { value: `${STORED.baseUrl} ` } });
  expect(input('API Key').placeholder).toBe('');
  fireEvent.change(input('Base URL'), { target: { value: STORED.baseUrl } });
  expect(input('API Key').placeholder).toBe(KEEP_KEY);
  fireEvent.click(screen.getByRole('radio', { name: 'Anthropic 原生' }));
  expect(input('API Key').placeholder).toBe('');
  fireEvent.click(screen.getByRole('radio', { name: 'OpenAI 兼容' }));
  expect(input('API Key').placeholder).toBe(KEEP_KEY);
});

it('does not offer to keep a key when the stored view has no key', async () => {
  await ready({ ...STORED, hasKey: false });
  expect(input('API Key').value).toBe('');
  expect(input('API Key').placeholder).toBe('');
});

it.each(['test', 'save'] as const)(
  'rejects an Anthropic endpoint change with an empty key before %s',
  async (action) => {
    const anthropic = { ...STORED, protocol: 'anthropic' } as const;
    const { fetch } = await ready(anthropic);
    fireEvent.change(input('Base URL'), { target: { value: 'https://changed.example.test' } });
    trigger(action);
    expect(screen.getByRole('alert').textContent).toBe('Anthropic 原生协议需要填写 API Key');
    expect(fetch).toHaveBeenCalledExactlyOnceWith(SETTINGS_URL, {
      headers: expectedHeaders(ALICE_BINDING),
    });
    expect(input('Base URL').value).toBe('https://changed.example.test');
    expect(input('API Key').value).toBe('');
    expectSource(true);
  },
);

describe.each(['test', 'save'] as const)('%s raw Base URL validation', (action) => {
  it.each([
    ['trailing space', 'https://x/v1 '],
    ['leading space', ' https://x/v1'],
    ['query', 'https://x/v1?a=1'],
    ['fragment', 'https://x/v1#f'],
    ['embedded control character', 'https://x/v1/\u0000tail'],
    ['scheme-less URL', 'localhost:11434/v1'],
    ['unparseable URL', 'http://localhost:99999/v1'],
    ['2049-code-unit URL', 'https://x/'.padEnd(2049, 'a')],
  ])('rejects %s without a mutation request', async (_name, baseUrl) => {
    const { fetch } = await ready(STORED);
    const values = { ...EDITED_INPUT, baseUrl };
    edit(values);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(SETTINGS_URL, {
      headers: expectedHeaders(ALICE_BINDING),
    });
    fetch.mockClear();

    trigger(action);

    expect(screen.getByRole('alert').textContent).toBe(BASE_URL_ERROR);
    expect(fetch).not.toHaveBeenCalled();
    expectValues(values);
    expect(input('API Key').value).toBe(values.apiKey);
    expectSource(true);
    expect(button('清除配置').disabled).toBe(false);
  });
});

it.each(BINDING_SCENARIOS)('Test sends the $name', async (scenario) => {
  await expectMutationBinding('test', scenario);
});

it('allows an Anthropic test to keep a same-endpoint stored key', async () => {
  const anthropic = { ...STORED, protocol: 'anthropic' } as const;
  const { fetch } = await ready(anthropic);
  fetch.mockResolvedValueOnce(Response.json({ result: 'ok' }));
  trigger('test');
  await screen.findByText('连接成功');
  expect(fetch).toHaveBeenNthCalledWith(2, TEST_URL, {
    method: 'POST',
    headers: expectedHeaders(ALICE_BINDING, true),
    body: '{"protocol":"anthropic","baseUrl":"https://stored.example.test/v1","model":"stored-model","apiKey":""}',
  });
});

const ANTHROPIC_STORED = { ...STORED, protocol: 'anthropic' } as const;
const BLANK_MODEL_ANTHROPIC_STORED = {
  ...ANTHROPIC_STORED,
  model: ' ',
} as const;

async function expectAnthropic400(
  action: 'test' | 'save',
  stored: StoredSettings,
  text: string,
  change?: { label: 'Base URL' | '模型' | typeof CONTEXT; value: string },
) {
  const { fetch } = await ready(stored);
  const expected: ShownValues = { ...stored };
  if (change) {
    fireEvent.change(input(change.label), { target: { value: change.value } });
    const field = { 'Base URL': 'baseUrl', 模型: 'model', [CONTEXT]: 'contextTokens' } as const;
    expected[field[change.label]] = change.value;
  }
  mockOutcome(fetch, 400);
  trigger(action);
  await waitFor(() => {
    expect(screen.getByRole('alert').textContent).toBe(text);
  });
  await waitFor(() => {
    expect(button('清除配置').disabled).toBe(false);
  });
  expectValues(expected);
  expect(input('API Key').value).toBe('');
  expectSource(true);
  expect(fetch).toHaveBeenCalledTimes(2);
}

describe.each(['test', 'save'] as const)('%s Anthropic 400 handling', (action) => {
  it('shows key-required for a stale stored key after a 400', async () => {
    await expectAnthropic400(action, ANTHROPIC_STORED, 'Anthropic 原生协议需要填写 API Key');
  });

  it('shows key-required for a stale stored key with a valid context length', async () => {
    const change = { label: CONTEXT, value: '128000' } as const;
    await expectAnthropic400(
      action,
      ANTHROPIC_STORED,
      'Anthropic 原生协议需要填写 API Key',
      change,
    );
  });

  it.each([
    ['blank model', ANTHROPIC_STORED, { label: '模型', value: '' }],
    ['stored blank model', BLANK_MODEL_ANTHROPIC_STORED, undefined],
    ['out-of-range context length', ANTHROPIC_STORED, { label: CONTEXT, value: '999' }],
  ] as const)(
    'keeps generic input for schema-invalid blank-key %s after a 400',
    async (_description, stored, change) => {
      await expectAnthropic400(action, stored, INPUT_ERROR, change);
    },
  );
});

it.each([
  [{ result: 'ok' }, '连接成功'],
  [{ result: 'auth-failed' }, '认证失败，请检查 API Key'],
  [{ result: 'unreachable' }, '无法连接，请检查 Base URL'],
  [{ result: 'timeout' }, '连接超时（15 秒）'],
  [{ result: 'http-error', status: 418 }, '请求失败（HTTP 418）'],
])('maps Test result %j without changing values or source', async (result, text) => {
  const { fetch } = await ready();
  edit(EDITED_INPUT);
  fetch.mockResolvedValueOnce(Response.json(result));
  trigger('test');
  await waitFor(() => {
    expect(screen.getByRole('status').textContent).toBe(text);
  });
  expect(fetch).toHaveBeenNthCalledWith(2, TEST_URL, {
    method: 'POST',
    headers: expectedHeaders(ALICE_BINDING, true),
    body: JSON.stringify(EDITED_INPUT),
  });
  expectValues(EDITED_INPUT);
  expect(input('API Key').value).toBe(EDITED_INPUT.apiKey);
  expectSource(false);
});

it.each(['__proto__', 'constructor'])(
  'treats malformed Test 200 result %s as a generic failure',
  async (result) => {
    await expectFailure('test', { success: { result } }, GENERIC_ERROR);
  },
);

it.each(BINDING_SCENARIOS)('Save sends the $name', async (scenario) => {
  await expectMutationBinding('save', scenario);
});

it('saves raw JSON, consumes the safe view, clears the key and never pre-fills it on reload', async () => {
  const saved: StoredSettings = {
    protocol: RAW_INPUT.protocol,
    baseUrl: RAW_INPUT.baseUrl,
    model: RAW_INPUT.model,
    hasKey: true,
    contextTokens: null,
  };
  const first = await ready();
  edit(RAW_INPUT);
  first.fetch.mockResolvedValueOnce(Response.json({ available: true, settings: saved }));
  trigger('save');
  await waitFor(() => {
    expect(screen.getByRole('status').textContent).toBe('已保存');
  });
  expect(first.fetch).toHaveBeenNthCalledWith(2, SETTINGS_URL, {
    method: 'PUT',
    headers: expectedHeaders(ALICE_BINDING, true),
    body: JSON.stringify(RAW_INPUT),
  });
  expectValues(saved);
  expect(input('API Key').value).toBe('');
  expect(input('API Key').placeholder).toBe(KEEP_KEY);
  expectSource(true);
  first.unmount();

  await ready(saved);
  expectValues(saved);
  expect(input('API Key').value).toBe('');
  expect(input('API Key').placeholder).toBe(KEEP_KEY);
  expectSource(true);
});

describe.each(['test', 'save'] as const)('%s context length', (action) => {
  const url = action === 'test' ? TEST_URL : SETTINGS_URL;
  const method = action === 'test' ? 'POST' : 'PUT';
  const entered = (contextTokens: string) => ({ ...EDITED_INPUT, contextTokens });
  const body = (contextTokens: string) =>
    `{"protocol":"openai-compatible","baseUrl":"https://edited.example.test/v1","model":" edited-model ","apiKey":" edited-key ","contextTokens":${contextTokens}}`;

  it('sends a finite length last as a JSON number', async () => {
    const { fetch } = await ready(STORED);
    edit(entered('128000.0'));
    const saved = { ...STORED, contextTokens: 128000 };
    fetch.mockResolvedValueOnce(
      Response.json(action === 'test' ? { result: 'ok' } : { available: true, settings: saved }),
    );
    trigger(action);
    await screen.findByText(action === 'test' ? '连接成功' : '已保存');
    const headers = expectedHeaders(ALICE_BINDING, true);
    expect(fetch).toHaveBeenNthCalledWith(2, url, { method, headers, body: body('128000') });
    expect(input(CONTEXT).value).toBe(action === 'test' ? '128000.0' : '128000');
  });

  it('sends an out-of-range length and keeps values after the 400', async () => {
    const { fetch } = await ready(STORED);
    edit(entered('999'));
    mockOutcome(fetch, 400);
    trigger(action);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(INPUT_ERROR);
    });
    const headers = expectedHeaders(ALICE_BINDING, true);
    expect(fetch).toHaveBeenNthCalledWith(2, url, { method, headers, body: body('999') });
    expectValues(entered('999'));
    expect(input('API Key').value).toBe(EDITED_INPUT.apiKey);
    expectSource(true);
  });

  it.each(['abc', '1e400', '12,8000'])('refuses %s without a request', async (text) => {
    const { fetch } = await ready(STORED);
    edit(entered(text));
    trigger(action);
    expect(screen.getByRole('alert').textContent).toBe(INPUT_ERROR);
    expect(fetch).toHaveBeenCalledOnce();
    expectValues(entered(text));
    expect(input('API Key').value).toBe(EDITED_INPUT.apiKey);
    expect(button('清除配置').disabled).toBe(false);
  });
});

it.each(BINDING_SCENARIOS)('Clear sends the $name', async (scenario) => {
  await expectMutationBinding('clear', scenario);
});

it('clears to defaults with JSON and confirms the platform source', async () => {
  const { fetch } = await ready({ ...STORED, contextTokens: 128000 });
  expect(input(CONTEXT).value).toBe('128000');
  fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
  trigger('clear');
  await waitFor(() => {
    expect(screen.getByRole('status').textContent).toBe('已清除，将使用平台默认模型');
  });
  expect(fetch).toHaveBeenNthCalledWith(2, SETTINGS_URL, {
    method: 'DELETE',
    headers: expectedHeaders(ALICE_BINDING, true),
    body: '{}',
  });
  expectValues(null);
  expect(input('API Key').value).toBe('');
  expect(input('API Key').placeholder).toBe('');
  expectSource(false);
  expect(button('保存').disabled).toBe(false);
});

it('leaves only Clear enabled when unavailable and preserves availability after Clear', async () => {
  const { fetch } = await ready(STORED, false);
  expect(screen.getByRole('alert').textContent).toBe(UNAVAILABLE_ERROR);
  for (const label of ['Base URL', 'API Key', '模型', CONTEXT])
    expect(input(label).disabled).toBe(true);
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'OpenAI 兼容' }).disabled).toBe(true);
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Anthropic 原生' }).disabled).toBe(
    true,
  );
  expect(button('测试连接').disabled).toBe(true);
  expect(button('保存').disabled).toBe(true);
  expect(button('清除配置').disabled).toBe(false);
  fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
  trigger('clear');
  await screen.findByText('已清除，将使用平台默认模型');
  expect(screen.getByRole('alert').textContent).toBe(UNAVAILABLE_ERROR);
  expectValues(null);
  expectSource(false);
  expect(button('清除配置').disabled).toBe(false);
  expect(button('保存').disabled).toBe(true);
});

describe.each(['load', 'test', 'save', 'clear'] as const)('%s failure mapping', (action) => {
  it.each([
    [400, INPUT_ERROR],
    [413, INPUT_ERROR],
    [401, SESSION_ERROR],
    [500, GENERIC_ERROR],
    ['network', GENERIC_ERROR],
    ['malformed', GENERIC_ERROR],
    [{ status: 503, error: 'provider-settings-unavailable' }, GENERIC_ERROR],
  ] as const)('%s keeps values and source', async (outcome, text) => {
    await expectFailure(
      action,
      outcome,
      action === 'test' && typeof outcome === 'object'
        ? '已保存的 Key 无法使用，请重新填写 API Key'
        : text,
    );
  });

  it('503 settings-unavailable shows the banner and leaves only Clear enabled', async () => {
    await expectFailure(action, { status: 503, error: 'settings-unavailable' }, UNAVAILABLE_ERROR);
    expect(button('测试连接').disabled).toBe(true);
    expect(button('保存').disabled).toBe(true);
    expect(button('清除配置').disabled).toBe(false);
    expect(input('Base URL').disabled).toBe(true);
    expect(input('API Key').disabled).toBe(true);
    expect(input('模型').disabled).toBe(true);
    expect(input(CONTEXT).disabled).toBe(true);
  });
});

it.each([
  ['load', { success: null }],
  ['load', { success: { available: true, settings: 'invalid' } }],
  ['load', { success: { available: true, settings: { ...STORED, protocol: 'invalid' } } }],
  ['load', { success: { available: true, settings: { ...STORED, contextTokens: '128000' } } }],
  ['load', { success: { available: true, settings: { ...STORED, contextTokens: undefined } } }],
  ['load', { success: { available: 'true', settings: null } }],
  ['save', { success: { available: true, settings: null } }],
  ['test', { success: null }],
  ['test', { success: { result: 'http-error' } }],
  ['test', { success: { result: 42 } }],
  ['test', { success: { result: 'not-a-result' } }],
] as const)(
  'treats a malformed %s success payload as a generic failure',
  async (action, outcome) => {
    await expectFailure(action, outcome, GENERIC_ERROR);
  },
);

it('treats malformed 503 JSON as a generic failure', async () => {
  await expectFailure('test', 'malformed503', GENERIC_ERROR);
});

it('blocks mutations before the initial load finishes', async () => {
  const pending = heldResult<Response>();
  const { fetch } = setup((mock) => mock.mockReturnValueOnce(pending.promise));
  expect(button('测试连接').disabled).toBe(true);
  expect(button('保存').disabled).toBe(true);
  expect(button('清除配置').disabled).toBe(true);
  fireEvent.submit(screen.getByRole('form'));
  expect(fetch).toHaveBeenCalledOnce();
  await act(async () => {
    pending.resolve(Response.json({ available: true, settings: null }));
    await pending.promise;
  });
  await waitFor(() => {
    expect(button('保存').disabled).toBe(false);
  });
});

it.each([
  ['test', '测试连接', Response.json({ result: 'ok' }), '连接成功'],
  ['save', '保存', Response.json({ available: true, settings: STORED }), '已保存'],
  ['clear', '清除', new Response(null, { status: 204 }), '已清除，将使用平台默认模型'],
] as const)(
  'prevents duplicate %s mutations while pending',
  async (action, name, response, text) => {
    const { fetch } = await ready(action === 'clear' ? STORED : null);
    if (action !== 'clear') edit(EDITED_INPUT);
    else fireEvent.click(button('清除配置'));
    const pending = heldResult<Response>();
    fetch.mockReturnValueOnce(pending.promise);
    act(() => {
      button(name).click();
      button(name).click();
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(button('测试连接').disabled).toBe(true);
    expect(button('保存').disabled).toBe(true);
    expect(button('清除配置').disabled).toBe(true);
    await act(async () => {
      pending.resolve(response);
      await pending.promise;
    });
    await screen.findByText(text);
    await waitFor(() => {
      expect(button('清除配置').disabled).toBe(false);
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);

it.each([
  ['test', Response.json({ result: 'ok' })],
  ['save', Response.json({ available: true, settings: STORED })],
  ['clear', new Response(null, { status: 204 })],
] as const)('discards a pending %s success after unmount', async (action, response) => {
  const { fetch, unmount } = await ready(action === 'clear' ? STORED : null);
  if (action !== 'clear') edit(EDITED_INPUT);
  const pending = heldResult<Response>();
  fetch.mockReturnValueOnce(pending.promise);
  trigger(action);
  unmount();
  await act(async () => {
    pending.resolve(response);
    await pending.promise;
  });
  expect(document.body.textContent).toBe('');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('discards a pending mutation rejection after unmount', async () => {
  const { fetch, unmount } = await ready();
  edit(EDITED_INPUT);
  const pending = heldResult<Response>();
  fetch.mockReturnValueOnce(pending.promise);
  trigger('save');
  unmount();
  await act(async () => {
    pending.reject(new TypeError('offline'));
    await Promise.allSettled([pending.promise]);
  });
  expect(document.body.textContent).toBe('');
  expect(fetch).toHaveBeenCalledTimes(2);
});
