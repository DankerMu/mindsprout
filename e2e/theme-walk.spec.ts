import * as fs from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import type { MindMap } from '../src/contexts/map/domain/types';
import { item, loadMap, nodeAt, open } from './support/context-menu';
import { openSeeded, ROOT, select, selectedIds } from './support/drawer';
import { collectExpectedResponses } from './support/expected-responses';
import { test } from './support/session';
import { declaredColor, seedTheme } from './support/theme';

// Task 9.2 (design D16; spec theme "Every surface has a dark appearance"; fixture #698 with
// Revision 1): one walk over every page and the editor's panels, menus, dialogs and drawers, in
// each theme, with the stored choice and the system setting agreeing. At every stop the body
// paints the background and foreground tokens; each popup's own surface paints the token its
// vendored component names. Token checks are soft, so one run lists every off-token surface; every
// test then rejects any console error, warning or page error. The screenshots are the change's
// dark-mode evidence.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const PHONE = { width: 390, height: 844 };
type Theme = 'light' | 'dark';

// Paints `background` (the token named) under `foreground` text.
async function expectTokens(surface: Locator, theme: Theme, background = 'background') {
  await expect.soft(surface).toHaveCSS('background-color', declaredColor(theme, background));
  await expect.soft(surface).toHaveCSS('color', declaredColor(theme, 'foreground'));
}

// One stop: the theme class on <html>, the body on the tokens, and its screenshot.
async function stop(page: Page, theme: Theme, name: string) {
  await expect(page.locator('html')).toHaveClass(theme);
  await expectTokens(page.locator('body'), theme);
  await page.screenshot({ path: `${EVIDENCE}/698-theme-walk-${theme}-${name}.png` });
}

// React Flow draws the pane in its own colour mode with --xy-background-color set to the token.
async function expectCanvas(page: Page, theme: Theme) {
  const flow = page.locator('.react-flow');
  const modes = await flow.evaluate((element) =>
    ['dark', 'light'].filter((mode) => element.classList.contains(mode)),
  );
  expect.soft(modes).toStrictEqual([theme]);
  await expect.soft(flow).toHaveCSS('background-color', declaredColor(theme, 'background'));
}

const more = (page: Page) => page.getByRole('button', { name: '更多', exact: true });
const overflow = (page: Page) => page.getByRole('menu', { name: '更多', exact: true });

async function chooseFromMore(page: Page, name: string) {
  await more(page).click();
  await overflow(page).getByRole('menuitem', { name, exact: true }).click();
  await expect(overflow(page)).toHaveCount(0);
}

// A drawer paints on its popup (drawer.tsx, `drawer-popup`); its `drawer-content` holds the text.
async function expectDrawer(drawer: Locator, theme: Theme) {
  await expect(drawer).toHaveAttribute('data-slot', 'drawer-popup');
  await expect.soft(drawer).toHaveCSS('background-color', declaredColor(theme, 'background'));
  await expect
    .soft(drawer.locator('[data-slot="drawer-content"]'))
    .toHaveCSS('color', declaredColor(theme, 'foreground'));
}

const NARROW_MAP: MindMap = {
  id: 'theme-walk-narrow',
  title: '主题巡检',
  createdAt: '2026-12-18T09:00:00.000Z',
  updatedAt: '2026-12-18T10:00:00.000Z',
  roots: [ROOT],
};

for (const theme of ['light', 'dark'] as const) {
  test.describe(`theme walk (${theme})`, () => {
    test.beforeEach(async ({ page }) => {
      await seedTheme(page, theme);
      await page.emulateMedia({ colorScheme: theme });
    });

    test('pages', async ({ page }) => {
      const expected = collectExpectedResponses(page, [
        { url: '/api/maps/does-not-exist', status: 404 },
        { url: '/no-such-page', status: 404 },
      ]);
      await page.goto('/');
      await expect(page.getByRole('button', { name: '新建导图', exact: true })).toBeVisible();
      await stop(page, theme, 'library');

      await page.goto('/settings');
      await expect(page.getByTestId('settings-ready')).toBeVisible();
      await stop(page, theme, 'settings');

      expect((await page.goto('/no-such-page'))?.status()).toBe(404);
      await expect(page.getByRole('heading', { name: '找不到页面', exact: true })).toBeVisible();
      await stop(page, theme, 'not-found');

      await page.goto('/maps/does-not-exist');
      await expect(
        page.getByRole('heading', { name: '找不到这张导图', exact: true }),
      ).toBeVisible();
      await stop(page, theme, 'map-status');

      await page.context().clearCookies();
      for (const [name, action] of [
        ['login', '登录'],
        ['register', '注册'],
      ] as const) {
        await page.goto(`/${name}`);
        await expect(page.getByRole('form', { name: action, exact: true })).toHaveAttribute(
          'data-hydrated',
          'true',
        );
        await stop(page, theme, name);
      }
      expect(await expected.noise()).toEqual([]);
    });

    // adminPage is a context of its own, so it takes the theme itself.
    test('admin page', async ({ adminPage }) => {
      const expected = collectExpectedResponses(adminPage, []);
      await seedTheme(adminPage, theme);
      await adminPage.emulateMedia({ colorScheme: theme });
      await adminPage.goto('/admin');
      await expect(adminPage.getByRole('list', { name: '用户列表' })).toBeVisible();
      await stop(adminPage, theme, 'admin');
      expect(await expected.noise()).toEqual([]);
    });

    test('editor surfaces at 1280 px', async ({ page }) => {
      const expected = collectExpectedResponses(page, []);
      await loadMap(page);
      await stop(page, theme, 'editor');
      await expectCanvas(page, theme);
      await stop(page, theme, 'canvas');

      // Before any press: a menu or a note would select the node.
      expect(await selectedIds(page)).toEqual([]);
      const node = nodeAt(page, 'a').locator('.mind-node');
      await expect(node).not.toHaveClass(/mind-node--color-/);
      await expectTokens(node, theme);
      await stop(page, theme, 'node');

      // The primary root's menu and its 设置颜色 submenu (Revision 1: there is no pane menu).
      await open(page, 'r');
      const menu = page.getByRole('menu', { name: '节点菜单', exact: true });
      await expect(menu).toHaveAttribute('data-slot', 'dropdown-menu-content');
      await expectTokens(menu, theme);
      await stop(page, theme, 'context-menu');

      await item(page, '设置颜色').click();
      const colours = page.locator('[data-slot="dropdown-menu-sub-content"]');
      await expect(colours.getByRole('menuitem', { name: '红', exact: true })).toBeVisible();
      await expectTokens(colours, theme);
      await stop(page, theme, 'color-submenu');
      // Tab closes the whole menu (ContextMenu.tsx), Escape only the submenu.
      await page.keyboard.press('Tab');
      await expect(page.getByRole('menu')).toHaveCount(0);

      await select(page, 'a');
      await expectTokens(node, theme, 'muted');
      const note = page.getByRole('complementary', { name: '备注', exact: true });
      await expect(note.getByRole('textbox', { name: '节点备注' })).toBeVisible();
      await expectTokens(note, theme);
      await stop(page, theme, 'note-panel');

      await open(page, 'a');
      await item(page, '导入文本…').click();
      const dialog = page.getByRole('dialog', { name: '导入到「A」', exact: true });
      await expect(dialog.getByRole('textbox', { name: '要导入的文本' })).toBeFocused();
      await expect(dialog).toHaveAttribute('data-slot', 'dialog-content');
      await expectTokens(dialog, theme);
      await stop(page, theme, 'import-dialog');
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
      await expect(dialog).toHaveCount(0);

      await page.getByRole('button', { name: '对话', exact: true }).click();
      const chat = page.getByRole('complementary', { name: '对话', exact: true });
      const clear = chat.getByRole('button', { name: '清空对话', exact: true });
      await expect(clear).toBeEnabled();
      await expectTokens(chat, theme);
      await stop(page, theme, 'chat-panel');

      await clear.click();
      const confirm = page.getByRole('alertdialog', {
        name: '确定清空这张导图的全部对话记录吗？',
        exact: true,
      });
      await expect(confirm).toHaveAttribute('data-slot', 'alert-dialog-content');
      await expectTokens(confirm, theme);
      await stop(page, theme, 'clear-confirm');
      await confirm.getByRole('button', { name: '取消', exact: true }).click();
      await expect(confirm).toHaveCount(0);
      expect(await expected.noise()).toEqual([]);
    });

    test('narrow surfaces at 390 px', async ({ page }) => {
      const expected = collectExpectedResponses(page, []);
      await page.setViewportSize(PHONE);
      await openSeeded(page, NARROW_MAP);
      await expectCanvas(page, theme);

      await more(page).click();
      await expect(overflow(page)).toHaveAttribute('data-slot', 'dropdown-menu-content');
      await expectTokens(overflow(page), theme);
      await stop(page, theme, 'overflow-menu');
      await page.keyboard.press('Escape');
      await expect(overflow(page)).toHaveCount(0);

      await chooseFromMore(page, '对话');
      const chat = page.getByRole('dialog', { name: '对话', exact: true });
      await expect(chat.getByRole('textbox', { name: '对话消息', exact: true })).toBeFocused();
      await expectDrawer(chat, theme);
      await stop(page, theme, 'chat-drawer');
      await chat.getByRole('button', { name: '关闭对话' }).click();
      await expect(chat).toHaveCount(0);

      await select(page, 'n2');
      await chooseFromMore(page, '备注');
      const note = page.getByRole('dialog', { name: '备注', exact: true });
      await expect(note.getByRole('textbox', { name: '节点备注', exact: true })).toBeFocused();
      await expectDrawer(note, theme);
      await stop(page, theme, 'note-drawer');
      await note.getByRole('button', { name: '关闭备注' }).click();
      await expect(note).toHaveCount(0);
      expect(await expected.noise()).toEqual([]);
    });
  });
}
