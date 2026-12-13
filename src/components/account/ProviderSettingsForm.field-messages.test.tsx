import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { heldResult } from '../../../tests/support/map-library';
import { ProviderSettingsForm } from './ProviderSettingsForm';

// Design D14 and spec provider-settings "Settings page": the required marks, and where each
// message shows. A message raised before sending sits in its field's row and is appended to that
// input's description; a message from the server or a connection test sits under the form and is
// referenced by no input.

failOnConsoleNoise();
afterEach(() => {
  vi.unstubAllGlobals();
});

const BASE_URL_ERROR =
  'Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment';
const KEY_REQUIRED = 'Anthropic 原生协议需要填写 API Key';
const INPUT_ERROR = '填写的内容不符合要求，请检查后重试';
const CONTEXT = '上下文长度（tokens）';
const LABELS = ['Base URL', 'API Key', '模型', CONTEXT] as const;
const STORED = {
  protocol: 'openai-compatible',
  baseUrl: 'https://stored.example.test/v1',
  model: 'stored-model',
  hasKey: true,
  contextTokens: null,
} as const;
const ANTHROPIC_STORED = { ...STORED, protocol: 'anthropic' } as const;

async function ready(settings: object | null = null) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  fetch.mockResolvedValueOnce(Response.json({ available: true, settings }));
  vi.stubGlobal('fetch', fetch);
  render(<ProviderSettingsForm />);
  await waitFor(() => {
    expect(button('清除配置').disabled).toBe(false);
  });
  return fetch;
}

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function input(label: (typeof LABELS)[number]) {
  return screen.getByLabelText<HTMLInputElement>(label);
}

function type(label: (typeof LABELS)[number], value: string) {
  fireEvent.change(input(label), { target: { value } });
}

function anthropic() {
  fireEvent.click(screen.getByRole('radio', { name: 'Anthropic 原生' }));
}

function row(label: (typeof LABELS)[number]) {
  const parent = input(label).parentElement;
  if (!parent) throw new Error(`${label} has no row`);
  return parent;
}

function expectBeside(label: (typeof LABELS)[number], text: string, hint?: string) {
  const alert = screen.getByRole('alert');
  expect(alert.textContent).toBe(text);
  expect(within(row(label)).getByRole('alert')).toBe(alert);
  const ids = [hint, alert.id].filter(Boolean).join(' ');
  expect(alert.id).not.toBe('');
  expect(input(label).getAttribute('aria-describedby')).toBe(ids);
}

function expectUnderForm(role: 'alert' | 'status', text: string) {
  const message = screen.getByRole(role);
  expect(message.textContent).toBe(text);
  expect(message.parentElement).toBe(screen.getByRole('form', { name: '模型设置' }));
  expect(message.id).toBe('');
  expect(input('Base URL').getAttribute('aria-describedby')).toBe('provider-base-url-hint');
  expect(input('API Key').hasAttribute('aria-describedby')).toBe(false);
  expect(input('模型').hasAttribute('aria-describedby')).toBe(false);
  expect(input(CONTEXT).getAttribute('aria-describedby')).toBe('provider-context-tokens-hint');
}

function marked(label: (typeof LABELS)[number]) {
  const required = input(label).getAttribute('aria-required');
  const mark = within(row(label)).queryByText('*');
  expect(mark?.getAttribute('aria-hidden') ?? null).toBe(required === null ? null : 'true');
  return required;
}

describe('required marks', () => {
  it('marks Base URL and 模型 always and API Key only under Anthropic 原生', async () => {
    await ready();
    expect(LABELS.map(marked)).toEqual(['true', null, 'true', null]);
    anthropic();
    expect(LABELS.map(marked)).toEqual(['true', 'true', 'true', null]);
    fireEvent.click(screen.getByRole('radio', { name: 'OpenAI 兼容' }));
    expect(LABELS.map(marked)).toEqual(['true', null, 'true', null]);
  });

  it('keeps each accessible name to the label text, the label above its input, no native required', async () => {
    await ready();
    for (const name of ['Base URL', '模型', CONTEXT])
      expect(screen.getByRole('textbox', { name }).hasAttribute('required')).toBe(false);
    for (const label of LABELS) {
      const element = screen.getByText(label, { selector: 'label' });
      expect(element.textContent).toBe(label);
      expect(element.compareDocumentPosition(input(label))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
    anthropic();
    expect(input('API Key').hasAttribute('required')).toBe(false);
    expect(input('API Key').getAttribute('aria-required')).toBe('true');
  });
});

describe.each(['测试连接', '保存'] as const)('a check before sending, by %s', (action) => {
  it('shows the Base URL rule beside an empty Base URL and sends nothing', async () => {
    const fetch = await ready();
    type('模型', 'm');
    fireEvent.click(button(action));
    expectBeside('Base URL', BASE_URL_ERROR, 'provider-base-url-hint');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('shows the key requirement beside API Key', async () => {
    const fetch = await ready(ANTHROPIC_STORED);
    type('Base URL', 'https://changed.example.test/v1');
    fireEvent.click(button(action));
    expectBeside('API Key', KEY_REQUIRED);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('shows a context length that is not a number beside 上下文长度', async () => {
    const fetch = await ready(STORED);
    type(CONTEXT, 'abc');
    fireEvent.click(button(action));
    expectBeside(CONTEXT, INPUT_ERROR, 'provider-context-tokens-hint');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('shows only the first failing check, and the next submit moves to the next one', async () => {
    const fetch = await ready();
    type(CONTEXT, 'abc');
    fireEvent.click(button(action));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expectBeside('Base URL', BASE_URL_ERROR, 'provider-base-url-hint');
    type('Base URL', 'https://valid.example.test/v1');
    fireEvent.click(button(action));
    expect(screen.queryByText(BASE_URL_ERROR)).toBeNull();
    expectBeside(CONTEXT, INPUT_ERROR, 'provider-context-tokens-hint');
    expect(input('Base URL').getAttribute('aria-describedby')).toBe('provider-base-url-hint');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('clears the field message when the next submit is sent', async () => {
    const fetch = await ready(STORED);
    type(CONTEXT, 'abc');
    fireEvent.click(button(action));
    expectBeside(CONTEXT, INPUT_ERROR, 'provider-context-tokens-hint');
    type(CONTEXT, '');
    fetch.mockReturnValueOnce(heldResult<Response>().promise);
    fireEvent.click(button(action));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(input(CONTEXT).getAttribute('aria-describedby')).toBe('provider-context-tokens-hint');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('replaces a message under the form with the field message', async () => {
    const fetch = await ready(STORED);
    fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    fireEvent.click(button(action));
    await waitFor(() => {
      expectUnderForm('alert', '操作失败，请稍后重试');
    });
    await waitFor(() => {
      expect(button(action).disabled).toBe(false);
    });
    type(CONTEXT, 'abc');
    fireEvent.click(button(action));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expectBeside(CONTEXT, INPUT_ERROR, 'provider-context-tokens-hint');
  });
});

it('checks API Key before the context length', async () => {
  const fetch = await ready(ANTHROPIC_STORED);
  type('Base URL', 'https://changed.example.test/v1');
  type(CONTEXT, 'abc');
  fireEvent.click(button('保存'));
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expectBeside('API Key', KEY_REQUIRED);
  expect(fetch).toHaveBeenCalledOnce();
});

it.each([
  ['测试连接', 401, '登录已过期，请在新标签页重新登录后继续编辑'],
  ['保存', 413, INPUT_ERROR],
  ['测试连接', 'unavailable-key', '已保存的 Key 无法使用，请重新填写 API Key'],
  ['保存', 'network', '操作失败，请稍后重试'],
] as const)('shows the %s failure %s under the form', async (action, outcome, text) => {
  const fetch = await ready(STORED);
  if (outcome === 'network') fetch.mockRejectedValueOnce(new TypeError('offline'));
  else if (outcome === 'unavailable-key')
    fetch.mockResolvedValueOnce(
      Response.json({ error: 'provider-settings-unavailable' }, { status: 503 }),
    );
  else fetch.mockResolvedValueOnce(new Response(null, { status: outcome }));
  fireEvent.click(button(action));
  await waitFor(() => {
    expectUnderForm('alert', text);
  });
});

it('shows a failed connection test result under the form', async () => {
  const fetch = await ready(STORED);
  fetch.mockResolvedValueOnce(Response.json({ result: 'unreachable' }));
  fireEvent.click(button('测试连接'));
  await waitFor(() => {
    expectUnderForm('status', '无法连接，请检查 Base URL');
  });
});

describe.each(['测试连接', '保存'] as const)('an answer to %s', (action) => {
  it('shows the key requirement from a 400 under the form', async () => {
    const fetch = await ready(ANTHROPIC_STORED);
    fetch.mockResolvedValueOnce(new Response(null, { status: 400 }));
    fireEvent.click(button(action));
    await waitFor(() => {
      expectUnderForm('alert', KEY_REQUIRED);
    });
  });

  it('shows the input message from a 400 under the form', async () => {
    const fetch = await ready(STORED);
    type(CONTEXT, '999');
    fetch.mockResolvedValueOnce(new Response(null, { status: 400 }));
    fireEvent.click(button(action));
    await waitFor(() => {
      expectUnderForm('alert', INPUT_ERROR);
    });
  });
});

it('shows a test result and the save confirmation under the form', async () => {
  const fetch = await ready(STORED);
  fetch.mockResolvedValueOnce(Response.json({ result: 'ok' }));
  fireEvent.click(button('测试连接'));
  await waitFor(() => {
    expectUnderForm('status', '连接成功');
  });
  fetch.mockResolvedValueOnce(Response.json({ available: true, settings: STORED }));
  fireEvent.click(button('保存'));
  await waitFor(() => {
    expectUnderForm('status', '已保存');
  });
});

it('clears a field message on 清除配置', async () => {
  const fetch = await ready(STORED);
  type(CONTEXT, 'abc');
  fireEvent.click(button('保存'));
  expectBeside(CONTEXT, INPUT_ERROR, 'provider-context-tokens-hint');
  fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
  fireEvent.click(button('清除配置'));
  fireEvent.click(button('清除'));
  await waitFor(() => {
    expectUnderForm('status', '已清除，将使用平台默认模型');
  });
  expect(screen.queryByRole('alert')).toBeNull();
});
