import { expect, type Page } from '@playwright/test';
import { edgeGeometry } from './support/canvas-geometry';
import { nodeAt } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { chooseFromMore, entry, more } from './support/overflow-menu';
import { renameRoot, waitForSaved } from './support/save-status';
import { envelopeOf, readRecord, seedRecords, withFreshRequest } from './support/seed';
import { test } from './support/session';

const root = {
  id: 'root',
  text: '春游',
  children: [
    { id: 'a', text: '路线', children: [] },
    { id: 'b', text: '物资', children: [] },
  ],
};
const original = {
  id: 'excursion',
  title: '活动计划',
  roots: [root],
  createdAt: '2026-12-18T08:00:00.000Z',
  updatedAt: '2026-12-18T09:00:00.000Z',
};
const control = { ...original, id: 'other', title: '另一份计划' };
const api = '/api/maps/' + original.id;

async function expectVersions(page: Page, count: number) {
  await withFreshRequest(page, async (request) => {
    const response = await request.get(api + '/versions');
    expect(response.status()).toBe(200);
    const body = (await response.json()) as { versions: unknown[] };
    expect(body.versions).toHaveLength(count);
  });
}

async function expectDirection(page: Page, direction: 'LR' | 'BOTH') {
  await expect(nodeAt(page, 'root')).toHaveText(root.text);
  await expect(async () => {
    const [first, second] = await edgeGeometry(page, [
      { source: 'root', target: 'a' },
      { source: 'root', target: 'b' },
    ]);
    if (!first || !second) throw Error('Missing branches');
    const parent = first.source.node;
    const a = first.target.node;
    const b = second.target.node;
    expect(a.x).toBeGreaterThan(parent.x + parent.width);
    if (direction === 'BOTH') expect(b.x + b.width).toBeLessThan(parent.x);
    else {
      expect(b.x).toBeGreaterThan(parent.x + parent.width);
      expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
    }
  }).toPass({ timeout: 5000 }); // React Flow measures and fits nodes after opening the document.
  for (const id of ['root', 'a', 'b']) await expect(nodeAt(page, id)).toBeInViewport({ ratio: 1 });

  const narrow = await more(page).isVisible();
  if (narrow) {
    await more(page).click();
    await entry(page, '视图与操作').press('ArrowRight');
  } else await page.getByRole('button', { name: '视图与操作' }).click();
  const group = page.getByRole('group', { name: '布局' });
  await expect(group.getByRole('menuitemradio', { checked: true })).toHaveText(
    direction === 'BOTH' ? '左右展开' : '从左向右',
  );
  await page.keyboard.press('Escape');
  if (narrow) await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
}

test('layout follows one map across browsers and survives version restore', async ({
  page,
  browser,
  baseURL,
}) => {
  if (!baseURL) throw Error('Missing Playwright baseURL');
  const desktopErrors = collectExpectedResponses(page, []);
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedRecords(page, [envelopeOf(original), envelopeOf(control)]);
  await page.goto('/maps/' + original.id);
  await expectDirection(page, 'LR');
  expect(await readRecord(page, original.id)).toEqual(envelopeOf(original).value);
  await expectVersions(page, 0);

  await page.getByRole('button', { name: '视图与操作' }).click();
  const [save] = await Promise.all([
    page.waitForResponse(
      (r) => new URL(r.url()).pathname === api && r.request().method() === 'PUT',
    ),
    page.getByRole('menuitemradio', { name: '左右展开' }).click(),
  ]);
  expect(save.status()).toBe(204);
  await waitForSaved(page);
  await expectDirection(page, 'BOTH');
  const saved = { map: { layout: 'BOTH', roots: original.roots } };
  expect(await readRecord(page, original.id)).toMatchObject(saved);
  await expectVersions(page, 0);
  await page.screenshot({ path: '.run/ui-evidence/1083-layout-1280.png' });

  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    storageState: { cookies: await page.context().cookies(), origins: [] },
  });
  try {
    const mobile = await context.newPage();
    const mobileErrors = collectExpectedResponses(mobile, []);
    await mobile.goto('/maps/' + original.id);
    await expectDirection(mobile, 'BOTH');
    await mobile.screenshot({ path: '.run/ui-evidence/1083-layout-390.png' });

    await mobile.goto('/maps/' + control.id);
    await expect(mobile.getByTestId('editor-title')).toHaveText(control.title);
    await expectDirection(mobile, 'LR');
    expect(await readRecord(mobile, control.id)).toEqual(envelopeOf(control).value);
    await mobile.goto('/maps/' + original.id);
    await expectDirection(mobile, 'BOTH');

    await renameRoot(mobile, '秋游');
    await expect(nodeAt(mobile, 'root')).toHaveText('秋游');
    await waitForSaved(mobile);
    expect(await readRecord(mobile, original.id)).toMatchObject({
      map: { layout: 'BOTH', roots: [{ ...root, text: '秋游' }] },
    });
    await expectVersions(mobile, 1);
    await chooseFromMore(mobile, '版本');
    const history = mobile.getByRole('dialog', { name: '版本历史' });
    const rows = history.getByRole('listitem');
    await expect(rows).toHaveCount(1);
    await rows.getByRole('button').click();
    const [restore] = await Promise.all([
      mobile.waitForResponse('**' + api + '/versions/*/restore'),
      mobile.getByRole('alertdialog').getByRole('button', { name: '恢复' }).click(),
    ]);
    expect(restore.status()).toBe(200);
    const restored: unknown = await restore.json();
    expect(restored).toMatchObject(saved);
    await expect(history).toHaveCount(0);
    await expectDirection(mobile, 'BOTH');
    await expectVersions(mobile, 2);
    expect(await readRecord(mobile, original.id)).toEqual(restored);
    await mobile.reload();
    await expectDirection(mobile, 'BOTH');
    await mobile.screenshot({ path: '.run/ui-evidence/1083-restored-390.png' });
    expect(await mobileErrors.noise()).toEqual([]);
    expect(await desktopErrors.noise()).toEqual([]);
  } finally {
    await context.close();
  }
});
