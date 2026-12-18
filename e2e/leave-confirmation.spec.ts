import * as fs from 'node:fs';
import { expect, type Dialog, type Page } from '@playwright/test';
import { collectExpectedResponses } from './support/expected-responses';
import {
  controlWrites,
  holdWrites,
  renameRoot,
  returnToLibrary,
  saveStatus,
  waitForSaved,
} from './support/save-status';
import { envelopeOf, readRecord, seedRecords } from './support/seed';
import { test } from './support/session';

// Task 6.8b (design D10; map-persistence delta "Leaving with unsaved changes asks for
// confirmation"): reloading while the header reads 保存中… or 保存失败 raises the browser's
// beforeunload dialog; 已保存 and 返回导图列表 raise none. Every dialog listener settles the dialog
// (an unsettled one hangs the page). Edits are real double-clicks and key presses, because
// Chromium asks only on a page with user activation. A held PUT keeps 保存中… without racing the
// 500 ms save delay.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });

const MAP = {
  id: 'leave-confirmation',
  title: '离开确认',
  createdAt: '2026-12-18T09:00:00.000Z',
  updatedAt: '2026-12-18T09:00:00.000Z',
  roots: [{ id: 'root', text: '根节点', children: [{ id: 'c1', text: '子节点', children: [] }] }],
};
const PATH = `/api/maps/${MAP.id}`;
const CLOCK_START = '2026-12-18T10:00:00.000Z';
const CLOCK_PAUSED = '2026-12-18T11:00:00.000Z';

// Counts the beforeunload dialogs and settles every dialog with `settle`.
function countLeaveDialogs(page: Page, settle: 'accept' | 'dismiss'): { count: number } {
  const seen = { count: 0 };
  page.on('dialog', (dialog: Dialog) => {
    if (dialog.type() === 'beforeunload') seen.count += 1;
    void dialog[settle]();
  });
  return seen;
}

async function openMap(page: Page): Promise<void> {
  await seedRecords(page, [envelopeOf(MAP)]);
  await page.goto(`/maps/${MAP.id}`);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(page.getByTestId('editor-title')).toHaveText(MAP.title);
  await expect(saveStatus(page)).toHaveText('已保存');
}

const rootNode = (page: Page) => page.locator('.react-flow__node[data-id="root"]');

// The reload is started inside the page: an awaited page.reload() never settles after a dismiss.
async function startReload(page: Page): Promise<void> {
  await page.evaluate(() => {
    location.reload();
  });
}

async function reloadToLoad(page: Page): Promise<void> {
  await Promise.all([page.waitForEvent('load'), startReload(page)]);
}

async function backToLibrary(page: Page): Promise<void> {
  await returnToLibrary(page).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByTestId('app-ready')).toBeVisible();
}

test.describe('leave confirmation (beforeunload)', () => {
  test('a reload during the save delay asks; staying saves the rename, leaving reloads', async ({
    page,
  }) => {
    const expected = collectExpectedResponses(page, []);
    const control = await controlWrites(page, MAP.id);
    const release = holdWrites(control);
    await openMap(page);
    await renameRoot(page, '留下的改名');
    await expect(rootNode(page)).toHaveText('留下的改名');
    await expect(saveStatus(page)).toHaveText('保存中…');

    let dismissed = 0;
    page.once('dialog', (dialog) => {
      if (dialog.type() === 'beforeunload') dismissed += 1;
      void dialog.dismiss();
    });
    const url = page.url();
    await startReload(page);
    expect(dismissed).toBe(1);
    expect(page.url()).toBe(url);
    await expect(rootNode(page)).toHaveText('留下的改名');
    await expect(saveStatus(page)).toHaveText('保存中…');
    await page.screenshot({ path: `${EVIDENCE}/683-leave-dismissed.png` });

    release();
    await waitForSaved(page);
    expect(await readRecord(page, MAP.id)).toMatchObject({
      map: { roots: [{ id: 'root', text: '留下的改名' }] },
    });

    // Leaving: the held write is never answered; the pagehide flush is best-effort, so the record
    // is not read afterwards.
    holdWrites(control);
    await renameRoot(page, '离开时的改名');
    await expect(rootNode(page)).toHaveText('离开时的改名');
    await expect(saveStatus(page)).toHaveText('保存中…');
    let accepted = 0;
    page.once('dialog', (dialog) => {
      if (dialog.type() === 'beforeunload') accepted += 1;
      void dialog.accept();
    });
    await reloadToLoad(page);
    expect(accepted).toBe(1);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(saveStatus(page)).toHaveText('已保存');
    // A fresh document: the first navigation was a goto, this one is the reload.
    const navigation = await page.evaluate(() =>
      performance
        .getEntriesByType('navigation')
        .map((entry) => (entry as PerformanceNavigationTiming).type),
    );
    expect(navigation).toStrictEqual(['reload']);
    expect(await expected.noise()).toStrictEqual([]);
  });

  test('a reload after a failed save asks', async ({ page }) => {
    const expected = collectExpectedResponses(page, [{ url: PATH, status: 500 }]);
    const control = await controlWrites(page, MAP.id);
    control.status = 500;
    await openMap(page);
    await renameRoot(page, '保存失败的改名');
    await expect(rootNode(page)).toHaveText('保存失败的改名');
    await expect(saveStatus(page)).toContainText('保存失败');
    const dialogs = countLeaveDialogs(page, 'dismiss');

    await startReload(page);

    expect(dialogs.count).toBe(1);
    await expect(saveStatus(page)).toContainText('保存失败');
    await expect(rootNode(page)).toHaveText('保存失败的改名');
    expect(control.writes).toBe(1);
    expect(await expected.noise()).toStrictEqual([]);
  });

  test('a reload at 已保存 does not ask', async ({ page }) => {
    const expected = collectExpectedResponses(page, []);
    await openMap(page);
    await renameRoot(page, '已保存的改名');
    await expect(rootNode(page)).toHaveText('已保存的改名');
    await waitForSaved(page);
    const dialogs = countLeaveDialogs(page, 'accept');

    await reloadToLoad(page);

    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(rootNode(page)).toHaveText('已保存的改名');
    expect(dialogs.count).toBe(0);
    expect(await expected.noise()).toStrictEqual([]);
  });

  test('返回导图列表 right after an edit does not ask, and the unmount flush saves it', async ({
    page,
  }) => {
    const expected = collectExpectedResponses(page, []);
    const control = await controlWrites(page, MAP.id);
    await page.clock.install({ time: CLOCK_START });
    await openMap(page);
    const dialogs = countLeaveDialogs(page, 'accept');
    // Paused time keeps the 500 ms autosave from writing first: only the unmount flush can write.
    await page.clock.pauseAt(CLOCK_PAUSED);
    await renameRoot(page, '返回前的改名');
    await expect(rootNode(page)).toHaveText('返回前的改名');
    await expect(saveStatus(page)).toHaveText('保存中…');
    expect(control.writes).toBe(0);

    await backToLibrary(page);

    await expect.poll(() => control.writes).toBe(1);
    await expect
      .poll(() => readRecord(page, MAP.id))
      .toMatchObject({ map: { roots: [{ id: 'root', text: '返回前的改名' }] } });
    await page.clock.resume();
    expect(control.writes).toBe(1);
    expect(dialogs.count).toBe(0);
    expect(await expected.noise()).toStrictEqual([]);
  });

  test('返回导图列表 after a failed save does not ask; the unmount flush is one more write', async ({
    page,
  }) => {
    const expected = collectExpectedResponses(page, [{ url: PATH, status: 500 }]);
    const control = await controlWrites(page, MAP.id);
    control.status = 500;
    await openMap(page);
    await renameRoot(page, '失败后返回');
    await expect(rootNode(page)).toHaveText('失败后返回');
    await expect(saveStatus(page)).toContainText('保存失败');
    expect(control.writes).toBe(1);
    const dialogs = countLeaveDialogs(page, 'accept');

    await backToLibrary(page);

    await expect.poll(() => control.writes).toBe(2);
    expect(dialogs.count).toBe(0);
    expect(await readRecord(page, MAP.id)).toStrictEqual(envelopeOf(MAP).value);
    expect(await expected.noise()).toStrictEqual([]);
  });
});
