import { expect, type Locator, type Page } from '@playwright/test';
import type { ColorToken, MindMap, MindNode } from '../../src/contexts/map/domain/types';
import { waitForSaved } from './save-status';
import { envelopeOf, readRecord, seedRecords } from './seed';

export const AA: MindNode = { id: 'aa', text: 'AA', children: [] };
export const AB: MindNode = {
  id: 'ab',
  text: 'AB',
  children: [
    { id: 'aba', text: 'ABA', children: [] },
    { id: 'abb', text: 'ABB', children: [] },
  ],
};
export const A: MindNode = { id: 'a', text: 'A', children: [AA, AB] };
export const B: MindNode = {
  id: 'b',
  text: 'B',
  children: [{ id: 'ba', text: 'BA', children: [] }],
};
export const C: MindNode = {
  id: 'c',
  text: 'C',
  children: [{ id: 'ca', text: 'CA', children: [] }],
};
export const ROOT: MindNode = { id: 'r', text: 'Root', children: [A, B, C] };
export const FC: MindNode = {
  id: 'fc',
  text: 'Detach C',
  children: [{ id: 'fd', text: 'Descendant', children: [] }],
};
export const FS: MindNode = { id: 'fs', text: 'Before C', children: [] };
export const F: MindNode = {
  id: 'f',
  // Empty text gives a font-independent 24px width and an exactly representable CSSOM position.
  text: '',
  position: { x: 700.25, y: 200.75 },
  children: [FS, FC],
};
export const MAP: MindMap = {
  id: 'context-menu',
  title: '节点菜单',
  createdAt: '2026-11-05T09:00:00.000Z',
  updatedAt: '2026-11-05T10:00:00.000Z',
  roots: [ROOT, F],
};
export const nodeAt = (page: Page, id: string) =>
  page.locator(`.react-flow__node[data-id="${id}"]`);
export const item = (page: Page, label: string) =>
  page.getByRole('menuitem', { name: label, exact: true });
export const COLOR_LABELS: Record<ColorToken | 'clear', string> = {
  red: '红',
  orange: '橙',
  yellow: '黄',
  green: '绿',
  blue: '蓝',
  purple: '紫',
  clear: '无颜色',
};
export const undo = (page: Page) => page.getByRole('button', { name: '撤销', exact: true });
export const redo = (page: Page) => page.getByRole('button', { name: '重做', exact: true });

export async function open(page: Page, id: string) {
  await nodeAt(page, id).click({ button: 'right' });
  // A submenu is a popup with role menu of its own, so the node menu is addressed by its name.
  await expect(page.getByRole('menu', { name: '节点菜单', exact: true })).toBeVisible();
}

export async function openFitted(page: Page, id: string) {
  await page.getByRole('button', { name: '适应画布', exact: true }).click();
  await open(page, id);
}

export async function roots(page: Page) {
  const record = (await readRecord(page, MAP.id)) as { map: MindMap };
  return record.map.roots;
}

// Undoes back to `expected` and waits for 已保存, so a reload after it unloads no unsaved edit.
export async function restore(page: Page, expected = MAP.roots) {
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect(undo(page)).toBeDisabled();
  await expect.poll(() => roots(page)).toEqual(expected);
  await waitForSaved(page);
}

export async function loadMap(page: Page, map = MAP) {
  await seedRecords(page, [envelopeOf(map)]);
  await page.goto(`/maps/${map.id}`);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await page.getByRole('button', { name: '适应画布' }).click();
  await expect(nodeAt(page, 'fd')).toBeVisible();
}

export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('missing geometry');
  return box;
}

export async function nodeStyle(page: Page, id: string) {
  return nodeAt(page, id)
    .locator('.mind-node')
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, color: style.color, shadow: style.boxShadow };
    });
}

// canvas-editing "Context menu", Disabled items: the disabled item shows its reason as visible text,
// has it as its accessible description, and keeps its label as its accessible name.
export async function expectReason(page: Page, label: string, reason: string) {
  const entry = item(page, label);
  await expect(entry).toBeDisabled();
  await expect(entry).toHaveAccessibleName(label);
  await expect(entry).toHaveAccessibleDescription(reason);
  await expect(entry.getByText(reason, { exact: true })).toBeVisible();
}
