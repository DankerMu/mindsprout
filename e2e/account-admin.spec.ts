import { expect, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { assertDevelopmentDatabaseSetup } from '../scripts/db-setup.mjs';
import { deriveTestDatabaseTarget } from '../scripts/test-database.mjs';
import { createMindMap } from '../src/contexts/map/domain/create-mind-map';
import { test } from './support/session';
import { submitCredentials } from './support/credential-hydration';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords, withFreshRequest } from './support/seed';

// Automatic traces/screenshots could persist the temporary password on failure.
test.use({ trace: 'off', screenshot: 'off', timezoneId: 'America/Los_Angeles' });

test('account-admin: Admin sees all accounts', async ({ adminPage, playwright, baseURL }) => {
  const expected = collectExpectedResponses(adminPage, []);
  const first = `first-${randomUUID()}`;
  const second = `second-${randomUUID()}`;
  if (baseURL === undefined) throw new Error('Missing Playwright baseURL');
  const registration = await playwright.request.newContext({ baseURL });
  try {
    for (const username of [first, second]) {
      const response = await registration.post('/api/auth/register', {
        data: { username, password: 'pw-test' },
      });
      expect(response.status()).toBe(201);
    }
  } finally {
    await registration.dispose();
  }

  const timestamps = [
    ['e2e-admin', '2024-01-01T00:30:00.000Z', '2023年12月31日 16:30'],
    [first, '2024-01-01T01:30:00.000Z', '2023年12月31日 17:30'],
    [second, '2024-01-01T02:30:00.000Z', '2023年12月31日 18:30'],
  ] as const;
  assertDevelopmentDatabaseSetup();
  const { migrationDatabaseUrl } = deriveTestDatabaseTarget('app_e2e', process.env);
  const sql = postgres(migrationDatabaseUrl, { max: 1 });
  try {
    for (const [username, createdAt] of timestamps) {
      await sql`update users set created_at = ${createdAt} where username = ${username}`;
    }
  } finally {
    await sql.end();
  }

  const response = await adminPage.request.get('/api/admin/users');
  expect(response.status()).toBe(200);
  const accounts = (await response.json()) as {
    username: string;
    createdAt: string;
    isAdmin: boolean;
  }[];
  await adminPage.goto('/admin');
  const rows = adminPage.getByRole('listitem');
  for (const [username, createdAt, display] of timestamps) {
    expect(accounts.find((item) => item.username === username)?.createdAt).toBe(createdAt);
    const row = rows.filter({ has: adminPage.getByText(username, { exact: true }) });
    await expect(row).toBeVisible();
    await expect(row.locator('time')).toHaveText(display);
    await expect(row.locator('time')).toHaveAttribute('datetime', createdAt);
    await expect(row.locator('time')).toBeVisible();
    await expect(row.getByText('管理员', { exact: true })).toHaveCount(
      username === 'e2e-admin' ? 1 : 0,
    );
  }
  const names = await rows.locator('span:first-child').allTextContents();
  expect(names.indexOf('e2e-admin')).toBeLessThan(names.indexOf(first));
  expect(names.indexOf(first)).toBeLessThan(names.indexOf(second));
  await expect(adminPage.getByText('管理员', { exact: true })).toHaveCount(1);
  await expect(adminPage.getByRole('button', { name: /^重置密码 / })).toHaveCount(names.length);
  for (const username of names) {
    const row = rows.filter({ has: adminPage.getByText(username, { exact: true }) });
    await expect(
      row.getByRole('button', { name: `重置密码 ${username}`, exact: true }),
    ).toHaveCount(1);
  }
  const firstRow = rows.filter({ has: adminPage.getByText(first, { exact: true }) });
  const reset = firstRow.getByRole('button', { name: `重置密码 ${first}`, exact: true });
  await Promise.all([
    expect.soft(adminPage.getByRole('list', { name: '用户列表' })).toHaveAttribute('role', 'list'),
    expect
      .soft(adminPage.getByRole('list', { name: '用户列表' }))
      .toHaveCSS('list-style-type', 'none'),
    expect.soft(firstRow).toHaveCSS('display', 'flex'),
    expect.soft(firstRow).toHaveCSS('flex-wrap', 'wrap'),
    expect.soft(reset).toHaveCSS('border-top-left-radius', '6px'),
    expect.soft(reset).toHaveCSS('border-top-color', 'rgb(208, 215, 222)'),
  ]);
  await adminPage.screenshot({ path: '.run/ui-evidence/account-admin.png', fullPage: true });
  expect(await expected.noise()).toEqual([]);
});

const BACK = '返回导图列表';
const USERS_PATH = '/api/admin/users';

function isUsersPath(url: URL) {
  return url.pathname === USERS_PATH;
}

function usersResponse(page: Page) {
  return page.waitForResponse((response) => isUsersPath(new URL(response.url())));
}

// Every /admin state carries exactly one same-origin exit to the library.
async function expectSingleLibraryLink(page: Page) {
  await expect(page.locator('a[href="/"]')).toHaveCount(1);
  const back = page.getByRole('link', { name: BACK, exact: true });
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute('href', '/');
  return back;
}

test('account-admin: Direct visit returns to the library by keyboard', async ({ adminPage }) => {
  const expected = collectExpectedResponses(adminPage, []);
  const id = `admin-return-${randomUUID()}`;
  const title = `管理员导图 ${randomUUID()}`;
  await seedRecords(adminPage, [
    envelopeOf(createMindMap({ id, rootId: 'root', title, rootText: '根' })),
  ]);
  await adminPage.goto('/admin');
  await expect(adminPage.getByRole('list', { name: '用户列表' })).toBeVisible();
  const back = await expectSingleLibraryLink(adminPage);
  for (let presses = 0; presses < 10; presses += 1) {
    if (await back.evaluate((element) => element === document.activeElement)) break;
    await adminPage.keyboard.press('Tab');
  }
  await expect(back).toBeFocused();
  await adminPage.screenshot({
    path: '.run/ui-evidence/account-admin-return-focus.png',
    fullPage: true,
  });
  await adminPage.keyboard.press('Enter');

  await expect(adminPage).toHaveURL('/');
  await expect(adminPage.getByTestId('app-ready')).toBeVisible();
  const mapLink = adminPage.getByRole('link', { name: title, exact: true });
  await expect(mapLink).toBeVisible();
  await expect(mapLink).toHaveAttribute('href', `/maps/${id}`);
  await adminPage.screenshot({
    path: '.run/ui-evidence/account-admin-return-library.png',
    fullPage: true,
  });
  expect(await expected.noise()).toEqual([]);
});

test('account-admin: Loading list already offers the library link', async ({ adminPage }) => {
  const expected = collectExpectedResponses(adminPage, []);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Development StrictMode issues the list read twice; both wait for the release.
  await adminPage.route(isUsersPath, async (route) => {
    await held;
    await route.continue();
  });
  try {
    await adminPage.goto('/admin');
    await expect(adminPage.getByText('正在读取用户列表', { exact: true })).toBeVisible();
    await expectSingleLibraryLink(adminPage);
    await adminPage.screenshot({
      path: '.run/ui-evidence/account-admin-loading.png',
      fullPage: true,
    });
  } finally {
    release();
  }
  await expect(adminPage.getByRole('list', { name: '用户列表' })).toBeVisible();
  expect(await expected.noise()).toEqual([]);
});

test('account-admin: Refused user sees only the library link', async ({ page }) => {
  const expected = collectExpectedResponses(page, [{ url: USERS_PATH, status: 403 }]);
  const refused = usersResponse(page);
  await page.goto('/admin');
  expect((await refused).status()).toBe(403);
  await expect(page.getByText('无权访问')).toBeVisible();
  await expectSingleLibraryLink(page);
  await expect(page.getByRole('list', { name: '用户列表' })).toHaveCount(0);
  await expect(page.getByRole('listitem')).toHaveCount(0);
  await expect(page.getByText('e2e-admin')).toHaveCount(0);
  await page.screenshot({ path: '.run/ui-evidence/account-admin-refused.png', fullPage: true });
  expect(await expected.noise()).toEqual([]);
});

test('account-admin: Unreadable list still offers the library link', async ({ adminPage }) => {
  const expected = collectExpectedResponses(adminPage, [{ url: USERS_PATH, status: 500 }]);
  await adminPage.route(isUsersPath, (route) => route.fulfill({ status: 500, body: '' }));
  const failed = usersResponse(adminPage);
  await adminPage.goto('/admin');
  expect((await failed).status()).toBe(500);
  await expect(adminPage.getByRole('alert').filter({ hasText: '无法读取用户列表' })).toBeVisible();
  await expectSingleLibraryLink(adminPage);
  await expect(adminPage.getByRole('list', { name: '用户列表' })).toHaveCount(0);
  await adminPage.screenshot({
    path: '.run/ui-evidence/account-admin-read-error.png',
    fullPage: true,
  });
  expect(await expected.noise()).toEqual([]);
});

function expected401(page: Page, path: string, method: string) {
  return Promise.all([
    page
      .waitForResponse(
        (response) => new URL(response.url()).pathname === path && response.status() === 401,
      )
      .then((response) => {
        expect(response.request().method()).toBe(method);
        expect(response.status()).toBe(401);
      }),
    page.waitForEvent(
      'console',
      (message) =>
        message.type() === 'error' &&
        new URL(message.location().url).pathname === path &&
        message.text().includes('status of 401'),
    ),
  ]);
}

// Spec account-admin "Admin password reset": the shared confirmation dialog, never a native one.
function collectNativeDialogs(page: Page) {
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(`${dialog.type()}: ${dialog.message()}`);
    void dialog.dismiss();
  });
  return dialogs;
}

function resetConfirmation(page: Page, username: string) {
  return page.getByRole('alertdialog', {
    name: `确定重置 ${username} 的密码吗？重置后该用户的所有登录将失效`,
    exact: true,
  });
}

async function respondToResetConfirmation(
  page: Page,
  button: Locator,
  username: string,
  response: '重置' | '取消',
) {
  await button.click();
  const confirmation = resetConfirmation(page, username);
  await expect(confirmation).toBeVisible();
  await expect(confirmation.getByRole('button')).toHaveText(['取消', '重置']);
  await confirmation.getByRole('button', { name: response, exact: true }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
}

test('account-admin: 取消 sends no reset request and refocuses the control', async ({
  adminPage,
  playwright,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error('Missing Playwright baseURL');
  const expected = collectExpectedResponses(adminPage, []);
  const nativeDialogs = collectNativeDialogs(adminPage);
  const username = `cancel-${randomUUID()}`;
  const password = `pw-${randomUUID()}`;
  const account = await playwright.request.newContext({ baseURL });
  try {
    const registered = await account.post('/api/auth/register', { data: { username, password } });
    expect(registered.status()).toBe(201);
    const resetRequests: string[] = [];
    adminPage.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.endsWith('/password-reset')) resetRequests.push(pathname);
    });
    await adminPage.goto('/admin');
    const resetButton = adminPage
      .getByRole('listitem')
      .filter({ has: adminPage.getByText(username, { exact: true }) })
      .getByRole('button', { name: `重置密码 ${username}`, exact: true });
    await resetButton.click();
    const confirmation = resetConfirmation(adminPage, username);
    await expect(confirmation).toBeVisible();
    await expect(confirmation.getByRole('button')).toHaveText(['取消', '重置']);
    await adminPage.screenshot({ path: '.run/ui-evidence/708-reset-confirm.png' });
    await confirmation.getByRole('button', { name: '取消', exact: true }).click();
    await expect(adminPage.getByRole('alertdialog')).toHaveCount(0);
    await expect(resetButton).toBeFocused();
    await expect(resetButton).toBeEnabled();
    const login = await account.post('/api/auth/login', { data: { username, password } });
    expect(login.status()).toBe(200);
    expect(resetRequests).toEqual([]);
    expect(nativeDialogs).toEqual([]);
    expect(await expected.noise()).toEqual([]);
  } finally {
    await account.dispose();
  }
});

test.describe('account-admin: one-time reset credential', () => {
  let previousNoCopyPrompt: string | undefined;
  let resetCredential: string | undefined;

  test.beforeAll(() => {
    previousNoCopyPrompt = process.env.PLAYWRIGHT_NO_COPY_PROMPT;
    // Suppress teardown ARIA snapshots only while this describe owns the credential.
    process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';
  });

  test.afterAll(() => {
    // Test fixtures run didFinishTest before afterAll; afterEach is too early to restore.
    if (previousNoCopyPrompt === undefined) delete process.env.PLAYWRIGHT_NO_COPY_PROMPT;
    else process.env.PLAYWRIGHT_NO_COPY_PROMPT = previousNoCopyPrompt;
  });

  test.afterEach(async ({ adminPage }, testInfo) => {
    try {
      for (const error of testInfo.errors) {
        delete error.errorContext;
        if (resetCredential) {
          if (error.message)
            error.message = error.message.replaceAll(resetCredential, '[REDACTED]');
          if (error.stack) error.stack = error.stack.replaceAll(resetCredential, '[REDACTED]');
        }
      }
      // A test timeout can leave the test body's finally block pending.
      await adminPage.close();
    } finally {
      resetCredential = undefined;
    }
  });

  test('Password change replaces a temporary password and signs out the other browser', async ({
    adminPage,
    page,
    session,
    browser,
    baseURL,
  }) => {
    if (!baseURL) throw new Error('Missing Playwright baseURL');
    const { username } = session;
    const directory = await adminPage.request.get('/api/admin/users');
    expect(directory.status()).toBe(200);
    const accounts = (await directory.json()) as { id: string; username: string }[];
    const target = accounts.find((account) => account.username === username);
    if (!target) throw new Error('Missing account');
    const reset = await adminPage.request.post(`/api/admin/users/${target.id}/password-reset`, {
      data: {},
    });
    expect(reset.status()).toBe(200);
    const { temporaryPassword } = (await reset.json()) as { temporaryPassword: string };
    resetCredential = temporaryPassword;
    // Start both logins without the registration cookie invalidated by the administrator.
    await page.context().clearCookies();
    const expected = collectExpectedResponses(page, []);
    const second = await browser.newContext({ baseURL });
    try {
      const peer = await second.newPage();
      const peerExpected = collectExpectedResponses(peer, [
        { url: '/api/auth/session', status: 401 },
        { url: '/api/maps', status: 401 },
      ]);
      for (const device of [page, peer]) {
        await device.goto('/login');
        await submitCredentials(device, { action: '登录', username, password: temporaryPassword });
        await expect(device).toHaveURL('/');
        await expect(device.getByTestId('session-username')).toHaveText(username);
        await expect(device.getByRole('heading', { name: '还没有导图' })).toBeVisible();
        await expect(device.getByRole('dialog')).toHaveCount(0);
        await expect(device.getByText('修改密码')).toHaveCount(0);
      }
      await page.goto('/settings');
      const form = page.getByRole('form', { name: '修改密码' });
      await expect(form).toBeVisible();
      const replacement = randomUUID();
      await form.getByLabel('当前密码').fill(temporaryPassword);
      await form.getByLabel('新密码').fill(replacement);
      await form.getByRole('button', { name: '修改密码' }).click();
      await expect(form.getByRole('status')).toHaveText('密码已修改，其它设备已退出登录');
      for (const input of await form.locator('input').all())
        expect((await input.inputValue()) === '').toBe(true);
      for (const [label, theme] of [
        ['浅色', 'light'],
        ['深色', 'dark'],
      ] as const) {
        await page.getByRole('radiogroup', { name: '主题' }).getByText(label).click();
        await expect(page.locator('html')).toHaveClass(theme);
        await page.screenshot({
          path: `.run/ui-evidence/753-password-${theme}.png`,
          fullPage: true,
        });
      }
      await page.goto('/');
      await expect(page.getByTestId('session-username')).toHaveText(username);
      await peer.goto('/');
      await expect(peer).toHaveURL('/login?next=%2F');
      const rejected = await peer.request.post('/api/auth/login', {
        data: { username, password: temporaryPassword },
      });
      expect(rejected.status()).toBe(401);
      await submitCredentials(peer, { action: '登录', username, password: replacement });
      await expect(peer).toHaveURL('/');
      await expect(peer.getByTestId('session-username')).toHaveText(username);
      expect(await expected.noise()).toEqual([]);
      expect(await peerExpected.noise()).toEqual([]);
    } finally {
      await second.close();
    }
  });

  test('Reset signs the user out and issues a temporary password', async ({
    adminPage,
    browser,
    playwright,
    baseURL,
  }) => {
    if (baseURL === undefined) throw new Error('Missing Playwright baseURL');
    const username = `reset-${randomUUID()}`;
    const password = `old-${randomUUID()}`;
    const registration = await playwright.request.newContext({ baseURL });
    try {
      const response = await registration.post('/api/auth/register', {
        data: { username, password },
      });
      expect(response.status()).toBe(201);
    } finally {
      await registration.dispose();
    }
    const first = await browser.newContext({ baseURL });
    try {
      const second = await browser.newContext({ baseURL });
      try {
        const oldPasswordPage = await first.newPage();
        const otherPage = await second.newPage();
        const declarations = [
          { url: '/api/auth/session', status: 401 },
          { url: '/api/maps', status: 401 },
        ];
        const oldExpected = collectExpectedResponses(oldPasswordPage, [
          ...declarations,
          { url: '/api/auth/login', status: 401 },
        ]);
        const otherExpected = collectExpectedResponses(otherPage, declarations);
        const adminExpected = collectExpectedResponses(adminPage, []);
        for (const page of [oldPasswordPage, otherPage]) {
          const response = await page.request.post('/api/auth/login', {
            data: { username, password },
          });
          expect(response.status()).toBe(200);
          await page.goto('/');
          await expect(page.getByTestId('app-ready')).toBeVisible();
          await expect(page.getByTestId('session-username')).toHaveText(username);
        }
        const accounts = await withFreshRequest(adminPage, async (context) => {
          const accountsResponse = await context.get('/api/admin/users');
          expect(accountsResponse.status()).toBe(200);
          return (await accountsResponse.json()) as { id: string; username: string }[];
        });
        const target = accounts.find((account) => account.username === username);
        if (!target) throw new Error('Missing reset account');
        await adminPage.goto('/admin');
        const row = adminPage.getByRole('listitem').filter({
          has: adminPage.getByText(username, { exact: true }),
        });
        const resetButton = row.getByRole('button', { name: `重置密码 ${username}`, exact: true });
        const resetPath = `/api/admin/users/${target.id}/password-reset`;
        const resetRequests: string[] = [];
        adminPage.on('request', (request) => {
          const { pathname } = new URL(request.url());
          if (pathname.endsWith('/password-reset')) resetRequests.push(pathname);
        });
        const nativeDialogs = collectNativeDialogs(adminPage);
        await respondToResetConfirmation(adminPage, resetButton, username, '取消');
        await expect(resetButton).toBeFocused();
        await expect(resetButton).toBeEnabled();
        await expect(adminPage.getByRole('dialog')).toHaveCount(0);
        for (const page of [oldPasswordPage, otherPage]) {
          await withFreshRequest(page, async (context) => {
            expect((await context.get('/api/auth/session')).status()).toBe(200);
          });
        }
        expect(resetRequests).toEqual([]);
        await row.screenshot({ path: '.run/ui-evidence/account-admin-reset-target.png' });

        const resetResponse = adminPage.waitForResponse(
          (response) => new URL(response.url()).pathname === resetPath,
        );
        await respondToResetConfirmation(adminPage, resetButton, username, '重置');
        const response = await resetResponse;
        expect(resetRequests).toEqual([resetPath]);
        expect(response.request().method()).toBe('POST');
        expect(response.status()).toBe(200);
        const { temporaryPassword } = (await response.json()) as { temporaryPassword: string };
        resetCredential = temporaryPassword;
        expect(typeof temporaryPassword === 'string' && temporaryPassword.length > 0).toBe(true);
        const dialog = adminPage.getByRole('dialog', { name: '临时密码' });
        const input = dialog.getByRole('textbox', { name: '临时密码' });
        await expect(dialog).toBeVisible();
        expect((await input.inputValue()) === temporaryPassword).toBe(true);
        expect(await input.evaluate((element: HTMLInputElement) => element.readOnly)).toBe(true);
        await input.click();
        expect(
          await input.evaluate((element: HTMLInputElement) => ({
            start: element.selectionStart,
            end: element.selectionEnd,
            length: element.value.length,
            focused: document.activeElement === element,
          })),
        ).toEqual({
          start: 0,
          end: temporaryPassword.length,
          length: temporaryPassword.length,
          focused: true,
        });
        await adminPage.screenshot({
          path: '.run/ui-evidence/account-admin-reset.png',
          fullPage: true,
          mask: [input],
        });
        await dialog.getByRole('button', { name: '关闭' }).click();
        await expect(dialog).toHaveCount(0);
        await expect(resetButton).toBeFocused();
        expect((await adminPage.content()).includes(temporaryPassword)).toBe(false);
        await adminPage.reload();
        await expect(adminPage.getByRole('list', { name: '用户列表' })).toBeVisible();
        await expect(adminPage.getByRole('dialog')).toHaveCount(0);
        expect((await adminPage.content()).includes(temporaryPassword)).toBe(false);
        for (const page of [oldPasswordPage, otherPage]) {
          const session401 = expected401(page, '/api/auth/session', 'GET');
          const maps401 = expected401(page, '/api/maps', 'GET');
          await page.reload();
          await Promise.all([session401, maps401]);
          await expect(page.getByTestId('login-ready')).toBeVisible();
        }
        const login401 = expected401(oldPasswordPage, '/api/auth/login', 'POST');
        await submitCredentials(oldPasswordPage, { action: '登录', username, password });
        await login401;
        await expect(
          oldPasswordPage.getByRole('form', { name: '登录' }).getByRole('alert'),
        ).toHaveText('用户名或密码错误');
        await expect(oldPasswordPage.getByTestId('login-ready')).toBeVisible();
        // Same hydrated page after the JSON 401: refilling only 密码 proves 用户名 survived it.
        await oldPasswordPage.getByLabel('密码', { exact: true }).fill(temporaryPassword);
        await oldPasswordPage.getByRole('button', { name: '登录', exact: true }).click();
        await expect(oldPasswordPage).toHaveURL('/');
        await expect(oldPasswordPage.getByTestId('app-ready')).toBeVisible();
        await expect(oldPasswordPage.getByTestId('session-username')).toHaveText(username);
        expect(await oldExpected.noise()).toEqual([]);
        expect(await otherExpected.noise()).toEqual([]);
        expect(await adminExpected.noise()).toEqual([]);
        expect(nativeDialogs).toEqual([]);
      } finally {
        await second.close();
      }
    } finally {
      await adminPage.close();
      await first.close();
    }
  });
});
