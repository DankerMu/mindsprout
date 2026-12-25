import * as fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { submitCredentials } from './support/credential-hydration';
import { collectExpectedResponses } from './support/expected-responses';
import { seedTheme } from './support/theme';

// Task 4.1 evidence (fixture #669 Revision 1): the sign-in and registration forms on the shared
// input, label and button, and the native-notice state the native fallback redirects to, each in
// both themes. Signed out: the plain Playwright `test`, not the session fixture.

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });

const THEMES = ['light', 'dark'] as const;
const ROUTES = [
  { name: 'login', path: '/login', action: '登录', native: false },
  { name: 'register', path: '/register', action: '注册', native: false },
  { name: 'login-native', path: '/login?native=1', action: '登录', native: true },
] as const;

for (const theme of THEMES) {
  test(`auth-forms: registration checks both passwords before sending (${theme})`, async ({
    page,
  }) => {
    const expected = collectExpectedResponses(page, []);
    const posts: string[][] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/auth/register')
        posts.push(Object.keys(request.postDataJSON() as object).sort());
    });
    await seedTheme(page, theme);
    await page.goto('/register');
    await expect(page.locator('html')).toHaveClass(theme);
    const username = 'confirm-' + randomUUID();
    const password = randomUUID();
    const credentials = { action: '注册', username, password } as const;
    const form = page.getByRole('form', { name: '注册' });
    const alert = form.getByRole('alert');
    await submitCredentials(page, { ...credentials, password: password.slice(0, 5) });
    await expect(alert).toHaveText('密码至少 6 位');
    await expect(page).toHaveURL('/register');
    expect(posts).toEqual([]);
    await page.screenshot({ path: `${EVIDENCE}/749-short-${theme}.png` });
    await submitCredentials(page, { ...credentials, confirmation: randomUUID() });
    await expect(alert).toHaveText('两次输入的密码不一致');
    await expect(page).toHaveURL('/register');
    expect(posts).toEqual([]);
    await page.screenshot({ path: `${EVIDENCE}/749-mismatch-${theme}.png` });
    await submitCredentials(page, credentials);
    await expect(page).toHaveURL('/');
    await expect(page.getByTestId('session-username')).toHaveText(username);
    expect(posts).toEqual([['password', 'username']]);
    expect(await expected.noise()).toEqual([]);
  });

  for (const route of ROUTES) {
    test(`auth-forms: ${route.path} shows the shared controls (${theme})`, async ({ page }) => {
      const expected = collectExpectedResponses(page, []);
      await seedTheme(page, theme);
      await page.goto(route.path);

      const form = page.getByRole('form', { name: route.action, exact: true });
      await expect(form).toHaveAttribute('data-hydrated', 'true');
      await expect(page.locator('html')).toHaveClass(theme);
      await expect(form.getByLabel('用户名', { exact: true })).toHaveAttribute(
        'data-slot',
        'input',
      );
      await expect(form.getByLabel('密码', { exact: true })).toHaveAttribute('data-slot', 'input');
      const submit = form.getByRole('button', { name: route.action, exact: true });
      await expect(submit).toHaveAttribute('type', 'submit');
      await expect(submit).toHaveAttribute('data-slot', 'button');
      if (route.native) {
        await expect(form.getByRole('alert')).toHaveText(
          '请启用 JavaScript 或等待页面加载后重试。',
        );
        await expect(form.getByRole('link', { name: '返回表单' })).toHaveAttribute(
          'href',
          '/login',
        );
      } else {
        await expect(form.getByRole('alert')).toHaveCount(0);
      }

      await page.screenshot({
        path: `${EVIDENCE}/669-${route.name}-${theme}.png`,
        fullPage: true,
        caret: 'initial',
      });
      expect(await expected.noise()).toEqual([]);
    });
  }
}
