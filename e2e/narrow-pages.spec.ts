import * as fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { createMindMap } from '../src/contexts/map/domain/create-mind-map';
import { collectExpectedResponses } from './support/expected-responses';
import { fail, routeGet } from './support/route-get';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { seedTheme } from './support/theme';

// Task 10.1 (design D13, spec responsive-viewing "No page scrolls horizontally at 390 px", fixture
// #699 Revision 1): the scenarios "Public and list pages" and "Not-found and status pages", one
// test per page. The editor scenario is editor-narrow-header.spec.ts's. Each page is measured once
// it is ready: the session menu, which arrives on its own read, on the pages that show one; the
// heading on the status pages that show none (not-found.tsx, MapStatus.tsx).

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const PHONE = { width: 390, height: 844 };
const SIGN_OUT = '退出登录';
// Hyphens are break opportunities; a stripped UUID is one unbroken 32-character run.
const unbroken = () => randomUUID().replaceAll('-', '');

test.use({ viewport: PHONE });

// The viewport guard keeps a desktop run from passing vacuously; the document and the body are
// both read because overflow can scroll either.
async function expectNoHorizontalScroll(page: Page) {
  const widths = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(widths).toEqual({ viewport: PHONE.width, document: 0, body: 0 });
}

async function measure(page: Page, name: string) {
  await page.screenshot({ path: `${EVIDENCE}/699-${name}.png`, fullPage: true });
  await expectNoHorizontalScroll(page);
}

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const signOut = (page: Page) => page.getByRole('button', { name: SIGN_OUT, exact: true });

for (const route of [
  { name: 'login', path: '/login', action: '登录' },
  { name: 'register', path: '/register', action: '注册' },
] as const) {
  test(`narrow-pages: ${route.path} does not scroll horizontally at 390 px`, async ({ page }) => {
    const expected = collectExpectedResponses(page, []);
    await page.context().clearCookies();
    await seedTheme(page, 'light');
    await page.goto(route.path);
    await expect(page.getByRole('form', { name: route.action, exact: true })).toHaveAttribute(
      'data-hydrated',
      'true',
    );
    await measure(page, route.name);
    expect(await expected.noise()).toEqual([]);
  });
}

test('narrow-pages: the library does not scroll horizontally at 390 px', async ({ page }) => {
  const expected = collectExpectedResponses(page, []);
  const long = `Long${unbroken()}${unbroken()}`;
  const maps = [
    createMindMap({ id: 'narrow-a', rootId: 'a', title: '读书笔记', rootText: '读书笔记' }),
    createMindMap({ id: 'narrow-b', rootId: 'b', title: '周末计划', rootText: '周末计划' }),
    createMindMap({ id: 'narrow-long', rootId: 'c', title: long, rootText: long }),
  ];
  await seedRecords(
    page,
    maps.map((map) => envelopeOf(map)),
  );
  await seedTheme(page, 'light');
  await page.goto('/');
  await expect(page.getByRole('listitem').getByRole('link')).toHaveCount(maps.length);
  await expect(page.getByText(long, { exact: true })).toBeVisible();
  await expect(signOut(page)).toBeVisible();
  await measure(page, 'library');
  expect(await expected.noise()).toEqual([]);
});

test('narrow-pages: the settings page does not scroll horizontally at 390 px', async ({ page }) => {
  const expected = collectExpectedResponses(page, []);
  await seedTheme(page, 'light');
  await page.goto('/settings');
  await expect(heading(page, '模型设置')).toBeVisible();
  await expect(signOut(page)).toBeVisible();
  await measure(page, 'settings');
  expect(await expected.noise()).toEqual([]);
});

test('narrow-pages: the admin page does not scroll horizontally at 390 px', async ({
  adminPage,
  playwright,
  baseURL,
}) => {
  const expected = collectExpectedResponses(adminPage, []);
  // 64 characters, the longest name registration accepts (auth.ts validateCredentials).
  const username = `${unbroken()}${unbroken()}`;
  if (baseURL === undefined) throw new Error('Missing Playwright baseURL');
  const registration = await playwright.request.newContext({ baseURL });
  try {
    const response = await registration.post('/api/auth/register', {
      data: { username, password: 'pw-test' },
    });
    expect(response.status()).toBe(201);
  } finally {
    await registration.dispose();
  }
  await adminPage.setViewportSize(PHONE);
  await seedTheme(adminPage, 'light');
  await adminPage.goto('/admin');
  const users = adminPage.getByRole('list', { name: '用户列表' });
  await expect(users.getByText(username, { exact: true })).toBeVisible();
  await expect(signOut(adminPage)).toBeVisible();
  await measure(adminPage, 'admin');
  expect(await expected.noise()).toEqual([]);
});

test('narrow-pages: the not-found page does not scroll horizontally at 390 px', async ({
  page,
}) => {
  // A regex: the document's response arrives before the page has a URL to resolve a string against.
  const expected = collectExpectedResponses(page, [{ url: /\/no-such-page/, status: 404 }]);
  await seedTheme(page, 'light');
  await page.goto('/no-such-page');
  await expect(heading(page, '找不到页面')).toBeVisible();
  await measure(page, 'not-found');
  expect(await expected.noise()).toEqual([]);
});

test('narrow-pages: an unknown map does not scroll horizontally at 390 px', async ({ page }) => {
  const expected = collectExpectedResponses(page, [
    { url: '/api/maps/does-not-exist', status: 404 },
  ]);
  await seedTheme(page, 'light');
  await page.goto('/maps/does-not-exist');
  await expect(heading(page, '找不到这张导图')).toBeVisible();
  await measure(page, 'map-not-found');
  expect(await expected.noise()).toEqual([]);
});

// The envelope parses but its map does not, so the repository rejects the read and the editor
// shows its error row (http-map-repository.ts, MapEditor.tsx). seedRecords cannot store such a
// record: the PUT validates the envelope.
test('narrow-pages: an unreadable map does not scroll horizontally at 390 px', async ({ page }) => {
  const expected = collectExpectedResponses(page, []);
  await routeGet(page, '/api/maps/unreadable', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ schemaVersion: 1, map: {} }),
    }),
  );
  await seedTheme(page, 'light');
  await page.goto('/maps/unreadable');
  await expect(heading(page, '无法打开这张导图')).toBeVisible();
  await measure(page, 'map-unreadable');
  expect(await expected.noise()).toEqual([]);
});

test('narrow-pages: /admin as a non-administrator does not scroll horizontally at 390 px', async ({
  page,
}) => {
  const expected = collectExpectedResponses(page, [{ url: '/api/admin/users', status: 403 }]);
  await seedTheme(page, 'light');
  await page.goto('/admin');
  await expect(heading(page, '无权访问')).toBeVisible();
  await expect(signOut(page)).toBeVisible();
  await measure(page, 'admin-forbidden');
  expect(await expected.noise()).toEqual([]);
});

test('narrow-pages: the library list failure does not scroll horizontally at 390 px', async ({
  page,
}) => {
  const expected = collectExpectedResponses(page, [{ url: '/api/maps', status: 500 }]);
  await fail(page, '/api/maps');
  await seedTheme(page, 'light');
  await page.goto('/');
  await expect(heading(page, '无法读取导图列表')).toBeVisible();
  await expect(signOut(page)).toBeVisible();
  await measure(page, 'list-failure');
  expect(await expected.noise()).toEqual([]);
});
