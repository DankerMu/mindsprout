import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import type { MindMap, MindNode } from '../src/contexts/map/domain/types';
import { position } from './support/canvas-geometry';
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
  roots,
  undo,
} from './support/context-menu';
import { test } from './support/session';
import { seedTheme } from './support/theme';

// Delta canvas-editing "Collapse control on the node" and canvas-layout "Collapsed nodes hide their
// subtree" (task 7.3, design D8). N is node `a` of the shared menu map: four descendants.

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });

const DESCENDANTS = ['aa', 'ab', 'aba', 'abb'];
const EXPAND = '展开子节点（已折叠 4 个节点）';
const IDS = ['r', 'a', 'b', 'ba', 'c', 'ca', 'f', 'fs', 'fc', 'fd'];

function withRoot(children: MindNode[]): MindMap {
  return { ...MAP, roots: [{ ...ROOT, children }, F] };
}
const COLLAPSED_A = withRoot([{ ...A, collapsed: true }, B, C]);

const control = (page: Page, id: string, name: string) =>
  nodeAt(page, id).getByRole('button', { name, exact: true });
const box = (page: Page, id: string) => nodeAt(page, id).locator('.mind-node');
const positions = (page: Page, ids: readonly string[]) =>
  Promise.all(ids.map((id) => position(page, id)));
const pressed = (page: Page, ids: readonly string[]) =>
  Promise.all(ids.map((id) => box(page, id).getAttribute('aria-pressed')));
const selectedIds = (page: Page) =>
  page
    .locator('.react-flow__node.selected')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-id')));
const visibility = (page: Page, id: string, name: string) =>
  control(page, id, name).evaluate((element) => getComputedStyle(element).visibility);
async function centre(locator: ReturnType<typeof box>) {
  const rect = await locator.boundingBox();
  if (rect === null) throw new Error('not laid out');
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

let noise: string[] = [];
test.beforeEach(({ page }) => {
  noise = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') noise.push(message.text());
  });
  page.on('pageerror', (error) => {
    noise.push(String(error));
  });
});
test.afterEach(() => {
  expect(noise).toEqual([]);
});

test('Collapse from the control keeps the selection and one undo expands', async ({ page }) => {
  await loadMap(page);
  await box(page, 'a').click();
  await control(page, 'a', '折叠子节点').click();
  for (const id of DESCENDANTS) await expect(nodeAt(page, id)).toHaveCount(0);
  await expect(control(page, 'a', EXPAND)).toHaveText('4');
  expect(await selectedIds(page)).toEqual(['a']);
  await expect.poll(() => roots(page)).toEqual(COLLAPSED_A.roots);
  await page.keyboard.press('ControlOrMeta+z');
  for (const id of DESCENDANTS) await expect(nodeAt(page, id)).toBeVisible();
  await expect(undo(page)).toBeDisabled();
  await expect.poll(() => roots(page)).toEqual(MAP.roots);
});

test('Expand from the control restores the order and one undo collapses', async ({ page }) => {
  await loadMap(page, COLLAPSED_A);
  await control(page, 'a', EXPAND).click();
  for (const id of DESCENDANTS) await expect(nodeAt(page, id)).toBeVisible();
  const [aa, ab, aba, abb] = await positions(page, DESCENDANTS);
  expect(aa && ab && aa.y < ab.y).toBe(true);
  expect(aba && abb && aba.y < abb.y).toBe(true);
  await expect.poll(() => roots(page)).toEqual(MAP.roots);
  await page.keyboard.press('ControlOrMeta+z');
  for (const id of DESCENDANTS) await expect(nodeAt(page, id)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  await expect.poll(() => roots(page)).toEqual(COLLAPSED_A.roots);
});

for (const theme of ['light', 'dark'] as const) {
  test(`Collapse shortcut and menu hint (${theme})`, async ({ page }) => {
    await seedTheme(page, theme);
    await loadMap(page);
    await box(page, 'a').click();
    for (const label of ['折叠子节点', '展开子节点']) {
      await open(page, 'a');
      await expect(item(page, label).getByText('Ctrl/Cmd+.', { exact: true })).toBeVisible();
      if (label === '折叠子节点')
        await page.screenshot({ path: `${EVIDENCE}/723-collapse-${theme}.png` });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('region', { name: '思维导图画布' })).toBeFocused();
      await page.keyboard.press('ControlOrMeta+.');
      expect(await selectedIds(page)).toEqual(['a']);
      for (const id of DESCENDANTS) {
        if (label === '折叠子节点') await expect(nodeAt(page, id)).toHaveCount(0);
        else await expect(nodeAt(page, id)).toBeVisible();
      }
    }
    await page.keyboard.press('ControlOrMeta+z');
    await expect(control(page, 'a', EXPAND)).toHaveText('4');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(undo(page)).toBeDisabled();
    await expect.poll(() => roots(page)).toEqual(MAP.roots);
  });

  test(`The collapse mark shows on hover and no node moves (${theme})`, async ({ page }) => {
    await seedTheme(page, theme);
    await loadMap(page, withRoot([A, B, { ...C, collapsed: true }]));
    const ids = [...DESCENDANTS, 'r', 'a', 'b', 'ba', 'c', 'f', 'fs', 'fc', 'fd'];
    const before = await positions(page, ids);
    const mark = control(page, 'a', '折叠子节点');
    await expect(mark).toBeHidden();
    await box(page, 'a').hover();
    await expect(mark).toBeVisible();
    await expect(control(page, 'c', '展开子节点（已折叠 1 个节点）')).toBeVisible();
    expect(await positions(page, ids)).toEqual(before);
    const suffix = theme === 'light' ? '' : '-dark';
    await page.screenshot({ path: `${EVIDENCE}/686-collapse-control${suffix}.png` });
  });
}

test('The mark stays visible from the box to the control, then collapses', async ({ page }) => {
  await loadMap(page);
  const from = await centre(box(page, 'a'));
  await page.mouse.move(from.x, from.y);
  const to = await centre(control(page, 'a', '折叠子节点'));
  const steps = 12;
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    await page.mouse.move(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
    expect(await visibility(page, 'a', '折叠子节点')).toBe('visible');
  }
  await page.mouse.down();
  await page.mouse.up();
  for (const id of DESCENDANTS) await expect(nodeAt(page, id)).toHaveCount(0);
  expect(await selectedIds(page)).toEqual([]);
});

test('The control neither drags nor selects: M stays the only selection', async ({ page }) => {
  await loadMap(page, COLLAPSED_A);
  await box(page, 'b').click();
  const before = { at: await positions(page, IDS), pressed: await pressed(page, IDS) };
  const start = await centre(control(page, 'a', EXPAND));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y + 40, { steps: 8 });
  await page.mouse.up();
  expect({ at: await positions(page, IDS), pressed: await pressed(page, IDS) }).toEqual(before);
  expect(await roots(page)).toEqual(COLLAPSED_A.roots);
  await control(page, 'a', EXPAND).click();
  for (const id of DESCENDANTS) await expect(nodeAt(page, id)).toBeVisible();
  expect(await selectedIds(page)).toEqual(['b']);
  expect(await pressed(page, IDS)).toEqual(before.pressed);
  await expect.poll(() => roots(page)).toEqual(MAP.roots);
});

test('The control is inert while a title is edited, and the editor stays open', async ({
  page,
}) => {
  await loadMap(page, COLLAPSED_A);
  await box(page, 'c').dblclick();
  const input = page.getByRole('textbox', { name: '节点标题' });
  await input.fill('编辑中');
  await control(page, 'a', EXPAND).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('编辑中');
  await expect(nodeAt(page, 'aa')).toHaveCount(0);
  await expect(control(page, 'a', EXPAND)).toHaveText('4');
  await input.press('Escape');
  await expect(undo(page)).toBeDisabled();
  expect(await roots(page)).toEqual(COLLAPSED_A.roots);
});

test('After a click the canvas keeps focus and Tab still creates a child', async ({ page }) => {
  await loadMap(page, COLLAPSED_A);
  await box(page, 'b').click();
  await page.getByRole('button', { name: '适应画布', exact: true }).focus();
  await control(page, 'a', EXPAND).click();
  for (const id of DESCENDANTS) await expect(nodeAt(page, id)).toBeVisible();
  await expect(page.getByRole('region', { name: '思维导图画布' })).toBeFocused();
  await page.keyboard.press('Tab');
  const input = page.getByRole('textbox', { name: '节点标题' });
  await expect(input).toBeFocused();
  await input.fill('新子节点');
  await input.press('Enter');
  await expect
    .poll(async () => (await roots(page))[0]?.children[1]?.children.map((child) => child.text))
    .toEqual(['BA', '新子节点']);
});

// Review F1: a note draft still in the textarea commits against the untoggled map, before the toggle.
for (const owner of ['a', 'r'] as const) {
  test(`A note draft on ${owner === 'a' ? 'N' : "N's ancestor"} survives a click on N's control`, async ({
    page,
  }) => {
    await loadMap(page);
    await box(page, owner).click();
    const note = page.getByRole('textbox', { name: '节点备注' });
    await note.fill('草稿');
    await expect(note).toBeFocused();
    await box(page, 'a').hover();
    await control(page, 'a', '折叠子节点').click();
    for (const id of DESCENDANTS) await expect(nodeAt(page, id)).toHaveCount(0);
    const noted = (root: MindNode) => (owner === 'a' ? root.children[0]?.note : root.note);
    await expect.poll(async () => noted((await roots(page))[0] ?? ROOT)).toBe('草稿');
    await box(page, owner).click();
    await expect(note).toHaveValue('草稿');
    await page.keyboard.press('ControlOrMeta+z');
    for (const id of DESCENDANTS) await expect(nodeAt(page, id)).toBeVisible();
    await expect(note).toHaveValue('草稿');
    await expect.poll(async () => noted((await roots(page))[0] ?? ROOT)).toBe('草稿');
  });
}

// Review F2: a touch tap reaches the control, never React Flow's drag, which selects on its start.
test.describe('touch', () => {
  test.use({ hasTouch: true });

  test('A tap on the control toggles N once and keeps M the only selection', async ({ page }) => {
    await loadMap(page, withRoot([A, { ...B, collapsed: true }, C]));
    const visible = ['r', 'a', 'aa', 'ab', 'aba', 'abb', 'b', 'c', 'ca', 'f', 'fs', 'fc', 'fd'];
    await box(page, 'c').click();
    const before = { at: await positions(page, visible), pressed: await pressed(page, visible) };
    const tap = await centre(control(page, 'b', '展开子节点（已折叠 1 个节点）'));
    const point = { id: 1, x: Math.round(tap.x), y: Math.round(tap.y) };
    const client = await page.context().newCDPSession(page);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await client.detach();
    await expect(nodeAt(page, 'ba')).toBeVisible();
    expect(await selectedIds(page)).toEqual(['c']);
    expect(await pressed(page, visible)).toEqual(before.pressed);
    // Exactly the expand: no drop moved or reparented a node.
    await expect.poll(() => roots(page)).toEqual(MAP.roots);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(nodeAt(page, 'ba')).toHaveCount(0);
    // Expanding shifts the layout; once undone, every node is back where it was before the tap.
    await expect.poll(() => positions(page, visible)).toEqual(before.at);
    await expect(undo(page)).toBeDisabled();
  });
});
