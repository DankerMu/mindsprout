import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { MindMap } from '../src/contexts/map/domain/types';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { declaredColor, seedTheme } from './support/theme';

// Evidence for #689 (task 7.6, design D7): the inline title editor on the shared input in both
// themes, on a plain node and on a coloured one. Behaviour is proved by inline-title.spec.ts; this
// spec checks what only the restyle sets. The editor is always focused while open, so the border is
// the focused one: 1 px in the ring token (preflight leaves a native input `border: 0 solid`). The
// node box keeps its one-line height and the editor stays inside the 280 px box. Sizes are read
// unscaled (offsetWidth/offsetHeight), so the fit zoom never enters them.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const MAX_WIDTH = 280;
const LONG_TITLE = '长'.repeat(40);
const MAP: MindMap = {
  id: 'inline-title-theme',
  title: '标题编辑器主题',
  createdAt: '2026-12-17T09:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
  roots: [
    {
      id: 'r',
      text: '中心主题',
      children: [
        { id: 'plain', text: '普通节点', children: [] },
        { id: 'blue', text: '蓝色节点', color: 'blue', children: [] },
        { id: 'long', text: LONG_TITLE, children: [] },
      ],
    },
  ],
};

interface Metrics {
  box: { width: number; height: number };
  editor?: { width: number; height: number };
}

const boxAt = (page: Page, id: string) =>
  page.locator(`.react-flow__node[data-id="${id}"] .mind-node`);

async function sizeOf(page: Page, id: string, editing: boolean): Promise<Metrics> {
  return boxAt(page, id).evaluate((box: HTMLElement, withEditor: boolean) => {
    const metrics: Metrics = { box: { width: box.offsetWidth, height: box.offsetHeight } };
    if (!withEditor) return metrics;
    const input = box.querySelector('input');
    if (!(input instanceof HTMLInputElement)) throw new Error('the editor is not open');
    return { ...metrics, editor: { width: input.offsetWidth, height: input.offsetHeight } };
  }, editing);
}

// Opens the editor on a node, pins its look, and returns the box sizes before and while editing.
async function openEditor(page: Page, theme: 'light' | 'dark', id: string) {
  const before = await sizeOf(page, id, false);
  await boxAt(page, id).dblclick();
  const input = boxAt(page, id).getByRole('textbox', { name: '节点标题' });
  await expect(input).toBeFocused();
  // Soft, so one run reports every look check and still records the sizes.
  await expect.soft(input).toHaveAttribute('data-slot', 'input');
  await expect.soft(input).toHaveCSS('border-top-color', declaredColor(theme, 'ring'));
  await expect.soft(input).toHaveCSS('border-top-width', '1px');
  const during = await sizeOf(page, id, true);
  expect(during.editor?.width).toBeGreaterThan(0);
  expect(during.editor?.width).toBeLessThanOrEqual(MAX_WIDTH);
  expect(during.box.width).toBeLessThanOrEqual(MAX_WIDTH);
  return { input, sizes: { before, during } };
}

for (const theme of ['light', 'dark'] as const) {
  test(`inline title editor on the shared input (${theme})`, async ({ page }) => {
    const expected = collectExpectedResponses(page, []);
    await seedTheme(page, theme);
    await seedRecords(page, [envelopeOf(MAP)]);
    await page.goto(`/maps/${MAP.id}`);
    await expect(page.locator('html')).toHaveClass(theme);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    for (const id of ['r', 'plain', 'blue', 'long']) await expect(boxAt(page, id)).toBeVisible();
    await page.getByRole('button', { name: '适应画布' }).click();

    const metrics: Record<string, unknown> = {};
    for (const id of ['plain', 'long', 'blue']) {
      const { input, sizes } = await openEditor(page, theme, id);
      metrics[id] = sizes;
      // A one-line title keeps the box height (guard: the native input was already 20 px).
      if (id !== 'long') expect(sizes.during.box.height).toBe(sizes.before.box.height);
      if (id === 'blue') {
        await page.screenshot({
          path: `${EVIDENCE}/689-inline-title-${theme}.png`,
          animations: 'disabled',
        });
      }
      await input.press('Escape');
      await expect(input).toHaveCount(0);
    }
    fs.writeFileSync(
      `${EVIDENCE}/689-inline-title-${theme}.json`,
      JSON.stringify(metrics, null, 2),
    );
    expect(await expected.noise()).toEqual([]);
  });
}
