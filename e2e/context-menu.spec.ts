import { expect, type Page } from '@playwright/test';
import { test } from './support/session';
import * as fs from 'node:fs';
import type { ColorToken, MindMap } from '../src/contexts/map/domain/types';
import { position } from './support/canvas-geometry';
import {
  A,
  AA,
  AB,
  B,
  C,
  COLOR_LABELS,
  F,
  FC,
  FS,
  MAP,
  ROOT,
  boxOf,
  expectReason,
  item,
  loadMap,
  nodeAt,
  nodeStyle,
  open,
  redo,
  restore,
  roots,
  undo,
} from './support/context-menu';
import { waitForSaved } from './support/save-status';
import { envelopeOf, readRecord } from './support/seed';

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const noteAt = (page: Page) => page.getByRole('textbox', { name: '节点备注' });
const menuNamed = (page: Page, name: string) => page.getByRole('menu', { name, exact: true });
const TEN =
  '添加子节点|添加兄弟节点|重命名|删除|折叠子节点|设置颜色|编辑备注|脱离为浮动节点|AI 生长|导入文本…'.split(
    '|',
  );
// canvas-editing "Context menu", Submenus: every popup lies fully inside the viewport.
async function expectInside(page: Page, names: string[]) {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('missing viewport');
  for (const name of names) {
    const box = await boxOf(menuNamed(page, name));
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  }
}
// A submenu opens beside its parent item: left or right of the item (within subpixel rounding)
// and level with it.
async function expectBeside(page: Page, submenu: string, parent: string) {
  const popup = await boxOf(menuNamed(page, submenu));
  const row = await boxOf(item(page, parent));
  expect(popup.x >= row.x + row.width - 1 || popup.x + popup.width <= row.x + 1, {
    message: JSON.stringify({ popup, row }),
  }).toBe(true);
  expect(popup.y).toBeLessThan(row.y + row.height);
  expect(popup.y + popup.height).toBeGreaterThan(row.y);
}
async function selectThree(page: Page) {
  await nodeAt(page, 'a').click();
  await nodeAt(page, 'b').click({ modifiers: ['Shift'] });
  await nodeAt(page, 'c').click({ modifiers: ['Shift'] });
  await expect(page.locator('.react-flow__node.selected')).toHaveCount(3);
}
async function chooseColor(page: Page, id: string, color: ColorToken | 'clear') {
  await open(page, id);
  await item(page, '设置颜色').click();
  await item(page, COLOR_LABELS[color]).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
}

test.describe('node context menu', () => {
  let noise: string[];
  test.beforeEach(async ({ page }) => {
    noise = [];
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') noise.push(message.text());
    });
    page.on('pageerror', (error) => {
      noise.push(String(error));
    });
    await loadMap(page);
  });
  test.afterEach(async ({ page }, info) => {
    await page.screenshot({
      path: `${EVIDENCE}/menu-${info.title.replaceAll(/[^a-zA-Z0-9]+/g, '-')}.png`,
    });
    expect(noise).toEqual([]);
  });

  test('Menu on the primary root', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    await page.getByRole('button', { name: '适应画布' }).click();
    await nodeAt(page, 'a').click();
    await open(page, 'r');
    const menu = menuNamed(page, '节点菜单');
    await expect(menu.getByRole('menuitem')).toHaveCount(10);
    for (const [index, label] of TEN.entries())
      await expect(menu.getByRole('menuitem').nth(index)).toHaveAccessibleName(label);
    await expect(menu.getByRole('menuitem', { disabled: true })).toHaveCount(3);
    for (const label of ['添加兄弟节点', '删除', '脱离为浮动节点'])
      await expect(item(page, label)).toBeDisabled();
    await expect(item(page, '编辑备注')).toBeEnabled();
    await expect(item(page, '导入文本…')).toBeEnabled();
    await expect(nodeAt(page, 'a')).toHaveClass(/selected/);
    await item(page, 'AI 生长').click();
    const growMenu = page.getByRole('menu', { name: 'AI 生长', exact: true });
    const growItems = growMenu.getByRole('menuitem');
    await expect(growItems).toHaveCount(4);
    for (const [index, label] of ['展开', '换个角度', '精简', '举例'].entries())
      await expect(growItems.nth(index)).toHaveAccessibleName(label);
    await expect(growItems.nth(0).locator('span[aria-hidden="true"]')).toHaveText('Ctrl/Cmd+Enter');
    await expectInside(page, ['节点菜单', 'AI 生长']);
    await expectBeside(page, 'AI 生长', 'AI 生长');
    await expect(item(page, '导入文本…')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `${EVIDENCE}/grow-menu-primary-root.png` });
    await page.keyboard.press('Escape');
    await expect(growMenu).toHaveCount(0);
    await expect(menu).toBeVisible();
    await item(page, '编辑备注').click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(1);
    await expect(nodeAt(page, 'r')).toHaveClass(/selected/);
    await expect(noteAt(page)).toBeFocused();
    await expect(noteAt(page)).toHaveValue('');
    await open(page, 'r');
    await item(page, '导入文本…').click();
    const importDialog = page.getByRole('dialog', { name: '导入到「Root」', exact: true });
    await expect(importDialog).toBeVisible();
    await expect(page.getByRole('textbox', { name: '要导入的文本' })).toBeFocused();
    await expect(importDialog.getByRole('button', { name: '导入', exact: true })).toBeDisabled();
    await page.screenshot({ path: `${EVIDENCE}/import-dialog-primary-root.png` });
    await importDialog.getByRole('button', { name: '取消', exact: true }).click();
    await expect(importDialog).toHaveCount(0);
    await expect(page.getByRole('region', { name: '思维导图画布' })).toBeFocused();
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();
    expect(await readRecord(page, MAP.id)).toEqual(envelopeOf(MAP).value);
  });

  test('Reasons on the primary root', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    await page.getByRole('button', { name: '适应画布' }).click();
    await open(page, 'r');
    await expectReason(page, '添加兄弟节点', '根节点没有兄弟节点');
    await expectReason(page, '删除', '主根不能删除');
    await expectReason(page, '脱离为浮动节点', '主根不能脱离');
    await expectInside(page, ['节点菜单']);
    for (const label of TEN) await expect(item(page, label)).toBeInViewport({ ratio: 1 });
    const { width, height } = await boxOf(menuNamed(page, '节点菜单'));
    fs.writeFileSync(`${EVIDENCE}/692-menu-640x480.json`, JSON.stringify({ width, height }));
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      // The theme class lands in next-themes' media listener, a frame after emulateMedia.
      await expect.poll(() => page.locator('html').getAttribute('class')).toContain(scheme);
      await expect(menuNamed(page, '节点菜单')).toBeVisible();
      await page.screenshot({ path: `${EVIDENCE}/692-reasons-${scheme}.png` });
    }
  });

  test('Reason for a multi-selection', async ({ page }) => {
    await nodeAt(page, 'a').click();
    await nodeAt(page, 'b').click({ modifiers: ['Shift'] });
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(2);
    await open(page, 'a');
    await expectReason(page, 'AI 生长', '选中了多个节点');
    await expectReason(page, '导入文本…', '选中了多个节点');
  });

  test('Add a note', async ({ page }) => {
    const text = '  **First** <b>literal</b>\nSecond line  ';
    const annotated = [{ ...ROOT, children: [{ ...A, note: text }, B, C] }, F];
    await nodeAt(page, 'b').click();
    await nodeAt(page, 'c').click({ modifiers: ['Shift'] });
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(2);
    await expect(noteAt(page)).toHaveCount(0);
    await open(page, 'a');
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(2);
    await expect(nodeAt(page, 'a')).not.toHaveClass(/selected/);
    await item(page, '编辑备注').click();
    await expect(noteAt(page)).toBeFocused();
    await expect(nodeAt(page, 'a')).toHaveClass(/selected/);
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(1);
    await noteAt(page).pressSequentially('  **First** <b>literal</b>');
    await noteAt(page).press('Enter');
    await noteAt(page).pressSequentially('Second line  ');
    await expect(noteAt(page)).toHaveValue(text);
    await expect(
      page.getByRole('complementary', { name: '备注' }).locator('b, strong'),
    ).toHaveCount(0);
    await expect(nodeAt(page, 'a').getByRole('img', { name: '有备注' })).toHaveCount(0);
    await expect(undo(page)).toBeDisabled();
    await page.waitForTimeout(750);
    expect(await readRecord(page, MAP.id)).toEqual(envelopeOf(MAP).value);

    await nodeAt(page, 'b').click();
    await expect(nodeAt(page, 'b')).toHaveClass(/selected/);
    await expect(noteAt(page)).toHaveValue('');
    await expect(noteAt(page)).not.toBeFocused();
    await expect(nodeAt(page, 'a').getByRole('img', { name: '有备注' })).toBeVisible();
    await expect.poll(() => roots(page)).toEqual(annotated);
    await page.screenshot({ path: `${EVIDENCE}/note-two-lines-committed.png` });
    await undo(page).click();
    await expect.poll(() => roots(page)).toEqual(MAP.roots);
    await expect(nodeAt(page, 'a').getByRole('img', { name: '有备注' })).toHaveCount(0);
    await expect(undo(page)).toBeDisabled();
    await redo(page).click();
    await expect.poll(() => roots(page)).toEqual(annotated);
    await waitForSaved(page);
    await page.reload();
    await page.getByRole('button', { name: '适应画布' }).click();
    await expect(nodeAt(page, 'a').getByRole('img', { name: '有备注' })).toBeVisible();
    await nodeAt(page, 'a').click();
    await expect(noteAt(page)).toHaveValue(text);
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();

    await noteAt(page).click();
    await noteAt(page).press('ControlOrMeta+a');
    await noteAt(page).press('Backspace');
    await expect(noteAt(page)).toHaveValue('');
    expect(await roots(page)).toEqual(annotated);
    await nodeAt(page, 'b').click();
    await expect.poll(() => roots(page)).toEqual(MAP.roots);
    await expect(nodeAt(page, 'a').getByRole('img', { name: '有备注' })).toHaveCount(0);
    await undo(page).click();
    await expect.poll(() => roots(page)).toEqual(annotated);
    await expect(nodeAt(page, 'a').getByRole('img', { name: '有备注' })).toBeVisible();
    await expect(undo(page)).toBeDisabled();
    await redo(page).click();
    await expect.poll(() => roots(page)).toEqual(MAP.roots);
    await waitForSaved(page);
    await page.reload();
    await page.getByRole('button', { name: '适应画布' }).click();
    await nodeAt(page, 'a').click();
    await expect(noteAt(page)).toHaveValue('');
    await expect(nodeAt(page, 'a').getByRole('img', { name: '有备注' })).toHaveCount(0);
    expect(await roots(page)).toEqual(MAP.roots);
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();
  });

  test('Note textarea keeps native editing and commits only when Tab leaves the field', async ({
    page,
  }) => {
    const initial = {
      ...MAP,
      roots: [{ ...ROOT, children: [{ ...A, note: 'Seed' }, B, C] }, F],
    };
    await loadMap(page, initial);
    await nodeAt(page, 'b').dblclick();
    await page.getByRole('textbox', { name: '节点标题' }).fill('Earlier rename');
    await page.getByRole('textbox', { name: '节点标题' }).press('Enter');
    const renamed = [
      { ...ROOT, children: [{ ...A, note: 'Seed' }, { ...B, text: 'Earlier rename' }, C] },
      F,
    ];
    await expect.poll(() => roots(page)).toEqual(renamed);
    await open(page, 'a');
    await item(page, '编辑备注').click();
    await noteAt(page).press('End');
    await noteAt(page).pressSequentially('d');
    await expect(noteAt(page)).toHaveValue('Seedd');
    await noteAt(page).press('ControlOrMeta+z');
    await expect(noteAt(page)).toHaveValue('Seed');
    await expect(undo(page)).toBeEnabled();
    await expect(redo(page)).toBeDisabled();
    await noteAt(page).press('End');
    await noteAt(page).press('Enter');
    await noteAt(page).pressSequentially('xy');
    await expect(noteAt(page)).toHaveValue('Seed\nxy');
    await noteAt(page).press('ArrowLeft');
    await noteAt(page).press('Delete');
    await expect(noteAt(page)).toHaveValue('Seed\nx');
    await noteAt(page).press('Backspace');
    await noteAt(page).pressSequentially('tail');
    await expect(noteAt(page)).toHaveValue('Seed\ntail');
    await noteAt(page).press('ControlOrMeta+a');
    expect(
      await noteAt(page).evaluate((element) => {
        if (!(element instanceof HTMLTextAreaElement)) throw new Error('missing note textarea');
        return { start: element.selectionStart, end: element.selectionEnd };
      }),
    ).toEqual({ start: 0, end: 9 });
    for (const key of ['ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', 'F2']) {
      await noteAt(page).press(key);
      await expect(noteAt(page)).toBeFocused();
      await expect(page.locator('.react-flow__node.selected')).toHaveCount(1);
      await expect(nodeAt(page, 'a')).toHaveClass(/selected/);
    }
    await expect(page.locator('.react-flow__node')).toHaveCount(14);
    await expect(page.getByRole('textbox', { name: '节点标题' })).toHaveCount(0);
    await page.waitForTimeout(750);
    expect(await roots(page)).toEqual(renamed);
    await page.screenshot({ path: `${EVIDENCE}/note-native-keys-draft.png` });
    await noteAt(page).press('Tab');
    await expect(noteAt(page)).not.toBeFocused();
    await expect
      .poll(() => roots(page))
      .toEqual([
        {
          ...ROOT,
          children: [{ ...A, note: 'Seed\ntail' }, { ...B, text: 'Earlier rename' }, C],
        },
        F,
      ]);
    await expect(page.locator('.react-flow__node')).toHaveCount(14);
    await undo(page).click();
    await expect.poll(() => roots(page)).toEqual(renamed);
    await undo(page).click();
    await expect.poll(() => roots(page)).toEqual(initial.roots);
    await expect(undo(page)).toBeDisabled();
  });

  test('Menu on a floating root', async ({ page }) => {
    await nodeAt(page, 'a').click();
    await open(page, 'f');
    await expect(item(page, '添加兄弟节点')).toBeDisabled();
    await expect(item(page, '脱离为浮动节点')).toBeDisabled();
    await expect(item(page, '删除')).toBeEnabled();
    await expect(nodeAt(page, 'a')).toHaveClass(/selected/);
    await item(page, '删除').click();
    await expect(nodeAt(page, 'f')).toHaveCount(0);
    await expect(nodeAt(page, 'fc')).toHaveCount(0);
    await expect(nodeAt(page, 'fd')).toHaveCount(0);
    await expect.poll(() => roots(page)).toEqual([ROOT]);
    await restore(page);
  });

  test('Detach from the menu', async ({ page }) => {
    const viewport = await page.locator('.react-flow__viewport').evaluate((element) => {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
      return { x: matrix.e, y: matrix.f, zoom: matrix.a };
    });
    expect(viewport).not.toEqual({ x: 0, y: 0, zoom: 1 });
    const before = await position(page, 'fc');
    expect(before).toEqual({ x: 756.25, y: 232.75 });
    expect(before.x).not.toBe(0);
    expect(before.y).not.toBe(0);
    expect(Number.isInteger(before.x) && Number.isInteger(before.y)).toBe(false);
    await selectThree(page);
    await open(page, 'fc');
    await item(page, '脱离为浮动节点').click();
    await expect.poll(() => position(page, 'fc')).toEqual(before);
    await expect
      .poll(() => roots(page))
      .toEqual([ROOT, { ...F, children: [FS] }, { ...FC, position: before }]);
    await expect(nodeAt(page, 'fd')).toBeVisible();
    await restore(page);
    await expect.poll(() => position(page, 'fc')).toEqual(before);
    await page.reload();
    await expect(nodeAt(page, 'fd')).toBeVisible();
    expect(await roots(page)).toEqual(MAP.roots);
  });

  test('Collapse with three nodes selected', async ({ page }) => {
    await selectThree(page);
    await open(page, 'b');
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(3);
    await item(page, '折叠子节点').click();
    await expect(nodeAt(page, 'ba')).toHaveCount(0);
    await expect(nodeAt(page, 'aa')).toBeVisible();
    await expect(nodeAt(page, 'ca')).toBeVisible();
    await expect
      .poll(() => roots(page))
      .toEqual([{ ...ROOT, children: [A, { ...B, collapsed: true }, C] }, F]);
    await restore(page);
  });

  test('Collapse and expand', async ({ page }) => {
    const ids = ['aa', 'aba', 'abb'];
    const before = await Promise.all(ids.map((id) => position(page, id)));
    const gap = (await position(page, 'b')).y - (await position(page, 'a')).y;
    await open(page, 'a');
    await item(page, '折叠子节点').click();
    for (const id of ['aa', 'ab', 'aba', 'abb']) await expect(nodeAt(page, id)).toHaveCount(0);
    const control = nodeAt(page, 'a').getByRole('button', {
      name: '展开子节点（已折叠 4 个节点）',
      exact: true,
    });
    await expect(control).toHaveText('4');
    await expect
      .poll(async () => (await position(page, 'b')).y - (await position(page, 'a')).y)
      .toBeLessThan(gap);
    await control.click();
    await expect(nodeAt(page, 'aa')).toBeVisible();
    await open(page, 'a');
    await item(page, '折叠子节点').click();
    await expect(nodeAt(page, 'aa')).toHaveCount(0);
    await open(page, 'a');
    await item(page, '展开子节点').click();
    for (const id of ['aa', 'ab', 'aba', 'abb']) await expect(nodeAt(page, id)).toBeVisible();
    await expect.poll(() => Promise.all(ids.map((id) => position(page, id)))).toEqual(before);
    await expect.poll(() => roots(page)).toEqual(MAP.roots);
  });

  test('Menu creation and rename retain input focus and one-step history', async ({ page }) => {
    for (const label of ['添加子节点', '添加兄弟节点', '重命名']) {
      await selectThree(page);
      await open(page, 'b');
      await item(page, label).click();
      const input = page.getByLabel('节点标题');
      await expect(input).toBeFocused();
      await input.fill('菜单输入');
      await input.press('Enter');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect
        .poll(async () => {
          const children = (await roots(page))[0]?.children;
          if (label === '添加子节点') return children?.[1]?.children.map((child) => child.text);
          return children?.map((child) => child.text);
        })
        .toEqual(
          label === '添加子节点'
            ? ['BA', '菜单输入']
            : label === '添加兄弟节点'
              ? ['A', 'B', '菜单输入', 'C']
              : ['A', '菜单输入', 'C'],
        );
      await restore(page);
    }
  });

  test('Selected delete, dismissal and keyboard ownership', async ({ page }) => {
    await selectThree(page);
    await open(page, 'r');
    await expect(item(page, '删除')).toBeDisabled();
    await expect(item(page, '添加兄弟节点')).toBeDisabled();
    await expect(item(page, '脱离为浮动节点')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(3);
    await open(page, 'a');
    for (const key of ['ControlOrMeta+z', 'Delete', 'Backspace', 'ControlOrMeta+Enter'])
      await page.keyboard.press(key);
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(undo(page)).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(750);
    expect(await readRecord(page, MAP.id)).toEqual(envelopeOf(MAP).value);
    await open(page, 'b');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(item(page, '删除')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => roots(page)).toEqual([{ ...ROOT, children: [] }, F]);
    await restore(page);
    await open(page, 'a');
    await nodeAt(page, 'c').click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(nodeAt(page, 'c')).toHaveClass(/selected/);
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(1);
  });

  test('Set color from the menu', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await nodeAt(page, 'a').click();
    const colored = nodeAt(page, 'a').locator('.mind-node');
    const before = await nodeStyle(page, 'a');
    await chooseColor(page, 'a', 'blue');
    await expect(colored).toHaveClass(/mind-node--color-blue/);
    await expect
      .poll(async () => (await nodeStyle(page, 'a')).background)
      .not.toBe(before.background);
    await expect
      .poll(() => roots(page))
      .toEqual([{ ...ROOT, children: [{ ...A, color: 'blue' }, B, C] }, F]);
    await page.screenshot({ path: `${EVIDENCE}/color-set-blue.png` });
    await restore(page);
    await expect(colored).not.toHaveClass(/mind-node--color-/);
    await page.reload();
    await expect(nodeAt(page, 'a')).toBeVisible();
    expect(await roots(page)).toEqual(MAP.roots);
  });

  test('Clear a color from the menu', async ({ page }) => {
    const initial: MindMap = {
      ...MAP,
      roots: [{ ...ROOT, children: [{ ...A, color: 'blue' }, B, C] }, F],
    };
    await loadMap(page, initial);
    await nodeAt(page, 'a').click();
    await chooseColor(page, 'a', 'clear');
    await expect(nodeAt(page, 'a').locator('.mind-node')).not.toHaveClass(/mind-node--color-/);
    await expect.poll(() => roots(page)).toEqual(MAP.roots);
    await restore(page, initial.roots);
    await expect(nodeAt(page, 'a').locator('.mind-node')).toHaveClass(/mind-node--color-blue/);
    await page.reload();
    await expect(nodeAt(page, 'a').locator('.mind-node')).toHaveClass(/mind-node--color-blue/);
    expect(await roots(page)).toEqual(initial.roots);
  });

  test('Group color', async ({ page }) => {
    const initial: MindMap = {
      ...MAP,
      roots: [
        {
          ...ROOT,
          children: [{ ...A, color: 'red', children: [{ ...AA, color: 'purple' }, AB] }, B, C],
        },
        F,
      ],
    };
    await loadMap(page, initial);
    await nodeAt(page, 'a').click();
    await nodeAt(page, 'aa').click({ modifiers: ['Shift'] });
    await nodeAt(page, 'b').click({ modifiers: ['Shift'] });
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(3);
    await chooseColor(page, 'a', 'green');
    for (const id of ['a', 'aa', 'b']) {
      await expect(nodeAt(page, id)).toHaveClass(/selected/);
      await expect(nodeAt(page, id).locator('.mind-node')).toHaveClass(/mind-node--color-green/);
    }
    await expect
      .poll(() => roots(page))
      .toEqual([
        {
          ...ROOT,
          children: [
            { ...A, color: 'green', children: [{ ...AA, color: 'green' }, AB] },
            { ...B, color: 'green' },
            C,
          ],
        },
        F,
      ]);
    await page.screenshot({ path: `${EVIDENCE}/color-group-green.png` });
    await restore(page, initial.roots);
    await expect(nodeAt(page, 'a').locator('.mind-node')).toHaveClass(/mind-node--color-red/);
    await expect(nodeAt(page, 'aa').locator('.mind-node')).toHaveClass(/mind-node--color-purple/);
    await expect(nodeAt(page, 'b').locator('.mind-node')).not.toHaveClass(/mind-node--color-/);
    await page.reload();
    await expect(nodeAt(page, 'aa')).toBeVisible();
    expect(await roots(page)).toEqual(initial.roots);
  });

  test('Six color tokens match their menu swatches and retain their selected backgrounds', async ({
    page,
  }, info) => {
    const palette = [
      { id: 'a', token: 'red' },
      { id: 'aa', token: 'orange' },
      { id: 'ab', token: 'yellow' },
      { id: 'b', token: 'green' },
      { id: 'c', token: 'blue' },
      { id: 'f', token: 'purple' },
    ] as const;
    for (const { id, token } of palette) await chooseColor(page, id, token);
    const observations = [];
    const plainObservations = [];
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      // The theme class lands in next-themes' media listener, a frame after emulateMedia.
      await expect.poll(() => page.locator('html').getAttribute('class')).toContain(scheme);
      const plain = nodeAt(page, 'r').locator('.mind-node');
      await expect(plain).toHaveAttribute('aria-pressed', 'false');
      const plainUnselected = await nodeStyle(page, 'r');
      await nodeAt(page, 'r').click();
      await expect(plain).toHaveAttribute('aria-pressed', 'true');
      await expect
        .poll(async () => (await nodeStyle(page, 'r')).background)
        .not.toBe(plainUnselected.background);
      const plainSelected = await nodeStyle(page, 'r');
      expect(plainSelected.shadow).not.toBe(plainUnselected.shadow);
      expect(plainSelected.shadow).not.toBe('none');
      plainObservations.push({ scheme, unselected: plainUnselected, selected: plainSelected });
      for (const { id, token } of palette) {
        const colored = nodeAt(page, id).locator('.mind-node');
        await expect(colored).toContainClass(`mind-node--color-${token}`);
        await expect(colored).toHaveAttribute('aria-pressed', 'false');
        const unselected = await nodeStyle(page, id);
        expect(unselected.background).not.toBe(plainUnselected.background);
        expect(unselected.background).not.toBe(plainSelected.background);
        await nodeAt(page, id).click();
        await expect(colored).toHaveAttribute('aria-pressed', 'true');
        const selected = await nodeStyle(page, id);
        expect(selected.background).toBe(unselected.background);
        expect(selected.shadow).not.toBe(unselected.shadow);
        expect(selected.shadow).not.toBe('none');
        observations.push({ scheme, token, unselected, selected });
      }
      await expect(plain).toHaveCSS('background-color', plainUnselected.background);
      expect(
        new Set(
          observations
            .filter((observation) => observation.scheme === scheme)
            .map((observation) => observation.unselected.background),
        ).size,
      ).toBe(palette.length);
      await page.screenshot({ path: `${EVIDENCE}/color-theme-${scheme}.png` });

      await open(page, 'r');
      await page.screenshot({ path: `${EVIDENCE}/691-menu-${scheme}.png` });
      await item(page, '设置颜色').click();
      await expect(menuNamed(page, '设置颜色')).toBeVisible();
      await page.screenshot({ path: `${EVIDENCE}/691-submenu-${scheme}.png` });
      for (const { id, token } of palette) {
        const swatch = item(page, COLOR_LABELS[token]).locator('[aria-hidden="true"]');
        await expect(swatch).toBeVisible();
        await expect(swatch).toHaveCSS('background-color', (await nodeStyle(page, id)).background);
      }
      await page.screenshot({ path: `${EVIDENCE}/color-menu-swatches-${scheme}.png` });
      await page.keyboard.press('Tab');
      await expect(page.getByRole('menu')).toHaveCount(0);
    }
    for (const { token } of palette) {
      const light = observations.find((entry) => entry.scheme === 'light' && entry.token === token);
      const dark = observations.find((entry) => entry.scheme === 'dark' && entry.token === token);
      expect(light).toBeDefined();
      expect(dark).toBeDefined();
      expect(dark?.unselected.background).not.toBe(light?.unselected.background);
    }
    await info.attach('computed-node-colors', {
      body: JSON.stringify({ tokens: observations, plain: plainObservations }, null, 2),
      contentType: 'application/json',
    });
  });

  test('Submenu opens beside its parent item', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('button', { name: '适应画布' }).click();
    await open(page, 'b');
    const rows = menuNamed(page, '节点菜单').getByRole('menuitem');
    await expect(rows).toHaveCount(10);
    const before = await Promise.all(TEN.map((label) => boxOf(item(page, label))));
    await item(page, 'AI 生长').click();
    const grow = menuNamed(page, 'AI 生长');
    await expect(grow.getByRole('menuitem')).toHaveCount(4);
    for (const [index, label] of ['展开', '换个角度', '精简', '举例'].entries())
      await expect(grow.getByRole('menuitem').nth(index)).toHaveAccessibleName(label);
    await expect(rows).toHaveCount(10);
    expect(await Promise.all(TEN.map((label) => boxOf(item(page, label))))).toEqual(before);
    await expectBeside(page, 'AI 生长', 'AI 生长');
    await expectInside(page, ['节点菜单', 'AI 生长']);
  });

  test('Submenu parents carry an arrow', async ({ page }) => {
    await open(page, 'b');
    for (const label of TEN) {
      await expect(item(page, label)).toHaveAccessibleName(label);
      const arrows = item(page, label).locator('svg[aria-hidden="true"]');
      await expect(arrows).toHaveCount(label === '设置颜色' || label === 'AI 生长' ? 1 : 0);
    }
  });

  test('Menu and submenu stay inside a 640 x 480 viewport', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    await loadMap(page, { ...MAP, roots: [ROOT, { ...F, position: { x: 700.25, y: 900 } }] });
    const box = await boxOf(nodeAt(page, 'fd'));
    expect(box.x + box.width).toBeGreaterThan(480);
    expect(box.y + box.height).toBeGreaterThan(360);
    await open(page, 'fd');
    await item(page, 'AI 生长').click();
    await expect(menuNamed(page, 'AI 生长').getByRole('menuitem')).toHaveCount(4);
    await expectInside(page, ['节点菜单', 'AI 生长']);
    await expectBeside(page, 'AI 生长', 'AI 生长');
    for (const label of TEN) await expect(item(page, label)).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `${EVIDENCE}/691-menu-640x480.png` });
  });

  test('Menu in a phone-sized viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '适应画布' }).click();
    const box = await boxOf(nodeAt(page, 'fd'));
    expect(box.x + box.width).toBeGreaterThan(290);
    await open(page, 'fd');
    for (const label of TEN) {
      await item(page, label).scrollIntoViewIfNeeded();
      await expect(item(page, label)).toBeInViewport({ ratio: 1 });
    }
    await item(page, '设置颜色').click();
    await expectInside(page, ['节点菜单', '设置颜色']);
    for (const label of Object.values(COLOR_LABELS)) {
      await item(page, label).scrollIntoViewIfNeeded();
      await expect(item(page, label)).toBeInViewport({ ratio: 1 });
    }
    await page.screenshot({ path: `${EVIDENCE}/691-menu-390x844.png` });
    await item(page, '蓝').click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(nodeAt(page, 'fd').locator('.mind-node')).toContainClass('mind-node--color-blue');
    await expect
      .poll(() => roots(page))
      .toEqual([
        ROOT,
        {
          ...F,
          children: [
            FS,
            { ...FC, children: [{ id: 'fd', text: 'Descendant', children: [], color: 'blue' }] },
          ],
        },
      ]);
  });

  test('A right-click during an AI session opens no menu', async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/ai/grow', async (route) => {
      await held;
      await route.continue();
    });
    await open(page, 'b');
    await item(page, 'AI 生长').click();
    await item(page, '展开').click();
    const stop = page.getByRole('button', { name: '停止生成', exact: true });
    await expect(stop).toBeVisible();
    const events = await nodeAt(page, 'a').evaluateHandle((element) => {
      const captured: Event[] = [];
      element.addEventListener('contextmenu', (event) => captured.push(event), { once: true });
      return captured;
    });
    await nodeAt(page, 'a').click({ button: 'right' });
    // Read after dispatch: the menu's opener cancels the native menu only when it opens.
    expect(
      await events.evaluate((captured) => captured.map((event) => event.defaultPrevented)),
    ).toEqual([false]);
    await events.dispose();
    await expect(page.getByRole('menu')).toHaveCount(0);
    release();
    await expect(stop).toHaveCount(0);
  });
});
