import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { MindMap } from '../src/contexts/map/domain/types';
import { readRelay, relayChat } from './support/chat-relay';
import { boxOf } from './support/context-menu';
import { bringToTop, openSeeded, region, ROOT, select, selectedIds } from './support/drawer';
import { collectExpectedResponses } from './support/expected-responses';
import { holdAi } from './support/hold-ai';
import { entry, more, overflow } from './support/overflow-menu';
import { test } from './support/session';
import { expectContainedTab } from './support/tab-walk';
import { seedTheme } from './support/theme';

// Task 10.3a (design D13 "What a drawer blocks", "Drawer focus and closing"; spec
// responsive-viewing "Chat and note are modal full-width drawers, one at a time"; fixture #701
// Revision 1). Below 640 px the chat panel is a drawer over the canvas area only: the header row
// and the editor notice stay operable above it, the canvas outside it is inert, and it closes by
// 关闭对话, by Escape pressed inside it and by a press on the canvas area outside it, each leaving
// focus on the canvas. What jsdom cannot show is read here at 390 x 844: the layout, Tab, hit
// testing, and 停止生成 above the open drawer while a mock session is held (Import at the network,
// as editor-narrow-header.spec.ts holds it; Chat after its first op by the relay). At 768 px and
// 1280 px the chat panel stays docked. Every test rejects any console error, warning or page error.

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const PHONE = { width: 390, height: 844 };
// Layout boxes are fractional; one pixel absorbs sub-pixel rounding.
const TOLERANCE = 1;
const PASTED = '读书笔记 drawer-701\n每专注二十五分钟，休息五分钟。\n四轮之后长休息一次。';

function mapOf(id: string): MindMap {
  return {
    id,
    title: '窄屏对话',
    createdAt: '2026-12-17T09:00:00.000Z',
    updatedAt: '2026-12-17T10:00:00.000Z',
    roots: [ROOT],
  };
}

const banner = (page: Page) => page.getByRole('banner');
const drawer = (page: Page) => page.getByRole('dialog', { name: '对话', exact: true });
const docked = (page: Page) => page.getByRole('complementary', { name: '对话', exact: true });
const closeChat = (page: Page) => drawer(page).getByRole('button', { name: '关闭对话' });
const composer = (page: Page) =>
  drawer(page).getByRole('textbox', { name: '对话消息', exact: true });
const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
const notice = (page: Page) => page.locator('[role="alert"][data-level]');
const CHAT_DRAWER = '[role="dialog"][aria-label="对话"]';

async function openNewMap(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByText('还没有导图')).toBeVisible();
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveText(['新导图']);
}

// Opens the drawer from 更多 and waits until the menu is gone and focus sits inside the drawer.
async function openDrawer(page: Page): Promise<void> {
  await more(page).click();
  await entry(page, '对话').click();
  await expect(overflow(page)).toHaveCount(0);
  await expect(drawer(page)).toBeVisible();
  await expect
    .poll(() => drawer(page).evaluate((element) => element.contains(document.activeElement)))
    .toBe(true);
}

// After 停止生成 focus is inside the drawer, so Escape closes it with focus on the canvas.
async function expectEscapeFromDrawer(page: Page): Promise<void> {
  await expect
    .poll(() => drawer(page).evaluate((element) => element.contains(document.activeElement)))
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toHaveCount(0);
  await expect(region(page)).toBeFocused();
}

test.describe('chat-drawer', () => {
  let quietEnd: () => Promise<void>;
  test.beforeEach(async ({ page }) => {
    const collector = collectExpectedResponses(page, []);
    quietEnd = async () => {
      expect(await collector.noise()).toEqual([]);
    };
    await page.setViewportSize(PHONE);
  });

  test('is 390 px wide below the header row, over part of a canvas that keeps its width', async ({
    page,
  }) => {
    await openSeeded(page, mapOf('drawer-layout'));
    await openDrawer(page);
    await expect(composer(page)).toBeFocused();
    await expect(docked(page)).toHaveCount(0);
    const sheet = await boxOf(drawer(page));
    const header = await boxOf(banner(page));
    const canvas = await boxOf(region(page));
    expect(Math.abs(sheet.x)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(sheet.width - PHONE.width)).toBeLessThanOrEqual(TOLERANCE);
    expect(sheet.y).toBeGreaterThanOrEqual(header.y + header.height - TOLERANCE);
    expect(canvas.y).toBeLessThan(sheet.y - 100);
    expect(Math.abs(sheet.y + sheet.height - PHONE.height)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(canvas.width - PHONE.width)).toBeLessThanOrEqual(TOLERANCE);
    await page.screenshot({ path: `${EVIDENCE}/701-chat-drawer-open.png` });
    await quietEnd();
  });

  test('shows the dark tokens', async ({ page }) => {
    await seedTheme(page, 'dark');
    await openSeeded(page, mapOf('drawer-dark'));
    await openDrawer(page);
    await expect(page.locator('html')).toHaveClass('dark');
    await page.screenshot({ path: `${EVIDENCE}/701-chat-drawer-dark.png` });
    await quietEnd();
  });

  test('leaves the overflow menu operable, and Escape there or in the header keeps it open', async ({
    page,
  }) => {
    await openSeeded(page, mapOf('drawer-menu'));
    await openDrawer(page);
    await more(page).click();
    await expect(overflow(page).getByRole('menuitem')).toHaveText([
      '对话',
      '备注',
      '模型设置',
      '退出登录',
      '视图与操作',
      '导出',
      '版本',
    ]);
    await expect(drawer(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(overflow(page)).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    await page.getByRole('link', { name: '返回导图列表' }).focus();
    await page.keyboard.press('Escape');
    await expect(drawer(page)).toBeVisible();
    await quietEnd();
  });

  test('leaves the notice operable above it, and 关闭提示 keeps it open', async ({ page }) => {
    await openSeeded(page, mapOf('drawer-notice'));
    await select(page, 'r');
    await page.keyboard.press('Delete');
    await expect(notice(page)).toBeVisible();
    await openDrawer(page);
    await expect(notice(page)).toBeVisible();
    await notice(page).getByRole('button', { name: '关闭提示' }).click();
    await expect(notice(page)).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    await quietEnd();
  });

  test('closes by 关闭对话, by Escape inside it and by a press outside, which selects nothing', async ({
    page,
  }) => {
    await openSeeded(page, mapOf('drawer-close'));
    await select(page, 'n1');
    const target = await bringToTop(page, 'r');

    await openDrawer(page);
    await closeChat(page).click();
    await expect(drawer(page)).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    expect(await selectedIds(page)).toEqual(['n1']);

    await openDrawer(page);
    await composer(page).focus();
    await page.keyboard.press('Escape');
    await expect(drawer(page)).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    expect(await selectedIds(page)).toEqual(['n1']);

    await openDrawer(page);
    expect(target.y).toBeLessThan((await boxOf(drawer(page))).y);
    await page.mouse.click(target.x, target.y);
    await expect(drawer(page)).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    expect(await selectedIds(page)).toEqual(['n1']);
    await quietEnd();
  });

  // On an empty map, so the topic form shows: it is below the header row, part of the canvas area.
  test('keeps Tab and Shift+Tab off the canvas, the topic form and the note card while it is open', async ({
    page,
  }) => {
    await openNewMap(page);
    await expect(page.getByRole('form', { name: '生成导图' })).toBeVisible();
    await openDrawer(page);
    await expectContainedTab(page, CHAT_DRAWER);
    // Again with the root selected: below 640 px that opens neither the note card nor the note
    // drawer, so no note UI can take focus.
    await closeChat(page).click();
    await page.locator('.react-flow__node').first().click();
    await expect(page.getByRole('complementary', { name: '备注' })).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: '备注' })).toHaveCount(0);
    await openDrawer(page);
    await expectContainedTab(page, CHAT_DRAWER);
    await quietEnd();
  });

  test('a press on the topic form closes it and does nothing else', async ({ page }) => {
    await openNewMap(page);
    const topic = page
      .getByRole('form', { name: '生成导图' })
      .getByRole('textbox', { name: '主题' });
    await topic.fill('学习 TypeScript');
    await openDrawer(page);
    const field = await boxOf(topic);
    await page.mouse.click(field.x + field.width / 2, field.y + field.height / 2);
    await expect(drawer(page)).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    await expect(topic).not.toBeFocused();
    await expect(topic).toHaveValue('学习 TypeScript');
    await page.waitForTimeout(500);
    await expect(stop(page)).toHaveCount(0);
    await expect(page.locator('.react-flow__node')).toHaveText(['新导图']);
    await quietEnd();
  });

  test('a running import is stopped from the header row with the drawer open', async ({ page }) => {
    const release = await holdAi(page, '/api/ai/import');
    await openNewMap(page);
    await page
      .getByRole('radiogroup', { name: '输入方式' })
      .getByRole('radio', { name: '粘贴文本' })
      .check();
    await page.getByRole('textbox', { name: '粘贴文本' }).fill(PASTED);
    await page.getByRole('button', { name: '导入', exact: true }).click();
    await expect(stop(page)).toBeVisible();
    await openDrawer(page);
    await expect(composer(page)).toBeDisabled();
    await expect(closeChat(page)).toBeFocused();
    await stop(page).click();
    await expect(stop(page)).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    release();
    await page.waitForTimeout(1000);
    await expect(page.locator('.react-flow__node')).toHaveText(['新导图']);
    await expect(drawer(page)).toBeVisible();
    await expectEscapeFromDrawer(page);
    await quietEnd();
  });

  test('a running chat turn is stopped from the header row with the drawer open', async ({
    page,
  }) => {
    await page.addInitScript(relayChat);
    await openSeeded(page, mapOf('drawer-chat-stop'));
    await openDrawer(page);
    await composer(page).fill('mock:edit-all');
    await drawer(page).getByRole('button', { name: '发送', exact: true }).click();
    await expect(page.locator('.react-flow__node', { hasText: '新想法' })).toBeVisible();
    await expect(stop(page)).toBeVisible();
    // The server has sent the whole turn; the relay holds everything after the first op.
    await expect.poll(() => readRelay(page)).toEqual(['done']);
    await stop(page).click();
    await expect(stop(page)).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    const turn = drawer(page)
      .getByRole('list', { name: '对话记录', exact: true })
      .getByRole('listitem')
      .first();
    await expect(turn.getByText('已停止', { exact: true })).toBeVisible();
    await expect.poll(() => readRelay(page)).toContain('abort');
    await expectEscapeFromDrawer(page);
    await quietEnd();
  });

  // Task 8.3 (fixture #696 Revision 1): 关闭提示 unmounts under focus; focus moves to the composer,
  // so Escape still closes the drawer.
  test('a chat failure shows in the drawer, and after its 关闭提示 Escape still closes it', async ({
    page,
  }) => {
    await openSeeded(page, mapOf('drawer-chat-failure'));
    await openDrawer(page);
    await composer(page).fill('mock:refused');
    // This can be the run's first chat request, which pays the route's cold compile under
    // `next dev`; waiting for the response leaves that to the test timeout, not the 5 s expect.
    const responded = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/ai/chat' &&
        response.request().method() === 'POST',
    );
    await drawer(page).getByRole('button', { name: '发送', exact: true }).click();
    await responded;
    const failure = drawer(page).getByRole('alert');
    await expect(failure.getByText('对话失败：AI 拒绝了这个请求，请换个说法')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await failure.getByRole('button', { name: '关闭提示', exact: true }).click();
    await expect(failure).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
    await expectEscapeFromDrawer(page);
    await quietEnd();
  });

  test.describe('on a touch screen', () => {
    test.use({ hasTouch: true });

    // Base UI turns a downward swipe into a close request; the drawer refuses it.
    test('a swipe down the drawer leaves it open', async ({ page }) => {
      await openSeeded(page, mapOf('drawer-swipe'));
      await openDrawer(page);
      const handle = await boxOf(drawer(page).getByRole('heading', { name: '对话' }));
      const x = Math.round(handle.x + 10);
      const y = Math.round(handle.y + handle.height / 2);
      const touch = await page.context().newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y }],
      });
      for (let step = 1; step <= 10; step += 1)
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: y + step * 45 }],
        });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(1000);
      await expect(drawer(page)).toBeVisible();
      await quietEnd();
    });
  });

  for (const width of [768, 1280]) {
    test(`stays docked beside the canvas at ${String(width)} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openSeeded(page, mapOf(`drawer-docked-${String(width)}`));
      await page.getByRole('button', { name: '对话', exact: true }).click();
      await expect(docked(page)).toBeVisible();
      await expect(drawer(page)).toHaveCount(0);
      await expect(page.locator('[inert]')).toHaveCount(0);
      const panel = await boxOf(docked(page));
      const canvas = await boxOf(region(page));
      expect(Math.abs(panel.x - (canvas.x + canvas.width))).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(panel.x + panel.width - width)).toBeLessThanOrEqual(TOLERANCE);
      await quietEnd();
    });
  }
});

for (const theme of ['light', 'dark'] as const) {
  test('Chat shortcut on the canvas and in the composer (' + theme + ')', async ({ page }) => {
    const errors = collectExpectedResponses(page, []);
    await seedTheme(page, theme);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openSeeded(page, mapOf('chat-shortcut'));
    for (const width of [1280, 390]) {
      if (width === 390) await page.setViewportSize(PHONE);
      const panel = width === 390 ? drawer(page) : docked(page);
      await region(page).focus();
      await page.keyboard.press('Control+/');
      await expect(panel).toBeVisible();
      await expect(overflow(page)).toHaveCount(0);
      const input = panel.getByRole('textbox', { name: '对话消息' });
      if (width === 390) await expect(input).toBeFocused();
      else await input.focus();
      await page.screenshot({
        path: EVIDENCE + '/725-chat-' + String(width) + '-' + theme + '.png',
      });
      await page.keyboard.press('Meta+/');
      await expect(panel).toHaveCount(0);
      await expect(region(page)).toBeFocused();
    }
    expect(await errors.noise()).toEqual([]);
  });
}
