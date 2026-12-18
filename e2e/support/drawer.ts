import { expect, type Page } from '@playwright/test';
import type { MindMap, MindNode } from '../../src/contexts/map/domain/types';
import { boxOf, nodeAt } from './context-menu';
import { envelopeOf, seedRecords } from './seed';

// The map and canvas helpers of the editor drawer walks at 390 x 844 (design D13), shared by
// e2e/chat-drawer.spec.ts and e2e/note-drawer.spec.ts.

// Seven branches make the fitted tree tall, so some of them sit above the drawer's top edge.
export const ROOT: MindNode = {
  id: 'r',
  text: '中心主题',
  children: ['一', '二', '三', '四', '五', '六', '七'].map((digit, index) => ({
    id: `n${String(index + 1)}`,
    text: `分支${digit}`,
    children: [],
  })),
};

export const region = (page: Page) =>
  page.getByRole('region', { name: '思维导图画布', exact: true });

// Seeds `map`, a tree on ROOT, opens it and waits until its last branch shows.
export async function openSeeded(page: Page, map: MindMap): Promise<void> {
  await seedRecords(page, [envelopeOf(map)]);
  await page.goto(`/maps/${map.id}`);
  await expect(page.getByTestId('editor-title')).toHaveText(map.title);
  await expect(nodeAt(page, 'n7')).toBeVisible();
}

export async function selectedIds(page: Page): Promise<string[]> {
  return page
    .locator('.react-flow__node:has([aria-pressed="true"])')
    .evaluateAll((nodes) => nodes.map((element) => element.getAttribute('data-id') ?? ''));
}

export async function select(page: Page, id: string): Promise<void> {
  await nodeAt(page, id).click();
  await expect.poll(() => selectedIds(page)).toEqual([id]);
}

// Pans the canvas with the middle button, from blank pane, until node `id` sits in the band
// between the canvas's top edge and the drawer, left of the toolbar, and returns its centre once a
// hit test there reaches the node: a spot of the canvas nothing covers.
export async function bringToTop(page: Page, id: string): Promise<{ x: number; y: number }> {
  const canvas = await boxOf(region(page));
  const start = await boxOf(nodeAt(page, id));
  const x = Math.round(canvas.x + canvas.width / 2);
  const y = Math.round(canvas.y + canvas.height - 80);
  const distance = Math.round(start.y + start.height / 2 - (canvas.y + 36));
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x, y - distance, { steps: 10 });
  await page.mouse.up({ button: 'middle' });
  const end = await boxOf(nodeAt(page, id));
  const centre = { x: end.x + end.width / 2, y: end.y + end.height / 2 };
  const hit = await page.evaluate(
    ({ x: left, y: top }) =>
      document.elementFromPoint(left, top)?.closest('.react-flow__node')?.getAttribute('data-id'),
    centre,
  );
  expect(hit).toBe(id);
  return centre;
}
