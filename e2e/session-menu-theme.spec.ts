import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { collectExpectedResponses } from './support/expected-responses';
import { E2E_ADMIN_USERNAME, test } from './support/session';
import { declaredColor, seedTheme } from './support/theme';

// Evidence for #670 (task 4.2): the session menu on the tokens in both themes, signed in as the
// admin so every entry shows. Tailwind's preflight makes links and buttons inherit the body's
// foreground, so the checks pin what only the restyle sets: the muted username, the shared outline
// button (its slot, border and fill) and the destructive alert after a refused 退出登录.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const LOGOUT_PATH = '/api/auth/logout';

function logoutResponse(page: Page) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === LOGOUT_PATH && response.request().method() === 'POST',
  );
}

for (const theme of ['light', 'dark'] as const) {
  test(`session-menu: username, links and 退出登录 on the tokens (${theme})`, async ({
    adminPage,
  }) => {
    const expected = collectExpectedResponses(adminPage, [{ url: LOGOUT_PATH, status: 500 }]);
    await seedTheme(adminPage, theme);
    await adminPage.goto('/');
    await expect(adminPage.locator('html')).toHaveClass(theme);

    const username = adminPage.getByTestId('session-username');
    await expect(username).toHaveText(E2E_ADMIN_USERNAME);
    const menu = username.locator('..');
    await expect(menu.getByRole('link', { name: '管理后台', exact: true })).toHaveAttribute(
      'href',
      '/admin',
    );
    await expect(menu.getByRole('link', { name: '模型设置', exact: true })).toHaveAttribute(
      'href',
      '/settings',
    );
    const signOut = menu.getByRole('button', { name: '退出登录', exact: true });
    await expect(signOut).toHaveAttribute('type', 'button');
    await expect(menu).toHaveCSS('display', 'flex');
    await expect(menu).toHaveCSS('column-gap', '12px');

    await expect.soft(username).toHaveCSS('color', declaredColor(theme, 'muted-foreground'));
    await expect.soft(signOut).toHaveAttribute('data-slot', 'button');
    await expect.soft(signOut).toHaveCSS('border-top-color', declaredColor(theme, 'border'));
    await expect.soft(signOut).toHaveCSS('background-color', declaredColor(theme, 'background'));
    await adminPage.screenshot({ path: `${EVIDENCE}/670-session-menu-${theme}.png` });

    await adminPage.route(LOGOUT_PATH, (route) => route.fulfill({ status: 500, body: '' }));
    const refused = logoutResponse(adminPage);
    await signOut.click();
    expect((await refused).status()).toBe(500);
    const alert = menu.getByRole('alert');
    await expect(alert).toHaveText('请求失败，请重试');
    await expect.soft(alert).toHaveCSS('color', declaredColor(theme, 'destructive'));
    await expect(adminPage).toHaveURL('/');
    expect(await expected.noise()).toEqual([]);
  });
}
