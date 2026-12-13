import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { collectExpectedResponses } from './support/expected-responses';
import { test } from './support/session';

// Spec page-states "Status pages share one layout" (design D12): the unknown-map row on
// /maps/<id> and the 无权访问 row on /admin, each in both themes for the evidence. The default
// `page` fixture is a fresh regular account, so /admin refuses it.

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });

const BACK = '返回导图列表';
const USERS_PATH = '/api/admin/users';
const THEMES = ['light', 'dark'] as const;

async function seedTheme(page: Page, theme: (typeof THEMES)[number]) {
  await page.addInitScript((value) => {
    localStorage.setItem('theme', value);
  }, theme);
}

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
