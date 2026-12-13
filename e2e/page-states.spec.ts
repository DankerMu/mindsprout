import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { collectExpectedResponses } from './support/expected-responses';
import { seedTheme } from './support/theme';
import { test } from './support/session';

// Spec page-states "Status pages share one layout" (design D12): the unknown-map row on
// /maps/<id> and the 无权访问 row on /admin, each in both themes for the evidence. The default
// `page` fixture is a fresh regular account, so /admin refuses it.

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });

const BACK = '返回导图列表';
const USERS_PATH = '/api/admin/users';
const THEMES = ['light', 'dark'] as const;

// The heading text lives in exactly one element, and the page has one link to the library.
async function expectStatusLayout(page: Page, heading: string, sentence: string) {
  await expect(page.getByText(heading)).toHaveCount(1);
  await expect(page.getByText(sentence, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  await expect(page.locator('a[href="/"]')).toHaveCount(1);
  const back = page.getByRole('link', { name: BACK, exact: true });
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute('href', '/');
}

for (const theme of THEMES) {
  test(`page-states: An unknown map id shows the status layout (${theme})`, async ({ page }) => {
    const expected = collectExpectedResponses(page, [
      { url: '/api/maps/does-not-exist', status: 404 },
    ]);
    await seedTheme(page, theme);
    await page.goto('/maps/does-not-exist');

    await expectStatusLayout(page, '找不到这张导图', '它可能已被删除，或链接有误。');
    await expect(page.locator('html')).toHaveClass(theme);
    await page.screenshot({ path: `${EVIDENCE}/665-map-not-found-${theme}.png`, fullPage: true });
    expect(await expected.noise()).toEqual([]);
  });

  test(`page-states: A refused user sees the status layout on /admin (${theme})`, async ({
    page,
  }) => {
    const expected = collectExpectedResponses(page, [{ url: USERS_PATH, status: 403 }]);
    const refused = page.waitForResponse(
      (response) => new URL(response.url()).pathname === USERS_PATH,
    );
    await seedTheme(page, theme);
    await page.goto('/admin');
    expect((await refused).status()).toBe(403);

    await expectStatusLayout(page, '无权访问', '当前账号不是管理员。');
    await expect(page.locator('html')).toHaveClass(theme);
    await page.screenshot({ path: `${EVIDENCE}/665-admin-forbidden-${theme}.png`, fullPage: true });
    expect(await expected.noise()).toEqual([]);
  });
}

// Spec page-states "Unknown routes show a localized not-found page" (design D12): the 找不到页面
// row for every visitor. A signed-out visit to a protected unknown route follows the account-auth
// redirect; a child of the public /native-auth/ namespace answers 404 with the page.

const UNKNOWN = '/no-such-page';
const NATIVE_CHILD = '/native-auth/login/child';
const NOT_FOUND_HEADING = '找不到页面';
const NOT_FOUND_SENTENCE = '链接可能有误，或页面已被移除。';
const ENGLISH_NOT_FOUND = 'This page could not be found';

for (const theme of THEMES) {
  test(`page-states: A signed-in visit to an unknown route shows the not-found page (${theme})`, async ({
    page,
  }) => {
    const expected = collectExpectedResponses(page, [{ url: /\/no-such-page/, status: 404 }]);
    await seedTheme(page, theme);
    const response = await page.goto(UNKNOWN);
    expect(response?.status()).toBe(404);

    await expectStatusLayout(page, NOT_FOUND_HEADING, NOT_FOUND_SENTENCE);
    await expect(page.getByRole('link')).toHaveCount(1);
    await expect(page.getByText(ENGLISH_NOT_FOUND)).toHaveCount(0);
    await expect(page.getByTestId('session-username')).toHaveCount(0);
    await expect(page.locator('html')).toHaveClass(theme);
    await page.screenshot({ path: `${EVIDENCE}/666-not-found-${theme}.png`, fullPage: true });

    await page.getByRole('link', { name: BACK, exact: true }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByTestId('app-ready')).toBeVisible();
    expect(await expected.noise()).toEqual([]);
  });
}

test('page-states: A signed-out visit to an unknown route redirects to sign-in', async ({
  page,
}) => {
  const expected = collectExpectedResponses(page, []);
  await page.context().clearCookies();
  await page.goto(UNKNOWN);

  await expect(page).toHaveURL('/login?next=%2Fno-such-page');
  await expect(page.getByText(NOT_FOUND_HEADING)).toHaveCount(0);
  expect(await expected.noise()).toEqual([]);
});

test('page-states: A signed-out visit to a native-auth child path answers 404 with the not-found page', async ({
  page,
}) => {
  const expected = collectExpectedResponses(page, [
    { url: /\/native-auth\/login\/child/, status: 404 },
  ]);
  await page.context().clearCookies();
  const response = await page.goto(NATIVE_CHILD);
  expect(response?.status()).toBe(404);
  expect(response?.request().redirectedFrom()).toBeNull();

  await expect(page).toHaveURL(NATIVE_CHILD);
  await expectStatusLayout(page, NOT_FOUND_HEADING, NOT_FOUND_SENTENCE);
  await expect(page.getByRole('link')).toHaveCount(1);
  await expect(page.getByText(ENGLISH_NOT_FOUND)).toHaveCount(0);
  await expect(page.getByTestId('session-username')).toHaveCount(0);

  await page.getByRole('link', { name: BACK, exact: true }).click();
  await expect(page).toHaveURL('/login?next=%2F');
  expect(await expected.noise()).toEqual([]);
});
