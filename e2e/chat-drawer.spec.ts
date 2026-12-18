import * as fs from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import type { MindMap, MindNode } from '../src/contexts/map/domain/types';
import { readRelay, relayChat } from './support/chat-relay';
import { nodeAt } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { holdAi } from './support/hold-ai';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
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
// Seven branches make the fitted tree tall, so some of them sit above the drawer's top edge.
const ROOT: MindNode = {
  id: 'r',
  text: '中心主题',
  children: ['一', '二', '三', '四', '五', '六', '七'].map((digit, index) => ({
    id: `n${String(index + 1)}`,
    text: `分支${digit}`,
    children: [],
  })),
};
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
const more = (page: Page) => page.getByRole('button', { name: '更多', exact: true });
const overflow = (page: Page) => page.getByRole('menu', { name: '更多', exact: true });
const entry = (page: Page, name: string) =>
  overflow(page).getByRole('menuitem', { name, exact: true });
const drawer = (page: Page) => page.getByRole('dialog', { name: '对话', exact: true });
const docked = (page: Page) => page.getByRole('complementary', { name: '对话', exact: true });
const closeChat = (page: Page) => drawer(page).getByRole('button', { name: '关闭对话' });
const composer = (page: Page) =>
  drawer(page).getByRole('textbox', { name: '对话消息', exact: true });
const region = (page: Page) => page.getByRole('region', { name: '思维导图画布', exact: true });
const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
const notice = (page: Page) => page.locator('[role="alert"][data-level]');

async function openSeeded(page: Page, id: string): Promise<void> {
  const map = mapOf(id);
  await seedRecords(page, [envelopeOf(map)]);
  await page.goto(`/maps/${map.id}`);
  await expect(page.getByTestId('editor-title')).toHaveText(map.title);
  await expect(nodeAt(page, 'n7')).toBeVisible();
}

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

async function selectedIds(page: Page): Promise<string[]> {
  return page
    .locator('.react-flow__node:has([aria-pressed="true"])')
    .evaluateAll((nodes) => nodes.map((element) => element.getAttribute('data-id') ?? ''));
}

async function select(page: Page, id: string): Promise<void> {
  await nodeAt(page, id).click();
  await expect.poll(() => selectedIds(page)).toEqual([id]);
}

async function box(locator: Locator) {
  const value = await locator.boundingBox();
  if (value === null) throw new Error('expected a laid-out element');
  return value;
}

// Where focus rests: the drawer, the header row, the notice, a part of the canvas area outside the
// drawer (the topic form, the note card, or anything else inert or in the canvas region: a node,
// the pane, a toolbar control; the first match wins, so the inert controls of the topic form and
// the note card keep their part's name) or one of the places past the end of the page's tab
// order: body (the browser's own controls), the invisible focus guard Base UI puts after a
// non-modal popup, and the Next.js development overlay of the e2e server. Anything else is
// reported by its markup.
const PLACES: readonly (readonly [string, string])[] = [
  ['drawer', '[role="dialog"][aria-label="对话"]'],
  ['header', 'header'],
  ['notice', '[role="alert"]'],
  ['topic form', 'form[aria-label="生成导图"]'],
  ['note card', 'aside[aria-label="备注"]'],
  ['canvas', '[inert], [role="region"][aria-label="思维导图画布"]'],
  ['guard', '[data-base-ui-focus-guard][aria-hidden="true"]'],
  ['dev-overlay', 'nextjs-portal'],
];

async function focusPlace(page: Page): Promise<string> {
  return page.evaluate((places) => {
    const active = document.activeElement;
    if (active === null || active === document.body) return 'body';
    const place = places.find(([, selector]) => active.closest(selector) !== null);
    return place?.[0] ?? `elsewhere: ${active.outerHTML.slice(0, 120)}`;
  }, PLACES);
}

// One pass of `key` through the page's tab order, from the focused element until focus is back on
// it: the place of every stop on the way, in order.
async function tabCycle(page: Page, key: string): Promise<string[]> {
  await page.evaluate(() => document.activeElement?.setAttribute('data-cycle-start', ''));
  const visits: string[] = [];
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press(key);
    const back = await page.evaluate(
      () => document.activeElement?.hasAttribute('data-cycle-start') === true,
    );
    if (back) {
      await page.evaluate(() =>
        document.querySelector('[data-cycle-start]')?.removeAttribute('data-cycle-start'),
      );
      return visits;
    }
    visits.push(await focusPlace(page));
  }
  throw new Error(`focus did not come back within 40 presses: ${visits.join(', ')}`);
}

// Both directions stop in the drawer and the header row, never in the canvas area, and on Base
// UI's invisible guard at most once.
async function expectContainedTab(page: Page): Promise<void> {
  for (const key of ['Tab', 'Shift+Tab']) {
    const visits = await tabCycle(page, key);
    expect(
      visits.filter(
        (place) =>
          ['canvas', 'topic form', 'note card'].includes(place) || place.startsWith('elsewhere'),
      ),
    ).toEqual([]);
    expect(visits).toContain('drawer');
    expect(visits).toContain('header');
    expect(visits.filter((place) => place === 'guard').length).toBeLessThanOrEqual(1);
  }
}

// Pans the canvas with the middle button, from blank pane, until node `id` sits in the band
// between the canvas's top edge and the note card, left of the toolbar, and returns its centre
// once a hit test there reaches the node: a spot of the canvas nothing covers.
async function bringToTop(page: Page, id: string): Promise<{ x: number; y: number }> {
  const canvas = await box(region(page));
  const start = await box(nodeAt(page, id));
  const x = Math.round(canvas.x + canvas.width / 2);
  const y = Math.round(canvas.y + canvas.height - 80);
  const distance = Math.round(start.y + start.height / 2 - (canvas.y + 36));
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x, y - distance, { steps: 10 });
  await page.mouse.up({ button: 'middle' });
  const end = await box(nodeAt(page, id));
  const centre = { x: end.x + end.width / 2, y: end.y + end.height / 2 };
  const hit = await page.evaluate(
    ({ x: left, y: top }) =>
      document.elementFromPoint(left, top)?.closest('.react-flow__node')?.getAttribute('data-id'),
    centre,
  );
  expect(hit).toBe(id);
  return centre;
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
    await openSeeded(page, 'drawer-layout');
    await openDrawer(page);
    await expect(composer(page)).toBeFocused();
    await expect(docked(page)).toHaveCount(0);
    const sheet = await box(drawer(page));
    const header = await box(banner(page));
    const canvas = await box(region(page));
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
    await openSeeded(page, 'drawer-dark');
    await openDrawer(page);
    await expect(page.locator('html')).toHaveClass('dark');
    await page.screenshot({ path: `${EVIDENCE}/701-chat-drawer-dark.png` });
    await quietEnd();
  });

  test('leaves the overflow menu operable, and Escape there or in the header keeps it open', async ({
    page,
  }) => {
    await openSeeded(page, 'drawer-menu');
    await openDrawer(page);
    await more(page).click();
    await expect(overflow(page).getByRole('menuitem')).toHaveText(['对话', '模型设置', '退出登录']);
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
    await openSeeded(page, 'drawer-notice');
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
    await openSeeded(page, 'drawer-close');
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
    expect(target.y).toBeLessThan((await box(drawer(page))).y);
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
    await expectContainedTab(page);
    // Again with the root selected, so the note card shows as well.
    await closeChat(page).click();
    await page.locator('.react-flow__node').first().click();
    await expect(page.getByRole('complementary', { name: '备注' })).toBeVisible();
    await openDrawer(page);
    await expectContainedTab(page);
    await quietEnd();
  });

  test('a press on the topic form closes it and does nothing else', async ({ page }) => {
    await openNewMap(page);
    const topic = page
      .getByRole('form', { name: '生成导图' })
      .getByRole('textbox', { name: '主题' });
    await topic.fill('学习 TypeScript');
    await openDrawer(page);
    const field = await box(topic);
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
    await openSeeded(page, 'drawer-chat-stop');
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

  test.describe('on a touch screen', () => {
    test.use({ hasTouch: true });

    // Base UI turns a downward swipe into a close request; the drawer refuses it.
    test('a swipe down the drawer leaves it open', async ({ page }) => {
      await openSeeded(page, 'drawer-swipe');
      await openDrawer(page);
      const handle = await box(drawer(page).getByRole('heading', { name: '对话' }));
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
      await openSeeded(page, `drawer-docked-${String(width)}`);
      await page.getByRole('button', { name: '对话', exact: true }).click();
      await expect(docked(page)).toBeVisible();
      await expect(drawer(page)).toHaveCount(0);
      await expect(page.locator('[inert]')).toHaveCount(0);
      const panel = await box(docked(page));
      const canvas = await box(region(page));
      expect(Math.abs(panel.x - (canvas.x + canvas.width))).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(panel.x + panel.width - width)).toBeLessThanOrEqual(TOLERANCE);
      await quietEnd();
    });
  }
});
