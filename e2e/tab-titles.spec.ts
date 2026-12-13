import { expect, type Page, type Route } from '@playwright/test';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';

// Task 3.3 (design D12, spec page-states "Each page sets its browser tab title"). The default
// `page` fixture is a fresh regular account; `adminPage` is the shared administrator, so no map is
// seeded into it. Every "keeps its title" check first shows the state it names.

const LIST_PATH = '/api/maps';
const USERS_PATH = '/api/admin/users';
const LIBRARY_TITLE = '导图列表 · MindSprout';
const ADMIN_TITLE = '管理后台 · MindSprout';
const APP_TITLE = 'MindSprout';

function seededMap(id: string, title: string) {
  const at = '2026-11-05T09:00:00.000Z';
  const roots = [{ id: `${id}-root`, text: `${title} 的根`, children: [] }];
  return { id, title, createdAt: at, updatedAt: at, roots };
}

// Only the GET of the exact pathname is answered by `handle`; anything else goes on.
async function routeGet(page: Page, path: string, handle: (route: Route) => Promise<void>) {
  await page.route(
    (url) => url.pathname === path,
    (route) => (route.request().method() === 'GET' ? handle(route) : route.fallback()),
  );
}

// Development StrictMode issues a read twice; every held read waits for the one release.
async function hold(page: Page, path: string): Promise<() => void> {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await routeGet(page, path, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

function fail(page: Page, path: string): Promise<void> {
  return routeGet(page, path, (route) => route.fulfill({ status: 500, body: '' }));
}

function responseOf(page: Page, path: string) {
  return page.waitForResponse((response) => new URL(response.url()).pathname === path);
}

test('tab-titles: The sign-in and registration pages carry their titles', async ({ page }) => {
  const expected = collectExpectedResponses(page, []);
  await page.context().clearCookies();
  await page.goto('/login');
  await expect(page.getByRole('form', { name: '登录', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('登录 · MindSprout');
  await page.goto('/register');
  await expect(page.getByRole('form', { name: '注册', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('注册 · MindSprout');
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: The library, settings and admin pages carry their titles', async ({
  adminPage,
}) => {
  const expected = collectExpectedResponses(adminPage, []);
  await adminPage.goto('/');
  await expect(adminPage.getByRole('region', { name: '导图列表' })).toBeVisible();
  await expect(adminPage).toHaveTitle(LIBRARY_TITLE);
  await adminPage.goto('/settings');
  await expect(adminPage.getByTestId('settings-ready')).toBeVisible();
  await expect(adminPage).toHaveTitle('模型设置 · MindSprout');
  await adminPage.goto('/admin');
  await expect(adminPage.getByRole('list', { name: '用户列表' })).toBeVisible();
  await expect(adminPage).toHaveTitle(ADMIN_TITLE);
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: The library keeps its title while its list loads', async ({ page }) => {
  const expected = collectExpectedResponses(page, []);
  const release = await hold(page, LIST_PATH);
  try {
    await page.goto('/');
    await expect(page.getByText('正在加载导图…', { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(LIBRARY_TITLE);
  } finally {
    release();
  }
  await expect(page.getByRole('region', { name: '导图列表' })).toBeVisible();
  await expect(page).toHaveTitle(LIBRARY_TITLE);
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: The library keeps its title when its list cannot be read', async ({ page }) => {
  const expected = collectExpectedResponses(page, [{ url: LIST_PATH, status: 500 }]);
  await fail(page, LIST_PATH);
  const failed = responseOf(page, LIST_PATH);
  await page.goto('/');
  expect((await failed).status()).toBe(500);
  await expect(page.getByRole('alert').filter({ hasText: '无法读取导图列表' })).toBeVisible();
  await expect(page).toHaveTitle(LIBRARY_TITLE);
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: The admin page keeps its title for a non-administrator', async ({ page }) => {
  const expected = collectExpectedResponses(page, [{ url: USERS_PATH, status: 403 }]);
  const refused = responseOf(page, USERS_PATH);
  await page.goto('/admin');
  expect((await refused).status()).toBe(403);
  await expect(page.getByRole('heading', { name: '无权访问', exact: true })).toBeVisible();
  await expect(page).toHaveTitle(ADMIN_TITLE);
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: The admin page keeps its title while its list loads', async ({ adminPage }) => {
  const expected = collectExpectedResponses(adminPage, []);
  const release = await hold(adminPage, USERS_PATH);
  try {
    await adminPage.goto('/admin');
    await expect(adminPage.getByText('正在读取用户列表', { exact: true })).toBeVisible();
    await expect(adminPage).toHaveTitle(ADMIN_TITLE);
  } finally {
    release();
  }
  await expect(adminPage.getByRole('list', { name: '用户列表' })).toBeVisible();
  await expect(adminPage).toHaveTitle(ADMIN_TITLE);
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: The admin page keeps its title when its list cannot be read', async ({
  adminPage,
}) => {
  const expected = collectExpectedResponses(adminPage, [{ url: USERS_PATH, status: 500 }]);
  await fail(adminPage, USERS_PATH);
  const failed = responseOf(adminPage, USERS_PATH);
  await adminPage.goto('/admin');
  expect((await failed).status()).toBe(500);
  await expect(adminPage.getByRole('alert').filter({ hasText: '无法读取用户列表' })).toBeVisible();
  await expect(adminPage).toHaveTitle(ADMIN_TITLE);
  expect(await expected.noise()).toEqual([]);
});

// A first navigation has no page URL to resolve a string against, so document paths are regexes.
test('tab-titles: A signed-in visit to an unknown route shows MindSprout', async ({ page }) => {
  const expected = collectExpectedResponses(page, [{ url: /\/no-such-page/, status: 404 }]);
  const response = await page.goto('/no-such-page');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: '找不到页面', exact: true })).toBeVisible();
  await expect(page).toHaveTitle(APP_TITLE);
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: A signed-out visit to a native-auth child path shows MindSprout', async ({
  page,
}) => {
  const expected = collectExpectedResponses(page, [
    { url: /\/native-auth\/login\/child/, status: 404 },
  ]);
  await page.context().clearCookies();
  const response = await page.goto('/native-auth/login/child');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: '找不到页面', exact: true })).toBeVisible();
  await expect(page).toHaveTitle(APP_TITLE);
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: An unknown map id shows MindSprout', async ({ page }) => {
  const expected = collectExpectedResponses(page, [
    { url: '/api/maps/does-not-exist', status: 404 },
  ]);
  await page.goto('/maps/does-not-exist');
  await expect(page.getByRole('heading', { name: '找不到这张导图', exact: true })).toBeVisible();
  await expect(page).toHaveTitle(APP_TITLE);
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: A map still loading shows MindSprout, then its own title', async ({ page }) => {
  const expected = collectExpectedResponses(page, []);
  await seedRecords(page, [envelopeOf(seededMap('loading-map', '读书笔记'))]);
  const release = await hold(page, '/api/maps/loading-map');
  try {
    await page.goto('/maps/loading-map');
    await expect(page.getByText('正在打开…', { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(APP_TITLE);
  } finally {
    release();
  }
  await expect(page.getByTestId('editor-title')).toHaveText('读书笔记');
  await expect(page).toHaveTitle('读书笔记 · MindSprout');
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: Soft navigation between the editor and the library swaps the title', async ({
  page,
}) => {
  const expected = collectExpectedResponses(page, []);
  await seedRecords(page, [
    envelopeOf(seededMap('first-map', '读书笔记')),
    envelopeOf(seededMap('second-map', '方案提纲')),
  ]);
  await page.goto('/maps/first-map');
  await expect(page.getByTestId('editor-title')).toHaveText('读书笔记');
  await expect(page).toHaveTitle('读书笔记 · MindSprout');
  // Any document request from here on means a navigation was not a soft one.
  const documents: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'document') documents.push(request.url());
  });

  await page.getByRole('link', { name: '返回导图列表', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: '方案提纲', exact: true })).toBeVisible();
  await expect(page).toHaveTitle(LIBRARY_TITLE);

  const release = await hold(page, '/api/maps/second-map');
  try {
    await page.getByRole('link', { name: '方案提纲', exact: true }).click();
    await expect(page).toHaveURL('/maps/second-map');
    await expect(page.getByText('正在打开…', { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(APP_TITLE);
  } finally {
    release();
  }
  await expect(page.getByTestId('editor-title')).toHaveText('方案提纲');
  await expect(page).toHaveTitle('方案提纲 · MindSprout');
  expect(documents).toEqual([]);
  expect(await expected.noise()).toEqual([]);
});

test('tab-titles: A map renamed in the library opens with its new title', async ({ page }) => {
  const expected = collectExpectedResponses(page, []);
  await seedRecords(page, [envelopeOf(seededMap('renamed-map', '新导图'))]);
  await page.goto('/');
  await page.getByRole('button', { name: '重命名 新导图', exact: true }).click();
  const form = page.getByRole('form', { name: '重命名 新导图', exact: true });
  await form.getByRole('textbox', { name: '标题', exact: true }).fill('我的计划');
  await form.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveTitle(LIBRARY_TITLE);

  await page.getByRole('link', { name: '我的计划', exact: true }).click();
  await expect(page).toHaveURL('/maps/renamed-map');
  await expect(page.getByTestId('editor-title')).toHaveText('我的计划');
  await expect(page).toHaveTitle('我的计划 · MindSprout');
  expect(await expected.noise()).toEqual([]);
});
