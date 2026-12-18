import { expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import type { MindMap, MindNode } from '../src/contexts/map/domain/types';
import {
  A,
  AA,
  AB,
  B,
  C,
  F,
  MAP,
  ROOT,
  boxOf,
  item,
  loadMap,
  nodeAt,
  openFitted,
  restore,
  roots,
  undo,
} from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { waitForSaved } from './support/save-status';
import { readRecord } from './support/seed';
import { test } from './support/session';

// The mock import walk ("Issue #554 triage, Revision 1"). scripts/e2e-server.mjs forces the mock:
// 150 ms per op. A map-scope import is 7 ops (the title 导入示例, then the tree), so the node count
// after op k is 1, 5, 8, 11, 14, 17, 19; a node-scope import is the same tree without the title,
// 18 new nodes. Every test rejects any console error, warning or uncaught page error.

const EVIDENCE = '.run/ui-evidence';
mkdirSync(EVIDENCE, { recursive: true });
// The first line is the mock subject, so it must not start with `mock:`; no line holds `要点`.
const MARKER = 'pomodoro-554';
const PASTED = `读书笔记 ${MARKER}\n每专注二十五分钟，休息五分钟。\n四轮之后长休息一次。`;
const TITLE = '导入示例';
const COMPLETE = 19;
const SEEDED = 14;
const FIRST_LEVEL = ['要点 1', '要点 2', '要点 3', '要点 4'];

interface Outline {
  text: string;
  children: Outline[];
}
const leaf = (text: string): Outline => ({ text, children: [] });
const IMPORTED: Outline[] = [
  {
    text: '要点 1',
    children: [
      { text: '要点 1.1', children: [leaf('要点 1.1.1'), leaf('要点 1.1.2')] },
      leaf('要点 1.2'),
      leaf('要点 1.3'),
    ],
  },
  { text: '要点 2', children: [leaf('要点 2.1'), leaf('要点 2.2'), leaf('要点 2.3')] },
  { text: '要点 3', children: [leaf('要点 3.1'), leaf('要点 3.2'), leaf('要点 3.3')] },
  { text: '要点 4', children: [leaf('要点 4.1'), leaf('要点 4.2'), leaf('要点 4.3')] },
];

const nodes = (page: Page) => page.locator('.react-flow__node');
const node = (page: Page, text: string) =>
  nodes(page).getByRole('button', { name: text, exact: true });
const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
const title = (page: Page) => page.getByTestId('editor-title');
const canvas = (page: Page) => page.getByRole('region', { name: '思维导图画布' });

// Server-generated ids are random, so imported nodes compare by text and shape only.
function outline({ text, children }: MindNode): Outline {
  return { text, children: children.map(outline) };
}

async function capture(page: Page, name: string) {
  await page.screenshot({ path: `${EVIDENCE}/text-import-${name}.png`, fullPage: true });
}

async function openNewMap(page: Page): Promise<string> {
  await page.goto('/');
  await expect(page.getByText('还没有导图')).toBeVisible();
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(nodes(page)).toHaveText(['新导图']);
  return new URL(page.url()).pathname.slice('/maps/'.length);
}

async function fillPaste(page: Page, text = PASTED) {
  await page
    .getByRole('radiogroup', { name: '输入方式' })
    .getByRole('radio', { name: '粘贴文本' })
    .check();
  await page.getByRole('textbox', { name: '粘贴文本' }).fill(text);
}

async function importFromForm(page: Page) {
  await page.getByRole('button', { name: '导入', exact: true }).click();
}

// Resolves in the first animation frame where op 2 (`要点 1`–`要点 4`) is rendered, sampling the
// node count in that same frame.
async function firstLevel(page: Page): Promise<number> {
  const sample = await page.waitForFunction(
    () =>
      document.querySelector('.react-flow__node [aria-label="要点 4"]') !== null &&
      document.querySelectorAll('.react-flow__node').length,
    undefined,
    { polling: 'raf' },
  );
  return (await sample.jsonValue()) as number;
}

async function expectComplete(page: Page) {
  await expect(nodes(page)).toHaveCount(COMPLETE);
  await expect(stop(page)).toHaveCount(0);
  await expect(title(page)).toHaveText(TITLE);
  await expect(node(page, TITLE)).toBeVisible();
}

test.describe('text-import', () => {
  let noise: () => Promise<string[]>;
  test.beforeEach(({ page }) => {
    const collector = collectExpectedResponses(page, []);
    noise = () => collector.noise();
  });
  test.afterEach(async () => {
    expect(await noise()).toEqual([]);
  });

  test('Empty canvas import', async ({ page }) => {
    const id = await openNewMap(page);
    await fillPaste(page);
    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/maps/${id}` &&
        response.request().method() === 'PUT' &&
        (response.request().postData() ?? '').includes('要点 1.1.2'),
    );
    await importFromForm(page);
    await expectComplete(page);
    const response = await saved;
    expect(response.ok()).toBe(true);
    expect(response.request().postData()).not.toContain(MARKER);
    const record = (await readRecord(page, id)) as { map: MindMap };
    expect(JSON.stringify(record)).not.toContain(MARKER);
    expect(record.map.title).toBe(TITLE);
    expect(record.map.roots.map(outline)).toEqual([{ text: TITLE, children: IMPORTED }]);
    await capture(page, 'map-complete');
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(nodes(page)).toHaveCount(COMPLETE);
    await expect(title(page)).toHaveText(TITLE);
    await expect(node(page, '要点 1.1.2')).toBeVisible();
    await capture(page, 'map-reloaded');
  });

  test('Undo map import', async ({ page }) => {
    await openNewMap(page);
    await fillPaste(page);
    await importFromForm(page);
    await expectComplete(page);
    // The canvas takes focus when the session ends (#343); the effect flushes after paint.
    await expect(canvas(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(nodes(page)).toHaveText(['新导图']);
    // The rename is map metadata, not part of the undo step.
    await expect(title(page)).toHaveText(TITLE);
    await capture(page, 'map-undone');
  });

  test('Node menu import appends after existing children', async ({ page }) => {
    await loadMap(page);
    await expect(nodes(page)).toHaveCount(SEEDED);
    await openFitted(page, 'a');
    await item(page, '导入文本…').click();
    const dialog = page.getByRole('dialog', { name: '导入到「A」', exact: true });
    await dialog.getByRole('textbox', { name: '要导入的文本' }).fill(PASTED);
    await dialog.getByRole('button', { name: '导入', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(nodes(page)).toHaveCount(SEEDED + COMPLETE - 1);
    await expect(stop(page)).toHaveCount(0);
    const expected = [{ ...ROOT, children: [{ ...A, children: [AA, AB, ...IMPORTED] }, B, C] }, F];
    await expect
      .poll(async () => {
        const [root, ...floating] = await roots(page);
        if (root === undefined) return undefined;
        const [a, ...siblings] = root.children;
        if (a === undefined) return undefined;
        const appended = a.children.slice(2).map(outline);
        return [
          {
            ...root,
            children: [{ ...a, children: [...a.children.slice(0, 2), ...appended] }, ...siblings],
          },
          ...floating,
        ];
      })
      .toEqual(expected);
    const record = (await readRecord(page, MAP.id)) as { map: MindMap };
    expect(record.map.title).toBe(MAP.title);
    expect(JSON.stringify(record)).not.toContain(MARKER);
    await expect(title(page)).toHaveText(MAP.title);
    // Fit so the old children AA and AB are in the screenshot above the appended ones.
    await page.getByRole('button', { name: '适应画布' }).click();
    await capture(page, 'node-appended');
    await restore(page);
  });

  // text-import "Dialog names its target", "Target with an empty title" and "Long target title"
  // (design D7): the accessible name is the whole title and the visible title stays inside.
  test('Node menu import dialog names its target', async ({ page }) => {
    const long = '长'.repeat(200);
    await loadMap(page, {
      ...MAP,
      roots: [{ ...ROOT, children: [A, { ...B, text: long }, C] }, F],
    });
    for (const [id, target] of [
      ['a', 'A'],
      ['f', '未命名节点'],
      ['b', long],
    ] as const) {
      await openFitted(page, id);
      await item(page, '导入文本…').click();
      const name = `导入到「${target}」`;
      const dialog = page.getByRole('dialog', { name, exact: true });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('textbox', { name: '要导入的文本' })).toBeFocused();
      const heading = dialog.getByRole('heading', { name, exact: true });
      const outer = await boxOf(dialog);
      const inner = await boxOf(heading);
      expect(inner.x).toBeGreaterThanOrEqual(outer.x);
      expect(inner.y).toBeGreaterThanOrEqual(outer.y);
      expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
      expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
      const clipped = await heading.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      );
      expect(clipped).toBe(target === long);
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(canvas(page)).toBeFocused();
    }
  });

  // text-import "A press outside keeps the dialog" and "Focus returns to the canvas on every close"
  // (design D7). The modal backdrop takes the press, so it is a mouse press at a node's centre.
  test('Node menu import dialog survives a press outside and every close focuses the canvas', async ({
    page,
  }) => {
    await loadMap(page);
    const dialog = page.getByRole('dialog', { name: '导入到「A」', exact: true });
    const input = dialog.getByRole('textbox', { name: '要导入的文本' });
    const selected = () =>
      page
        .locator('.react-flow__node.selected')
        .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-id')));
    const chooseImport = async () => {
      await openFitted(page, 'a');
      await item(page, '导入文本…').click();
      await expect(input).toBeFocused();
    };

    await chooseImport();
    await input.fill(PASTED);
    const before = await selected();
    const popup = await boxOf(dialog);
    let press: { x: number; y: number } | undefined;
    for (const id of ['r', 'b', 'c', 'ba', 'ca', 'fs', 'fc', 'fd']) {
      if (before.includes(id)) continue;
      const box = await boxOf(nodeAt(page, id));
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const inside =
        point.x >= popup.x &&
        point.x <= popup.x + popup.width &&
        point.y >= popup.y &&
        point.y <= popup.y + popup.height;
      if (!inside) {
        press = point;
        break;
      }
    }
    if (press === undefined) throw new Error('every node lies under the dialog');
    await page.mouse.click(press.x, press.y);
    await expect(dialog).toBeVisible();
    await expect(input).toHaveValue(PASTED);
    expect(await selected()).toEqual(before);
    expect(await roots(page)).toEqual(MAP.roots);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      // The theme class lands in next-themes' media listener, a frame after emulateMedia.
      await expect.poll(() => page.locator('html').getAttribute('class')).toContain(scheme);
      await page.screenshot({ path: `${EVIDENCE}/694-import-dialog-${scheme}.png` });
    }

    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(canvas(page)).toBeFocused();
    // Out of the accessibility tree while the modal is open, so checked once it is closed.
    await expect(undo(page)).toBeDisabled();

    await chooseImport();
    await input.fill(PASTED);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(canvas(page)).toBeFocused();
    await expect(undo(page)).toBeDisabled();

    await chooseImport();
    await input.fill(PASTED);
    await dialog.getByRole('button', { name: '导入', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(canvas(page)).toBeFocused();
    await expect(nodes(page)).toHaveCount(SEEDED + COMPLETE - 1);
    await expect(stop(page)).toHaveCount(0);
    await expect(canvas(page)).toBeFocused();
    await restore(page);
  });

  test('Stop mid-import keeps the partial tree', async ({ page }) => {
    await openNewMap(page);
    await fillPaste(page);
    await importFromForm(page);
    expect(await firstLevel(page)).toBeLessThan(COMPLETE);
    await stop(page).click();
    await expect(stop(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '关闭提示' })).toHaveCount(0);
    const count = await nodes(page).count();
    expect(count).toBeGreaterThanOrEqual(5);
    expect(count).toBeLessThanOrEqual(17);
    await expect(node(page, '要点 1.1.1')).toHaveCount(0);
    // Longer than the rest of the stream (5 × 150 ms): a stream still running would add nodes.
    await page.waitForTimeout(1000);
    await expect(nodes(page)).toHaveCount(count);
    for (const text of FIRST_LEVEL) await expect(node(page, text)).toBeVisible();
    await expect(title(page)).toHaveText(TITLE);
    await expect(node(page, TITLE)).toBeVisible();
    await capture(page, 'stopped');
    await page.getByRole('button', { name: '适应画布' }).click();
    await node(page, TITLE).click();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('textbox', { name: '节点标题' })).toBeFocused();
    await expect(nodes(page)).toHaveCount(count + 1);
  });

  test('Error with partial results', async ({ page }) => {
    await openNewMap(page);
    await fillPaste(page, `mock:error-after-1\n${PASTED}`);
    await importFromForm(page);
    await expect(
      page.getByRole('alert').filter({ hasText: '导入中断：AI 服务出错，请稍后重试' }),
    ).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    await expect(nodes(page)).toHaveCount(5);
    for (const text of FIRST_LEVEL) await expect(node(page, text)).toBeVisible();
    // This script sends no title op, so the root and the title keep 新导图.
    await expect(node(page, '新导图')).toBeVisible();
    await expect(title(page)).toHaveText('新导图');
    await capture(page, 'stream-error');
  });

  test('Leaving during import saves the partial tree', async ({ page }) => {
    await openNewMap(page);
    await fillPaste(page);
    await importFromForm(page);
    await firstLevel(page);
    // No wait: 新建导图 routes client-side, so goBack() unloads no document; the import must still run.
    await page.goBack();
    await expect(page.getByRole('listitem').getByRole('link')).toHaveText([TITLE]);
    await page.getByRole('link', { name: TITLE, exact: true }).click();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    for (const text of FIRST_LEVEL) await expect(node(page, text)).toBeVisible();
    const count = await nodes(page).count();
    expect(count).toBeGreaterThanOrEqual(5);
    expect(count).toBeLessThan(COMPLETE);
    await capture(page, 'left-reopened');
  });
});
