import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { MindMap } from '../src/contexts/map/domain/types';
import { boxOf, nodeAt } from './support/context-menu';
import { bringToTop, openSeeded, region, ROOT, select, selectedIds } from './support/drawer';
import { collectExpectedResponses } from './support/expected-responses';
import { holdAi } from './support/hold-ai';
import { chooseFromMore, entry, more, overflow } from './support/overflow-menu';
import { readRoots } from './support/seed';
import { test } from './support/session';
import { expectContainedTab } from './support/tab-walk';
import { seedTheme } from './support/theme';

// Task 10.3b (design D13 "The note in its drawer", D7; spec responsive-viewing "Chat and note are
// modal full-width drawers, one at a time" and "The note drawer opens only on request"; fixture
// #702 with Revision 1). Below 640 px the note panel is a drawer over the canvas area that opens
// only from 备注 in the overflow menu or from 编辑备注, never by selecting a node. It closes by
// 关闭备注, by Escape inside it, by a press on the canvas area outside it and by 对话 in the
// overflow menu, and each close commits a typed note as one undo step. What jsdom cannot show is
// read here at 390 x 844: the layout, Tab, hit testing, and 停止生成 above the open drawer while a
// held mock Grow runs. At 768 px and 1280 px the note panel stays docked. Every test rejects any
// console error, warning or page error.

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const PHONE = { width: 390, height: 844 };
// Layout boxes are fractional; one pixel absorbs sub-pixel rounding.
const TOLERANCE = 1;
const TYPED = '第一行';
const NOTED = '已有的备注';

function mapOf(id: string): MindMap {
  return {
    id,
    title: '窄屏备注',
    createdAt: '2026-12-17T09:00:00.000Z',
    updatedAt: '2026-12-17T10:00:00.000Z',
    roots: [
      {
        ...ROOT,
        children: ROOT.children.map((child) =>
          child.id === 'n2' ? { ...child, note: NOTED } : child,
        ),
      },
    ],
  };
}

const banner = (page: Page) => page.getByRole('banner');
const NOTE_DRAWER = '[role="dialog"][aria-label="备注"]';
const drawer = (page: Page) => page.getByRole('dialog', { name: '备注', exact: true });
const chatDrawer = (page: Page) => page.getByRole('dialog', { name: '对话', exact: true });
const docked = (page: Page) => page.getByRole('complementary', { name: '备注', exact: true });
const field = (page: Page) => drawer(page).getByRole('textbox', { name: '节点备注', exact: true });
const closeNote = (page: Page) => drawer(page).getByRole('button', { name: '关闭备注' });
const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
const undo = (page: Page) => page.getByRole('button', { name: '撤销', exact: true });
const notice = (page: Page) => page.locator('[role="alert"][data-level]');

// Opens the note drawer from 更多 and waits until focus sits in its note field.
async function openNote(page: Page): Promise<void> {
  await chooseFromMore(page, '备注');
  await expect(drawer(page)).toBeVisible();
  await expect(field(page)).toBeFocused();
}

async function noteOf(page: Page, mapId: string, id: string): Promise<string | undefined> {
  const [root] = await readRoots(page, mapId);
  return root?.children.find((child) => child.id === id)?.note;
}

// The closes that leave focus on the canvas, each as the user takes it.
type Close = (page: Page, outside: { x: number; y: number }) => Promise<void>;
const CANVAS_CLOSES: readonly (readonly [string, Close])[] = [
  ['关闭备注', (page) => closeNote(page).click()],
  ['Escape', (page) => page.keyboard.press('Escape')],
  ['a press outside', (page, outside) => page.mouse.click(outside.x, outside.y)],
];

test.describe('note-drawer', () => {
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
    await openSeeded(page, mapOf('note-drawer-layout'));
    await select(page, 'n2');
    await openNote(page);
    await expect(field(page)).toHaveValue(NOTED);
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
    await page.screenshot({ path: `${EVIDENCE}/702-note-drawer-open.png` });
    await quietEnd();
  });

  test('shows the dark tokens', async ({ page }) => {
    await seedTheme(page, 'dark');
    await openSeeded(page, mapOf('note-drawer-dark'));
    await select(page, 'n2');
    await openNote(page);
    await expect(page.locator('html')).toHaveClass('dark');
    await page.screenshot({ path: `${EVIDENCE}/702-note-drawer-dark.png` });
    await quietEnd();
  });

  test('the overflow menu offers 备注 for exactly one selected node, and opens above the drawer', async ({
    page,
  }) => {
    await openSeeded(page, mapOf('note-drawer-menu'));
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
    await expect(
      overflow(page).getByRole('group', { name: '主题', exact: true }).getByRole('menuitemradio'),
    ).toHaveText(['浅色', '深色', '跟随系统']);
    await expect(entry(page, '备注')).toBeDisabled();
    await page.keyboard.press('Escape');
    await select(page, 'n1');
    await nodeAt(page, 'n2').click({ modifiers: ['Shift'] });
    await expect.poll(() => selectedIds(page)).toEqual(['n1', 'n2']);
    await more(page).click();
    await expect(entry(page, '备注')).toBeDisabled();
    await page.keyboard.press('Escape');
    await select(page, 'n2');
    await more(page).click();
    await expect(entry(page, '备注')).toBeEnabled();
    await page.keyboard.press('Escape');
    await openNote(page);
    // The header row stays operable, and the open drawer's own entry leaves it open.
    await more(page).click();
    await expect(overflow(page).getByRole('menuitem')).toHaveCount(7);
    await expect(drawer(page)).toBeVisible();
    await entry(page, '备注').click();
    await expect(overflow(page)).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    await expect(field(page)).toHaveValue(NOTED);
    await quietEnd();
  });

  test('leaves the notice operable above it, and 关闭提示 keeps it open', async ({ page }) => {
    await openSeeded(page, mapOf('note-drawer-notice'));
    await select(page, 'r');
    await page.keyboard.press('Delete');
    await expect(notice(page)).toBeVisible();
    await openNote(page);
    await expect(notice(page)).toBeVisible();
    await notice(page).getByRole('button', { name: '关闭提示' }).click();
    await expect(notice(page)).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    await quietEnd();
  });

  test('closes by 关闭备注, by Escape inside it and by a press outside, which selects nothing', async ({
    page,
  }) => {
    await openSeeded(page, mapOf('note-drawer-close'));
    await select(page, 'n1');
    const outside = await bringToTop(page, 'r');
    for (const [, close] of CANVAS_CLOSES) {
      await openNote(page);
      expect(outside.y).toBeLessThan((await boxOf(drawer(page))).y);
      await close(page, outside);
      await expect(drawer(page)).toHaveCount(0);
      await expect(region(page)).toBeFocused();
      expect(await selectedIds(page)).toEqual(['n1']);
    }
    await quietEnd();
  });

  test('对话 in the overflow menu replaces it, and 备注 replaces the chat drawer', async ({
    page,
  }) => {
    await openSeeded(page, mapOf('note-drawer-switch'));
    await select(page, 'n2');
    await openNote(page);
    await chooseFromMore(page, '对话');
    await expect(drawer(page)).toHaveCount(0);
    await expect(chatDrawer(page)).toBeVisible();
    await expect
      .poll(() => chatDrawer(page).evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);
    await openNote(page);
    await expect(chatDrawer(page)).toHaveCount(0);
    await expect(field(page)).toHaveValue(NOTED);
    expect(await selectedIds(page)).toEqual(['n2']);
    await quietEnd();
  });

  test('a running Grow is stopped from the header row with the drawer open', async ({ page }) => {
    const release = await holdAi(page, '/api/ai/grow');
    await openSeeded(page, mapOf('note-drawer-grow'));
    await select(page, 'r');
    await nodeAt(page, 'r').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'AI 生长', exact: true }).click();
    await page.getByRole('menuitem', { name: '展开', exact: true }).click();
    await expect(stop(page)).toBeVisible();
    await openNote(page);
    await stop(page).click();
    await expect(stop(page)).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    await expect
      .poll(() => drawer(page).evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);
    release();
    await page.waitForTimeout(1000);
    await expect(page.locator('.react-flow__node')).toHaveCount(8);
    await expect(drawer(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer(page)).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    await quietEnd();
  });

  test('opens from 编辑备注 with focus in the note field, and closing keeps the selection', async ({
    page,
  }) => {
    await openSeeded(page, mapOf('note-drawer-menu-item'));
    await select(page, 'n1');
    await nodeAt(page, 'n2').click({ button: 'right' });
    await page.getByRole('menuitem', { name: '编辑备注', exact: true }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    await expect(field(page)).toHaveValue(NOTED);
    await expect(field(page)).toBeFocused();
    await page.waitForTimeout(300);
    await expect(field(page)).toBeFocused();
    expect(await selectedIds(page)).toEqual(['n2']);
    await closeNote(page).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(await selectedIds(page)).toEqual(['n2']);
    await quietEnd();
  });

  test('a typed note is committed as one undo step on each close path', async ({ page }) => {
    const id = 'note-drawer-commit';
    await openSeeded(page, mapOf(id));
    await select(page, 'n1');
    const outside = await bringToTop(page, 'r');
    const closes: readonly (readonly [string, Close])[] = [
      ...CANVAS_CLOSES,
      [
        '对话',
        async () => {
          await chooseFromMore(page, '对话');
          await expect(chatDrawer(page)).toBeVisible();
          await chatDrawer(page).getByRole('button', { name: '关闭对话' }).click();
        },
      ],
    ];
    for (const [, close] of closes) {
      await openNote(page);
      await field(page).fill(TYPED);
      await close(page, outside);
      await expect(drawer(page)).toHaveCount(0);
      await expect(nodeAt(page, 'n1').getByRole('img', { name: '有备注' })).toBeVisible();
      await expect.poll(() => noteOf(page, id, 'n1')).toBe(TYPED);
      expect(await selectedIds(page)).toEqual(['n1']);
      await undo(page).click();
      await expect(undo(page)).toBeDisabled();
      await expect(nodeAt(page, 'n1').getByRole('img', { name: '有备注' })).toHaveCount(0);
      await expect.poll(() => noteOf(page, id, 'n1')).toBeUndefined();
    }
    // An unchanged note commits nothing.
    await openNote(page);
    await closeNote(page).click();
    await expect(undo(page)).toBeDisabled();
    await quietEnd();
  });

  test('selecting a node opens no drawer', async ({ page }) => {
    await openSeeded(page, mapOf('note-drawer-select'));
    await select(page, 'n2');
    await select(page, 'n1');
    await page.waitForTimeout(300);
    await expect(drawer(page)).toHaveCount(0);
    await expect(docked(page)).toHaveCount(0);
    await expect(page.locator('[inert]')).toHaveCount(0);
    await quietEnd();
  });

  // On an empty map, so the topic form shows: it is below the header row, part of the canvas area.
  test('keeps Tab and Shift+Tab off the canvas, the topic form and other note UI while open', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByText('还没有导图')).toBeVisible();
    await page.getByRole('button', { name: '新建导图' }).click();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(page.locator('.react-flow__node')).toHaveText(['新导图']);
    await expect(page.getByRole('form', { name: '生成导图' })).toBeVisible();
    await page.locator('.react-flow__node').first().click();
    await openNote(page);
    await expectContainedTab(page, NOTE_DRAWER);
    await quietEnd();
  });

  for (const width of [768, 1280]) {
    test(`stays docked on selection at ${String(width)} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openSeeded(page, mapOf(`note-drawer-docked-${String(width)}`));
      await select(page, 'n2');
      await expect(docked(page)).toBeVisible();
      await expect(docked(page).getByRole('textbox', { name: '节点备注' })).toHaveValue(NOTED);
      await expect(drawer(page)).toHaveCount(0);
      await expect(page.locator('[inert]')).toHaveCount(0);
      const panel = await boxOf(docked(page));
      const canvas = await boxOf(region(page));
      expect(Math.abs(canvas.x + canvas.width - 16 - (panel.x + panel.width))).toBeLessThanOrEqual(
        TOLERANCE,
      );
      await quietEnd();
    });
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(
    'Shift+Enter focuses the selected note in the panel and drawer (' + theme + ')',
    async ({ page }) => {
      const errors = collectExpectedResponses(page, []);
      await seedTheme(page, theme);
      await page.setViewportSize({ width: 1280, height: 800 });
      await openSeeded(page, mapOf('note-shortcut'));
      await select(page, 'n2');
      await nodeAt(page, 'n2').click({ button: 'right' });
      const item = page.getByRole('menuitem', { name: '编辑备注', exact: true });
      await expect(item).toBeVisible();
      await expect(item.getByText('Shift+Enter')).toBeVisible();
      await page.screenshot({ path: EVIDENCE + '/724-menu-' + theme + '.png' });
      await page.keyboard.press('Escape');
      await expect(region(page)).toBeFocused();
      await page.keyboard.press('Shift+Enter');
      const input = docked(page).getByRole('textbox', { name: '节点备注' });
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(NOTED);
      expect(await selectedIds(page)).toEqual(['n2']);
      await page.setViewportSize(PHONE);
      await expect(docked(page)).toHaveCount(0);
      await region(page).focus();
      await page.keyboard.press('Shift+Enter');
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toHaveValue(NOTED);
      expect(await selectedIds(page)).toEqual(['n2']);
      await expect(undo(page)).toBeDisabled();
      await page.screenshot({ path: EVIDENCE + '/724-drawer-' + theme + '.png' });
      expect(await errors.noise()).toEqual([]);
    },
  );
}
