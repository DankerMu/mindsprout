import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { ProviderSettingsForm } from './ProviderSettingsForm';

// Design D14 and spec provider-settings "Settings page": 清除配置 asks through the shared
// confirmation dialog before anything is sent; 取消 and Escape send nothing and change nothing.

failOnConsoleNoise();
afterEach(() => {
  vi.unstubAllGlobals();
});

const STORED = {
  protocol: 'anthropic',
  baseUrl: 'https://stored.example.test/v1',
  model: 'stored-model',
  hasKey: true,
  contextTokens: 128000,
} as const;
const LABELS = ['Base URL', 'API Key', '模型', '上下文长度（tokens）'];
const clear = () => screen.getByRole<HTMLButtonElement>('button', { name: '清除配置' });

async function openConfirmation() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  fetch.mockResolvedValueOnce(Response.json({ available: true, settings: STORED }));
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  render(<ProviderSettingsForm />);
  await waitFor(() => {
    expect(clear().disabled).toBe(false);
  });
  await user.click(clear());
  screen.getByRole('alertdialog', {
    name: '确定清除模型配置吗？已保存的 Key 会被删除，之后使用平台默认模型',
  });
  return { fetch, user };
}

async function expectClosedWithStoredValues() {
  await waitFor(() => {
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  expect(LABELS.map((label) => screen.getByLabelText<HTMLInputElement>(label).value)).toEqual([
    STORED.baseUrl,
    '',
    STORED.model,
    '128000',
  ]);
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Anthropic 原生' }).checked).toBe(
    true,
  );
  expect(screen.getByText('当前使用：自定义模型')).toBeTruthy();
}

it.each([
  ['取消', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByText('取消'))],
  ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
])('%s sends nothing, keeps the values and returns focus', async (_name, cancel) => {
  const { fetch, user } = await openConfirmation();
  await cancel(user);
  await expectClosedWithStoredValues();
  expect(document.activeElement).toBe(clear());
  expect(fetch).toHaveBeenCalledOnce();
  expect(screen.queryByRole('status')).toBeNull();
});

it.each([
  [500, '操作失败，请稍后重试'],
  [401, '登录已过期，请在新标签页重新登录后继续编辑'],
])('a %s Clear after 清除 shows its message under the form', async (status, text) => {
  const { fetch, user } = await openConfirmation();
  fetch.mockResolvedValueOnce(new Response(null, { status }));
  await user.click(screen.getByRole('button', { name: '清除' }));
  await waitFor(() => {
    expect(screen.getByRole('alert').textContent).toBe(text);
  });
  await expectClosedWithStoredValues();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.lastCall?.[1]?.method).toBe('DELETE');
});
