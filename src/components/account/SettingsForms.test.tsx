import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { heldResult } from '../../../tests/support/map-library';
import { SettingsForms } from './SettingsForms';

failOnConsoleNoise();
afterEach(() => {
  document.cookie = 'mindsprout_session_binding=; Max-Age=0; Path=/';
  vi.unstubAllGlobals();
});

const SUCCESS = '密码已修改，其它设备已退出登录';
const EXPIRED = '登录已过期，请在新标签页重新登录后继续编辑';
const FAILURE = '修改失败，请重试';
const BINDING = 'x-mindsprout-session-binding';

async function settings(binding?: string) {
  if (binding) document.cookie = 'mindsprout_session_binding=' + binding + '; Path=/';
  const fetch = vi.fn<typeof globalThis.fetch>();
  fetch.mockResolvedValueOnce(Response.json({ available: false, settings: null }));
  vi.stubGlobal('fetch', fetch);
  render(<SettingsForms />, { reactStrictMode: true });
  const provider = screen.getByRole('form', { name: '模型设置' });
  await waitFor(() => {
    expect(
      within(provider).getByRole<HTMLButtonElement>('button', { name: '清除配置' }).disabled,
    ).toBe(false);
  });
  expect(within(provider).getByRole<HTMLButtonElement>('button', { name: '保存' }).disabled).toBe(
    true,
  );
  const form = screen.getByRole('form', { name: '修改密码' });
  const section = within(form);
  const current = section.getByLabelText<HTMLInputElement>('当前密码');
  const next = section.getByLabelText<HTMLInputElement>('新密码');
  const button = section.getByRole<HTMLButtonElement>('button', { name: '修改密码' });
  fetch.mockClear();
  function submit(password = '😀😀😀', original = '旧') {
    fireEvent.change(current, { target: { value: original } });
    fireEvent.change(next, { target: { value: password } });
    fireEvent.click(button);
  }
  async function feedback(text: string, field?: HTMLInputElement) {
    const message = await section.findByText(text);
    expect(form.querySelectorAll('[role="alert"], [role="status"]')).toHaveLength(1);
    expect(message.getAttribute('role')).toBe(text === SUCCESS ? 'status' : 'alert');
    expect(message.parentElement).toBe(field ? field.parentElement : form);
    if (field) {
      expect(message.id).not.toBe('');
      expect(field.getAttribute('aria-describedby')).toBe(message.id);
      expect(field.getAttribute('aria-invalid')).toBe('true');
    }
    expect(within(provider).queryByText(text)).toBeNull();
    expect(button.disabled).toBe(false);
  }
  return { fetch, provider, form, current, next, button, submit, feedback };
}

it('keeps two password fields and one action below an unavailable provider form', async () => {
  const { provider, form, current, next, button, fetch, submit, feedback } =
    await settings('first');
  expect(provider.nextElementSibling).toBe(form);
  expect(form.querySelector('h2')?.textContent).toBe('修改密码');
  expect(Array.from(form.querySelectorAll('input'))).toEqual([current, next]);
  expect([current.type, next.type]).toEqual(['password', 'password']);
  expect(Array.from(form.querySelectorAll('button'))).toEqual([button]);
  for (const value of ['', '😀😀x']) {
    submit(value);
    await feedback('密码至少 6 位', next);
    expect([current.value, next.value]).toEqual(['旧', value]);
    expect(fetch).not.toHaveBeenCalled();
  }
  fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));
  submit();
  await feedback('当前密码不正确', current);
  expect([current.value, next.value]).toEqual(['旧', '😀😀😀']);
  expect(next.hasAttribute('aria-invalid')).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0] ?? [];
  if (typeof init?.body !== 'string') throw new Error('Expected a JSON request body');
  expect(url).toBe('/api/auth/password');
  expect(init.method).toBe('POST');
  expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  expect(new Headers(init.headers).get(BINDING)).toBe('first');
  expect(JSON.parse(init.body)).toStrictEqual({
    currentPassword: '旧',
    newPassword: '😀😀😀',
  });
  const held = heldResult<Response>();
  fetch.mockReturnValueOnce(held.promise);
  submit(undefined, '修正');
  expect(form.querySelector('[role="alert"]')).toBeNull();
  expect(current.disabled && next.disabled && button.disabled).toBe(true);
  fireEvent.submit(form);
  expect(fetch).toHaveBeenCalledTimes(2);
  await act(async () => {
    held.resolve(new Response(null, { status: 204 }));
    await held.promise;
  });
  await feedback(SUCCESS);
  expect([current.value, next.value]).toEqual(['', '']);
  fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
  submit();
  await feedback(FAILURE);
  expect([current.value, next.value]).toEqual(['旧', '😀😀😀']);
});

it.each(['first', undefined])(
  'keeps the mounted binding %s on a switch and stays on the page',
  async (initial) => {
    const { fetch, current, next, submit, feedback } = await settings(initial);
    const href = location.href;
    document.cookie = 'mindsprout_session_binding=second; Path=/';
    fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
    submit();
    await feedback(EXPIRED);
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get(BINDING)).toBe(initial ?? '');
    expect([current.value, next.value]).toEqual(['旧', '😀😀😀']);
    expect(location.href).toBe(href);
  },
);

it.each([400, 500, 200, 'network'])(
  'keeps both fields and reports %s under the form',
  async (result) => {
    const { fetch, current, next, submit, feedback } = await settings();
    if (typeof result === 'number')
      fetch.mockResolvedValueOnce(new Response(null, { status: result }));
    else fetch.mockRejectedValueOnce(new Error('offline'));
    submit('a'.repeat(256), '');
    await feedback(FAILURE);
    expect([current.value, next.value]).toEqual(['', 'a'.repeat(256)]);
  },
);
