import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { heldResult } from '../../../tests/support/map-library';
import { CredentialsForm } from './CredentialsForm';
import { SessionNavigationScope, useSessionNavigation } from './session-navigation';

failOnConsoleNoise();
afterEach(() => vi.unstubAllGlobals());

function setup(
  mode: 'login' | 'register',
  next: string | null = null,
  earlyInput?: { label: string; value: string },
  native = false,
) {
  const router = {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    bfcacheId: 'account-auth',
  };
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  const form = (
    <AppRouterContext value={router}>
      <SessionNavigationScope>
        <CredentialsForm mode={mode} next={next} native={native} />
      </SessionNavigationScope>
    </AppRouterContext>
  );
  if (earlyInput) {
    const container = document.createElement('div');
    container.innerHTML = renderToString(form);
    expect(within(container).getByRole('form').hasAttribute('data-hydrated')).toBe(false);
    within(container).getByLabelText<HTMLInputElement>(earlyInput.label).value = earlyInput.value;
    document.body.append(container);
    render(form, { container, hydrate: true });
    expect(within(container).getByRole('form').getAttribute('data-hydrated')).toBe('true');
    expect(within(container).getByLabelText<HTMLInputElement>(earlyInput.label).value).toBe(
      earlyInput.value,
    );
  } else {
    render(form);
  }
  expect(fetch).not.toHaveBeenCalled();
  const button = screen.getByRole<HTMLButtonElement>('button', {
    name: mode === 'login' ? '登录' : '注册',
  });
  return { fetch, router, button };
}

function fillConfirmation(value: string) {
  fireEvent.change(screen.getByLabelText('确认密码'), { target: { value } });
}

function submit(username = 'alice', password = 'pw-test') {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: password } });
  if (screen.queryByLabelText('确认密码')) fillConfirmation(password);
  fireEvent.click(screen.getByRole('button'));
}

describe('registration password confirmation', () => {
  const short = '密码至少 6 位';
  const mismatch = '两次输入的密码不一致';

  function expectFieldError(label: string, message: string) {
    const input = screen.getByLabelText(label);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(message);
    expect(input.closest('label')?.nextElementSibling).toBe(alert);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(alert.id);
    expect(alert.id).not.toBe('');
  }

  it('checks length first, rechecks confirmation and submits the exact pair of credentials only', async () => {
    const { button, fetch, router } = setup('register', null, undefined, true);
    const username = ' alice ';
    const password = '😀'.repeat(3);
    const primary = screen.getByLabelText('密码');
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: username } });
    fireEvent.change(primary, { target: { value: 'x'.repeat(5) } });
    fillConfirmation(password + ' ');
    fireEvent.click(button);
    expectFieldError('密码', short);
    expect(fetch).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    fireEvent.change(primary, { target: { value: password } });
    fireEvent.click(button);
    expectFieldError('确认密码', mismatch);
    expect(primary.hasAttribute('aria-describedby')).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(new Response(null, { status: 201 }));
    fillConfirmation(password);
    fireEvent.click(button);
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledExactlyOnceWith('/');
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
  });

  it('preserves a confirmation entered before hydration, including after a failed request', async () => {
    const password = 'x'.repeat(256);
    const { button, fetch } = setup('register', null, { label: '确认密码', value: password });
    fetch.mockResolvedValueOnce(new Response(null, { status: 409 }));
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: password } });
    fireEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toBe('用户名已被占用');
    expect(screen.getByLabelText<HTMLInputElement>('确认密码').value).toBe(password);
    fillConfirmation('');
    fireEvent.click(button);
    expectFieldError('确认密码', mismatch);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects an empty pair and keeps confirmation out of native POST data', () => {
    const { button, fetch } = setup('register');
    fireEvent.click(button);
    expectFieldError('密码', short);
    expect(fetch).not.toHaveBeenCalled();
    const confirmation = screen.getByLabelText<HTMLInputElement>('确认密码');
    expect(confirmation.type).toBe('password');
    expect(confirmation.autocomplete).toBe('new-password');
    fillConfirmation('x'.repeat(6));
    expect([...new FormData(screen.getByRole<HTMLFormElement>('form')).keys()]).toEqual([
      'username',
      'password',
    ]);
  });
});

it('signs in without confirmation or a registration length check', async () => {
  const { fetch, router } = setup('login');
  expect(screen.queryByLabelText('确认密码')).toBeNull();
  const password = 'x'.repeat(3);
  fetch.mockResolvedValueOnce(new Response(null, { status: 200 }));
  submit('alice', password);
  await waitFor(() => {
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/');
  });
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password }),
  });
});

describe.each(['login', 'register'] as const)('account-auth: %s', (mode) => {
  const [otherPath, otherLabel] = mode === 'login' ? ['/register', '注册'] : ['/login', '登录'];

  it.each([
    [null, ''],
    ['/maps/abc?x=1&view=tree', '?next=%2Fmaps%2Fabc%3Fx%3D1%26view%3Dtree'],
    ['//evil.example/x', '?next=%2F'],
  ])('keeps the native POST and return link same-site for next %j', (next, query) => {
    setup(mode, next, undefined, true);
    const form = screen.getByRole('form');
    expect(form.getAttribute('method')).toBe('post');
    expect(form.getAttribute('action')).toBe(`/native-auth/${mode}${query}`);
    expect(screen.getByRole('alert').textContent).toBe('请启用 JavaScript 或等待页面加载后重试。');
    expect(screen.getByRole('link', { name: '返回表单' }).getAttribute('href')).toBe(
      `/${mode}${query}`,
    );
  });

  it('replaces the native notice with the hydrated error after a JSON retry', async () => {
    const { fetch, router } = setup(mode, '/maps/abc', undefined, true);
    expect(screen.getByRole('alert').textContent).toBe('请启用 JavaScript 或等待页面加载后重试。');
    fetch.mockResolvedValueOnce(new Response(null, { status: 400 }));
    submit(' Alice ', ' pw-test ');
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('请输入用户名和密码');
    });
    expect(screen.queryByRole('link', { name: '返回表单' })).toBeNull();
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`/api/auth/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"username":" Alice ","password":" pw-test "}',
    });
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    [null, ''],
    ['/maps/abc', '?next=%2Fmaps%2Fabc'],
    ['/maps/abc?label=a%20b&view=tree', '?next=%2Fmaps%2Fabc%3Flabel%3Da%2520b%26view%3Dtree'],
    ['', '?next=%2F'],
    ['//evil.example', '?next=%2F'],
    ['https://evil.example', '?next=%2F'],
    ['/\\evil', '?next=%2F'],
    ['/\n/evil.example/x', '?next=%2F'],
    ['/\r/evil.example/x', '?next=%2F'],
    ['/\t\\evil.example/x', '?next=%2F'],
  ])('links to the other form without submitting when next is %j', (next, query) => {
    const { fetch, router } = setup(mode, next);
    const link = screen.getByRole('link', { name: otherLabel });
    expect(link.getAttribute('href')).toBe(`${otherPath}${query}`);
    expect(fetch).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    ['用户名', ' Alice ', '密码', ' pw-test '],
    ['密码', ' pw-test ', '用户名', ' Alice '],
  ])(
    'retains pre-hydration %s when the other credential changes and submits exact values',
    async (earlyLabel, earlyValue, laterLabel, laterValue) => {
      const { fetch, router, button } = setup(mode, '/maps/abc?x=1', {
        label: earlyLabel,
        value: earlyValue,
      });
      const response = heldResult<Response>();
      fetch.mockReturnValueOnce(response.promise);
      fireEvent.change(screen.getByLabelText(laterLabel), { target: { value: laterValue } });
      expect(screen.getByLabelText<HTMLInputElement>(earlyLabel).value).toBe(earlyValue);
      if (mode === 'register') fillConfirmation(earlyLabel === '密码' ? earlyValue : laterValue);
      fireEvent.click(button);
      expect(fetch).toHaveBeenCalledExactlyOnceWith(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"username":" Alice ","password":" pw-test "}',
      });
      expect(screen.getByLabelText<HTMLInputElement>('用户名').value).toBe(' Alice ');
      expect(screen.getByLabelText<HTMLInputElement>('密码').value).toBe(' pw-test ');
      await act(() => {
        response.resolve(new Response(null, { status: mode === 'login' ? 200 : 201 }));
        return response.promise;
      });
      expect(router.push).toHaveBeenCalledExactlyOnceWith('/maps/abc?x=1');
    },
  );

  it.each([
    ['refusal', '请输入用户名和密码'],
    ['network failure', '请求失败，请重试'],
  ])('resubmits pre-hydration credentials unchanged after %s', async (failure, message) => {
    const { fetch, router, button } = setup(mode, null, { label: '密码', value: ' pw-test ' });
    if (failure === 'refusal') {
      fetch.mockResolvedValueOnce(new Response(null, { status: 400 }));
    } else {
      fetch.mockRejectedValueOnce(new TypeError('offline'));
    }
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: ' Alice ' } });
    if (mode === 'register')
      fillConfirmation(screen.getByLabelText<HTMLInputElement>('密码').value);
    fireEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(screen.getByLabelText<HTMLInputElement>('用户名').value).toBe(' Alice ');
    expect(screen.getByLabelText<HTMLInputElement>('密码').value).toBe(' pw-test ');
    expect(router.push).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    fetch.mockResolvedValueOnce(new Response(null, { status: mode === 'login' ? 200 : 201 }));
    fireEvent.click(button);
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledExactlyOnceWith('/');
    });
    expect(fetch.mock.calls).toEqual([
      [
        `/api/auth/${mode}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"username":" Alice ","password":" pw-test "}',
        },
      ],
      [
        `/api/auth/${mode}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"username":" Alice ","password":" pw-test "}',
        },
      ],
    ]);
  });

  it.each([
    ['Taken username', 409, '用户名已被占用'],
    ['Wrong password or unknown user', 401, '用户名或密码错误'],
    ['Missing credentials', 400, '请输入用户名和密码'],
    ['Unexpected response', 500, '请求失败，请重试'],
    ['Non-success redirect', 302, '请求失败，请重试'],
  ] as const)('%s leaves the visitor on the form', async (_scenario, status, message) => {
    const { fetch, router, button } = setup(mode, '/maps/abc?x=1');
    fetch.mockResolvedValue(new Response(null, { status }));
    const password = mode === 'register' ? 'pw-test' : '';
    submit('', password);
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`/api/auth/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '', password }),
    });
    expect(router.push).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
  });

  it('shows network failure without navigating and allows another submission', async () => {
    const { fetch, router, button } = setup(mode);
    fetch.mockRejectedValueOnce(new TypeError('offline'));
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe('请求失败，请重试');
    expect(router.push).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    fetch.mockResolvedValueOnce(new Response(null, { status: 200 }));
    submit();
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledExactlyOnceWith('/');
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['/maps/abc?x=1', '/maps/abc?x=1'],
    ['//evil.example/x', '/'],
    ['https://evil.example', '/'],
    ['/\\evil', '/'],
    ['/\n/evil.example/x', '/'],
    ['/\r/evil.example/x', '/'],
    ['/\t\\evil.example/x', '/'],
    [null, '/'],
  ])('posts exact credentials and navigates safely from %s', async (next, expected) => {
    const { fetch, router, button } = setup(mode, next);
    fetch.mockResolvedValue(new Response(null, { status: mode === 'login' ? 200 : 201 }));
    submit(' Alice ', ' pw-test ');
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledExactlyOnceWith(expected);
    });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`/api/auth/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"username":" Alice ","password":" pw-test "}',
    });
    expect(button.disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('prevents duplicate submissions while pending and restores readiness', async () => {
    const { fetch, router, button } = setup(mode);
    const response = heldResult<Response>();
    fetch.mockReturnValue(response.promise);
    submit();
    expect(button.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('提交中…');
    fireEvent.click(button);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
    await act(() => {
      response.resolve(new Response(null, { status: 400 }));
      return response.promise;
    });
    expect(screen.getByRole('alert').textContent).toBe('请输入用户名和密码');
    expect(router.push).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    expect(screen.queryByRole('status')).toBeNull();
  });
});

it.each(['login', 'register'] as const)(
  'activates the next navigation epoch before pushing after hydrated %s success',
  async (mode) => {
    const { result } = renderHook(useSessionNavigation, { wrapper: SessionNavigationScope });
    result.current.signOutStarted();
    const { fetch, router } = setup(mode);
    const publicEpoch = result.current.captureEpoch();
    const redirectAllowedOnPush = vi.fn();
    router.push.mockImplementation(() => {
      const navigation = result.current;
      redirectAllowedOnPush(navigation.canRedirectOnExpiry(navigation.captureEpoch()));
    });
    fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    submit();
    await screen.findByRole('alert');
    expect(result.current.canRedirectOnExpiry(publicEpoch)).toBe(false);
    expect(router.push).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(new Response(null, { status: mode === 'login' ? 200 : 201 }));
    submit();
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledExactlyOnceWith('/');
    });
    expect(redirectAllowedOnPush).toHaveBeenCalledExactlyOnceWith(true);
    expect(result.current.canRedirectOnExpiry(publicEpoch)).toBe(false);
  },
);

it.each(['login', 'register'] as const)(
  'serves the %s form on the shared input, label and button as a working native form',
  (mode) => {
    const label = mode === 'login' ? '登录' : '注册';
    const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() };
    const container = document.createElement('div');
    container.innerHTML = renderToString(
      <AppRouterContext value={{ ...router, back: vi.fn(), forward: vi.fn(), bfcacheId: mode }}>
        <SessionNavigationScope>
          <CredentialsForm mode={mode} next={null} />
        </SessionNavigationScope>
      </AppRouterContext>,
    );
    const form = within(container).getByRole('form', { name: label });
    const submit = within(form).getByRole('button', { name: label });
    expect(submit.matches('button[type="submit"][data-slot="button"].bg-primary')).toBe(true);
    expect(submit.hasAttribute('disabled')).toBe(false);
    for (const [name, field] of [
      ['username', '用户名'],
      ['password', '密码'],
    ] as const) {
      const input = within(form).getByLabelText(field, { exact: true });
      expect(input.matches(`input[name="${name}"][data-slot="input"]`)).toBe(true);
      expect(input.hasAttribute('value')).toBe(false);
      expect(input.closest('label')?.dataset.slot).toBe('label');
    }
  },
);

it.each(['login', 'register'] as const)(
  'shows the signed-in line above the %s form when a session exists',
  async (mode) => {
    document.cookie = 'mindsprout_session_binding=YWxpY2U; Path=/';
    try {
      const fetch = vi.fn<typeof globalThis.fetch>();
      fetch.mockResolvedValue(Response.json({ username: 'alice', isAdmin: false }));
      vi.stubGlobal('fetch', fetch);
      const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() };
      render(
        <AppRouterContext value={{ ...router, back: vi.fn(), forward: vi.fn(), bfcacheId: mode }}>
          <SessionNavigationScope>
            <CredentialsForm mode={mode} next={null} />
          </SessionNavigationScope>
        </AppRouterContext>,
      );
      const line = await screen.findByText('已登录为 alice', { exact: true });
      const form = screen.getByRole('form', { name: mode === 'login' ? '登录' : '注册' });
      expect(line.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(form.contains(line)).toBe(false);
      expect(form.getAttribute('data-hydrated')).toBe('true');
    } finally {
      document.cookie = 'mindsprout_session_binding=; Path=/; Max-Age=0';
    }
  },
);
