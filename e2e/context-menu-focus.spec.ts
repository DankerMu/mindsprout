import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './support/session';
import * as fs from 'node:fs';
import {
  A,
  B,
  C,
  F,
  MAP,
  ROOT,
  item,
  loadMap,
  nodeAt,
  open,
  redo,
  restore,
  roots,
  undo,
} from './support/context-menu';
import { envelopeOf, readRecord } from './support/seed';

// canvas-editing "Context menu" (keyboard and focus) and "Context menu pointer focus"; design D6.
// What D6 leaves to the component (which item takes focus first, whether a disabled item takes
// focus, Home/End, wrap-around, Tab) is asserted as Base UI's menu does it.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const nodeMenu = (page: Page) => page.getByRole('menu', { name: '节点菜单', exact: true });
const colorMenu = (page: Page) => page.getByRole('menu', { name: '设置颜色', exact: true });
const region = (page: Page) => page.getByRole('region', { name: '思维导图画布' });
const noteAt = (page: Page) => page.getByRole('textbox', { name: '节点备注' });
// The label of the menu item that has focus inside `menu`, or null when focus is elsewhere.
const focusedItem = (menu: Locator) =>
  menu.evaluate((element) => {
    const active = document.activeElement;
    if (active === null || !element.contains(active)) return null;
    return active.getAttribute('role') === 'menuitem' ? active.textContent : '';
  });
async function expectFocusInside(menu: Locator) {
  await expect.poll(() => focusedItem(menu)).not.toBeNull();
}
async function expectUnchanged(page: Page, selected: string) {
  await expect(page.locator('.react-flow__node.selected')).toHaveCount(1);
  await expect(nodeAt(page, selected)).toHaveClass(/selected/);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
  expect(await readRecord(page, MAP.id)).toEqual(envelopeOf(MAP).value);
}
// A pointer press inside the open primary-root menu keeps focus usable: ArrowDown moves focus to
// another item of the menu and Escape returns it to the canvas.
async function expectUsableAfterPress(page: Page, evidence: string) {
  const menu = nodeMenu(page);
  await expect(menu).toBeVisible();
  await expectFocusInside(menu);
  const before = await focusedItem(menu);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => focusedItem(menu)).not.toBe(before);
  expect(await focusedItem(menu)).toBeTruthy();
  await page.screenshot({ path: `${EVIDENCE}/${evidence}` });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(region(page)).toBeFocused();
  await expectUnchanged(page, 'a');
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

  test('Disabled primary-root Delete preserves pointer focus and keyboard dismissal', async ({
    page,
  }) => {
    await nodeAt(page, 'a').click();
    await open(page, 'r');
    const disabledDelete = item(page, '删除');
    await expect(disabledDelete).toBeDisabled();
    await expectFocusInside(nodeMenu(page));
    await expectUnchanged(page, 'a');
    const box = await disabledDelete.boundingBox();
    if (box === null) throw new Error('missing disabled Delete geometry');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expectUsableAfterPress(page, 'menu-disabled-pointer-focus.png');
  });

  test('Primary-root menu padding preserves pointer focus and keyboard dismissal', async ({
    page,
  }) => {
    await nodeAt(page, 'a').click();
    await open(page, 'r');
    const menu = nodeMenu(page);
    await expectFocusInside(menu);
    const box = await menu.boundingBox();
    if (box === null) throw new Error('missing menu padding geometry');
    const point = { x: box.x + box.width / 2, y: box.y + 2 };
    expect(
      await menu.evaluate(
        (element, point) => document.elementFromPoint(point.x, point.y) === element,
        point,
      ),
    ).toBe(true);
    await page.mouse.click(point.x, point.y);
    await expectUsableAfterPress(page, 'menu-padding-pointer-focus.png');
  });

  test('Enabled menu pointer action creates exactly one sibling with one-step undo', async ({
    page,
  }) => {
    await nodeAt(page, 'a').click();
    await open(page, 'b');
    await expectFocusInside(nodeMenu(page));
    await expect(item(page, '添加兄弟节点')).toBeEnabled();
    await item(page, '添加兄弟节点').click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    const input = page.getByRole('textbox', { name: '节点标题' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    const selected = page.locator('.react-flow__node.selected');
    await expect(selected).toHaveCount(1);
    const id = await selected.getAttribute('data-id');
    if (id === null) throw new Error('created sibling has no id');
    await input.fill('Pointer sibling');
    await page.keyboard.press('Enter');
    await expect(input).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    await expect(page.locator('.react-flow__node')).toHaveCount(15);
    await expect
      .poll(() => roots(page))
      .toEqual([
        { ...ROOT, children: [A, B, { id, text: 'Pointer sibling', children: [] }, C] },
        F,
      ]);
    await expect(undo(page)).toBeEnabled();
    await expect(redo(page)).toBeDisabled();
    await page.screenshot({ path: `${EVIDENCE}/menu-enabled-pointer-sibling.png` });
    await restore(page);
    await expect(nodeAt(page, id)).toHaveCount(0);
    await expect(page.locator('.react-flow__node')).toHaveCount(14);
    await expect(redo(page)).toBeEnabled();
  });

  test('Title input right-click preserves native context menu focus and draft', async ({
    page,
  }) => {
    await nodeAt(page, 'a').dblclick();
    const input = page.getByRole('textbox', { name: '节点标题' });
    await expect(input).toBeFocused();
    await input.fill('Uncommitted title draft');
    const events = await input.evaluateHandle((element) => {
      const captured: Event[] = [];
      element.addEventListener(
        'contextmenu',
        (event) => {
          captured.push(event);
        },
        { capture: true, once: true },
      );
      return captured;
    });

    await input.click({ button: 'right' });
    expect(
      await events.evaluate((captured) =>
        captured.map((event) => ({
          type: event.type,
          trusted: event.isTrusted,
          defaultPrevented: event.defaultPrevented,
        })),
      ),
    ).toEqual([{ type: 'contextmenu', trusted: true, defaultPrevented: false }]);
    await events.dispose();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Uncommitted title draft');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expectUnchanged(page, 'a');
  });

  test('Focus enters the menu', async ({ page }) => {
    await nodeAt(page, 'a').click();
    await expect(region(page)).toBeFocused();
    await open(page, 'b');
    await expectFocusInside(nodeMenu(page));
    await expect(region(page)).not.toBeFocused();
    // Which item takes focus first is the component's own (D6): a pointer opening focuses the
    // menu itself, and ArrowDown then reaches the first item.
    await expect(nodeMenu(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item(page, '添加子节点')).toBeFocused();
  });

  test('Arrow keys move focus and Enter activates', async ({ page }) => {
    await open(page, 'b');
    await item(page, '添加兄弟节点').focus();
    await page.keyboard.press('ArrowDown');
    await expect(item(page, '重命名')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(item(page, '添加兄弟节点')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item(page, '重命名')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toHaveCount(0);
    const input = nodeAt(page, 'b').getByRole('textbox', { name: '节点标题' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('B');
    await input.press('Escape');
    await expect(undo(page)).toBeDisabled();
    expect(await roots(page)).toEqual(MAP.roots);
  });

  test('Space activates and focus returns to the canvas', async ({ page }) => {
    await open(page, 'a');
    await item(page, '折叠子节点').focus();
    await page.keyboard.press('Space');
    await expect(nodeAt(page, 'aa')).toHaveCount(0);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    await expect
      .poll(() => roots(page))
      .toEqual([{ ...ROOT, children: [{ ...A, collapsed: true }, B, C] }, F]);
    await restore(page);
  });

  test('ArrowRight opens and ArrowLeft closes a submenu', async ({ page }) => {
    await nodeAt(page, 'a').click();
    await open(page, 'a');
    const trigger = item(page, '设置颜色');
    await trigger.focus();
    await page.keyboard.press('ArrowRight');
    await expect(colorMenu(page)).toBeVisible();
    await expectFocusInside(colorMenu(page));
    await page.keyboard.press('ArrowLeft');
    await expect(colorMenu(page)).toHaveCount(0);
    await expect(nodeMenu(page)).toBeVisible();
    await expect(trigger).toBeFocused();
    await expectUnchanged(page, 'a');
  });

  test('Enter and Space open a submenu', async ({ page }) => {
    for (const key of ['Enter', 'Space']) {
      await open(page, 'a');
      await item(page, '设置颜色').focus();
      await page.keyboard.press(key);
      await expect(colorMenu(page)).toBeVisible();
      await expectFocusInside(colorMenu(page));
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
    }
    expect(await roots(page)).toEqual(MAP.roots);
  });

  test('Pick a colour with the keyboard, inside a 640 x 480 viewport', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    await page.getByRole('button', { name: '适应画布' }).click();
    await nodeAt(page, 'a').click();
    await open(page, 'f');
    await item(page, '设置颜色').focus();
    await page.keyboard.press('ArrowRight');
    // The first focused item, Home and End are the component's own (D6 "Left to the component").
    await expect(item(page, '红')).toBeFocused();
    await page.keyboard.press('End');
    await expect(item(page, '无颜色')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(item(page, '红')).toBeFocused();
    for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowDown');
    await expect(item(page, '蓝')).toBeFocused();
    for (const menu of [nodeMenu(page), colorMenu(page)]) {
      const box = await menu.boundingBox();
      if (box === null) throw new Error('missing menu geometry');
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(640);
      expect(box.y + box.height).toBeLessThanOrEqual(480);
    }
    await page.screenshot({ path: `${EVIDENCE}/color-keyboard-submenu.png` });
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    await expect.poll(() => roots(page)).toEqual([ROOT, { ...F, color: 'blue' }]);
    await expect(nodeAt(page, 'a')).toHaveClass(/selected/);
    await restore(page);
  });

  test('Escape closes only an open submenu, and then the menu', async ({ page }) => {
    await nodeAt(page, 'a').click();
    await open(page, 'b');
    const trigger = item(page, '设置颜色');
    await trigger.focus();
    await page.keyboard.press('ArrowRight');
    await expect(colorMenu(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(colorMenu(page)).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(nodeMenu(page)).toBeVisible();
    await expectUnchanged(page, 'a');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    await expectUnchanged(page, 'a');
  });

  test('Escape closes the menu', async ({ page }) => {
    await nodeAt(page, 'a').click();
    await open(page, 'b');
    await expectFocusInside(nodeMenu(page));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    await expectUnchanged(page, 'a');
  });

  test('Canvas shortcuts are inert while the menu is open', async ({ page }) => {
    const grows: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/ai/grow') grows.push(request.method());
    });
    const colored = [{ ...ROOT, children: [{ ...A, color: 'red' }, B, C] }, F];
    await nodeAt(page, 'c').click();
    await open(page, 'a');
    await item(page, '设置颜色').click();
    await item(page, '红').click();
    await expect.poll(() => roots(page)).toEqual(colored);
    await expect(undo(page)).toBeEnabled();
    await open(page, 'a');
    for (const submenu of [false, true]) {
      if (submenu) await item(page, '设置颜色').click();
      for (const key of ['ControlOrMeta+z', 'Delete', 'Backspace', 'ControlOrMeta+Enter'])
        await page.keyboard.press(key);
      await expect(nodeMenu(page)).toBeVisible();
    }
    // D6 leaves Tab unpinned, but Base UI's Tab parks focus on its focus guard with the menu open,
    // where the canvas shortcuts run; the view closes the menu on Tab with focus on the canvas.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(region(page)).toBeFocused();
    await expect(nodeAt(page, 'c')).toHaveClass(/selected/);
    await expect(nodeAt(page, 'a').locator('.mind-node')).toContainClass('mind-node--color-red');
    await page.waitForTimeout(750);
    expect(await roots(page)).toEqual(colored);
    expect(grows).toEqual([]);
  });

  test('A held Enter on AI 生长 opens the submenu and runs no Grow', async ({ page }) => {
    const grows: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/ai/grow') grows.push(request.method());
    });
    await open(page, 'b');
    await item(page, 'AI 生长').focus();
    await page.keyboard.down('Enter');
    await expect(item(page, '展开')).toBeFocused();
    // A second keydown without a keyup carries `repeat: true`, as a held key's auto-repeat does.
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(page.getByRole('menu', { name: 'AI 生长', exact: true })).toBeVisible();
    await expect(item(page, '展开')).toBeFocused();
    await page.waitForTimeout(500);
    expect(grows).toEqual([]);
    expect(await roots(page)).toEqual(MAP.roots);
  });

  test('Press outside closes the menu and leaves focus where the press landed', async ({
    page,
  }) => {
    await nodeAt(page, 'a').click();
    await expect(noteAt(page)).toHaveValue('');
    await open(page, 'b');
    await expectFocusInside(nodeMenu(page));
    await noteAt(page).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(noteAt(page)).toBeFocused();
    await expectUnchanged(page, 'a');
  });
});
