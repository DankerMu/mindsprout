import * as fs from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import type { MindMap } from '../src/contexts/map/domain/types';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { blockAppScripts, declaredColor, seedTheme } from './support/theme';

// Evidence for #697 (task 9.1, design D5). Spec theme: "The session menu holds a three-state
// theme switch", "The choice is remembered in the browser", "No page paints in the wrong theme
// first", "Pages without the session menu have no theme switch". seedTheme is an init script that
// re-runs on every hard load, so a choice that must survive a reload is made by a click.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const STATES = ['浅色', '深色', '跟随系统'];
const ANY_STATE = /^(浅色|深色|跟随系统)$/;
const MAP: MindMap = {
  id: 'theme-switch',
  title: '主题切换',
  createdAt: '2026-12-17T09:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
  roots: [{ id: 'r', text: '中心主题', children: [] }],
};

const html = (page: Page) => page.locator('html');
const themes = (page: Page) => page.getByRole('radiogroup', { name: '主题', exact: true });
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('theme'));

// The three states in order, with exactly the named one checked.
async function expectMarked(page: Page, label: string) {
  const group = themes(page);
  await expect(group.locator('label')).toHaveText(STATES);
  await expect(group.getByRole('radio')).toHaveCount(3);
  for (const state of STATES) {
    const radio = group.getByRole('radio', { name: state, exact: true });
    if (state === label) await expect(radio).toBeChecked();
    else await expect(radio).not.toBeChecked();
  }
}

// The radio circle is visually hidden under its label, so the user presses the label.
async function choose(page: Page, label: string) {
  await themes(page).getByText(label, { exact: true }).click();
}

async function expectNoSwitch(page: Page) {
  await expect(page.getByRole('radio', { name: ANY_STATE })).toHaveCount(0);
  await expect(themes(page)).toHaveCount(0);
}

async function openLibrary(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '新建导图', exact: true })).toBeVisible();
}

test.describe('theme switch', () => {
  test('the library, an editor, the settings page and the admin page each offer the three states', async ({
    page,
    adminPage,
  }) => {
    const expected = collectExpectedResponses(page, []);
    const expectedAdmin = collectExpectedResponses(adminPage, []);
    await seedRecords(page, [envelopeOf(MAP)]);

    await openLibrary(page);
    await expectMarked(page, '跟随系统');
    await page.goto(`/maps/${MAP.id}`);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expectMarked(page, '跟随系统');
    await page.goto('/settings');
    await expect(page.getByTestId('settings-ready')).toBeVisible();
    await expectMarked(page, '跟随系统');
    await adminPage.goto('/admin');
    await expect(adminPage.getByRole('list', { name: '用户列表' })).toBeVisible();
    await expectMarked(adminPage, '跟随系统');

    expect(await expected.noise()).toEqual([]);
    expect(await expectedAdmin.noise()).toEqual([]);
  });

  test('a 深色 choice on a light system survives a reload, dark from the first paint', async ({
    page,
    context,
  }) => {
    const expected = collectExpectedResponses(page, []);
    await seedRecords(page, [envelopeOf(MAP)]);
    await page.emulateMedia({ colorScheme: 'light' });
    await openLibrary(page);
    await expectMarked(page, '跟随系统');
    await expect(html(page)).toHaveClass('light');
    await page.screenshot({ path: `${EVIDENCE}/697-theme-switch-light.png`, fullPage: true });

    await choose(page, '深色');
    await expect(html(page)).toHaveClass('dark');
    await expectMarked(page, '深色');
    expect(await stored(page)).toBe('dark');

    // First paint: a second tab of the same browser shares the stored choice; its refused script
    // chunks log resource errors, so it carries no noise collector.
    const probe = await context.newPage();
    await probe.emulateMedia({ colorScheme: 'light' });
    const refused = await blockAppScripts(probe);
    await probe.goto('/');
    expect(refused(), 'script chunks refused').toBeGreaterThan(0);
    expect(await probe.evaluate(() => document.documentElement.className)).toBe('dark');
    await probe.close();

    await page.reload();
    await expect(page.getByRole('button', { name: '新建导图', exact: true })).toBeVisible();
    await expect(html(page)).toHaveClass('dark');
    await expectMarked(page, '深色');
    // After the reload, so no colour transition from the switch is still running.
    await page.screenshot({ path: `${EVIDENCE}/697-theme-switch-dark.png`, fullPage: true });

    await page.goto(`/maps/${MAP.id}`);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(html(page)).toHaveClass('dark');
    await expectMarked(page, '深色');
    // React Flow's colour mode class on the canvas.
    const canvas = page.locator('.react-flow');
    await expect(canvas).toHaveClass(/(^|\s)dark(\s|$)/);
    await expect(canvas).not.toHaveClass(/(^|\s)light(\s|$)/);
    await page.locator('.react-flow__node[data-id="r"]').click({ button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem').first()).toBeVisible();
    await expect(menu).toHaveCSS('background-color', declaredColor('dark', 'background'));
    await expect(menu).toHaveCSS('color', declaredColor('dark', 'foreground'));
    expect(await expected.noise()).toEqual([]);
  });

  test('跟随系统 after a stored 深色 on a light system shows the light theme', async ({ page }) => {
    const expected = collectExpectedResponses(page, []);
    await seedTheme(page, 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await openLibrary(page);
    await expect(html(page)).toHaveClass('dark');
    await expectMarked(page, '深色');

    await choose(page, '跟随系统');
    await expect(html(page)).toHaveClass('light');
    await expectMarked(page, '跟随系统');
    expect(await stored(page)).toBe('system');
    expect(await expected.noise()).toEqual([]);
  });

  test('with 深色 stored on a light system, the not-found and map status pages are dark with no switch', async ({
    page,
  }) => {
    const expected = collectExpectedResponses(page, [
      { url: /\/no-such-page/, status: 404 },
      { url: /\/api\/maps\/does-not-exist/, status: 404 },
    ]);
    // Regex declarations: a string one resolves against page.url(), still about:blank when the
    // first document answers.
    await seedTheme(page, 'dark');
    await page.emulateMedia({ colorScheme: 'light' });

    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { name: '找不到页面', exact: true })).toBeVisible();
    await expect(html(page)).toHaveClass('dark');
    await expectNoSwitch(page);

    await page.goto('/maps/does-not-exist');
    await expect(page.getByRole('heading', { name: '找不到这张导图', exact: true })).toBeVisible();
    await expect(html(page)).toHaveClass('dark');
    await expectNoSwitch(page);
    expect(await expected.noise()).toEqual([]);
  });

  test('with 深色 stored on a light system, /login is dark with no switch', async ({ page }) => {
    const expected = collectExpectedResponses(page, []);
    await page.context().clearCookies();
    await seedTheme(page, 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/login');
    await expect(page.getByRole('form', { name: '登录', exact: true })).toHaveAttribute(
      'data-hydrated',
      'true',
    );
    await expect(html(page)).toHaveClass('dark');
    await expectNoSwitch(page);
    expect(await expected.noise()).toEqual([]);
  });

  test('with no stored choice on a dark system, /register is dark with no switch', async ({
    page,
  }) => {
    const expected = collectExpectedResponses(page, []);
    await page.context().clearCookies();
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/register');
    await expect(page.getByRole('form', { name: '注册', exact: true })).toHaveAttribute(
      'data-hydrated',
      'true',
    );
    await expect(html(page)).toHaveClass('dark');
    expect(await stored(page)).toBeNull();
    await expectNoSwitch(page);
    expect(await expected.noise()).toEqual([]);
  });

  test('a fresh browser context follows the system although another one chose 深色', async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    const expected = collectExpectedResponses(page, []);
    await page.emulateMedia({ colorScheme: 'light' });
    await openLibrary(page);
    await choose(page, '深色');
    await expect(html(page)).toHaveClass('dark');
    expect(await stored(page)).toBe('dark');

    // The same account in a browser that holds no theme choice.
    if (baseURL === undefined) throw new Error('Missing Playwright baseURL');
    const fresh = await browser.newContext({ baseURL, colorScheme: 'light' });
    try {
      await fresh.addCookies(await context.cookies());
      const other = await fresh.newPage();
      const expectedOther = collectExpectedResponses(other, []);
      await openLibrary(other);
      await expect(html(other)).toHaveClass('light');
      await expectMarked(other, '跟随系统');
      expect(await stored(other)).toBeNull();
      expect(await expectedOther.noise()).toEqual([]);
    } finally {
      await fresh.close();
    }
    expect(await expected.noise()).toEqual([]);
  });

  test('sign-out keeps the choice: /login is dark after a reload', async ({ page }) => {
    const expected = collectExpectedResponses(page, []);
    await page.emulateMedia({ colorScheme: 'light' });
    await openLibrary(page);
    await choose(page, '深色');
    await expect(html(page)).toHaveClass('dark');

    await page.getByRole('button', { name: '退出登录', exact: true }).click();
    await expect(page).toHaveURL('/login');
    await page.reload();
    await expect(page.getByRole('form', { name: '登录', exact: true })).toHaveAttribute(
      'data-hydrated',
      'true',
    );
    await expect(html(page)).toHaveClass('dark');
    expect(await stored(page)).toBe('dark');
    await expectNoSwitch(page);
    expect(await expected.noise()).toEqual([]);
  });

  // The switch must not push the editor header onto another row at the narrowest width that still
  // shows the whole session menu (below 640 px is responsive-viewing's overflow menu). The e2e
  // usernames are long random ids; the items are centred in the row, so centres are compared.
  test('at 640 x 480 the editor session menu with the switch stays one row', async ({
    page,
    session,
  }) => {
    const expected = collectExpectedResponses(page, []);
    await seedRecords(page, [envelopeOf(MAP)]);
    await page.setViewportSize({ width: 640, height: 480 });
    await page.goto(`/maps/${MAP.id}`);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    const username = page.getByTestId('session-username');
    await expect(username).toHaveText(session.username);
    await expect(username).toHaveAttribute('title', session.username);

    const centre = async (locator: Locator) => {
      const box = await locator.boundingBox();
      if (box === null) throw new Error('missing session menu geometry');
      return box.y + box.height / 2;
    };
    const row = await centre(username);
    const signOut = page.getByRole('button', { name: '退出登录', exact: true });
    expect(Math.abs((await centre(signOut)) - row)).toBeLessThanOrEqual(2);
    expect(Math.abs((await centre(themes(page))) - row)).toBeLessThanOrEqual(2);
    expect(await expected.noise()).toEqual([]);
  });
});
