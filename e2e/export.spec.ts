import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { collectExpectedResponses } from './support/expected-responses';
import { entry, more } from './support/overflow-menu';
import * as save from './support/save-status';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { seedTheme } from './support/theme';

const book = { id: 'a', text: '文学', note: '每月两本', children: [] };
const map = {
  id: 'text-export',
  title: '读书计划',
  createdAt: '2026-12-18T09:00:00.000Z',
  updatedAt: '2026-12-18T09:00:00.000Z',
  roots: [{ id: 'root', text: '书目', children: [book] }],
};

for (const theme of ['light', 'dark'] as const) {
  test('text export while saving (' + theme + ')', async ({ page }) => {
    const errors = collectExpectedResponses(page, []);
    await seedTheme(page, theme);
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedRecords(page, [envelopeOf(map)]);
    await page.goto('/');
    const row = page.getByRole('listitem').filter({ hasText: map.title });
    await expect(row).toBeVisible();
    await expect(row.getByText('导出')).toHaveCount(0);
    await expect(row.getByRole('button', { name: '导出' })).toHaveCount(0);
    await row.getByRole('link').click();
    await expect(page.getByTestId('session-username')).toBeVisible();
    const writes = await save.controlWrites(page, map.id);
    const release = save.holdWrites(writes);
    try {
      await save.renameRoot(page, '新标题');
      await expect.poll(() => writes.writes).toBe(1);
      await page.evaluate(() => {
        const create = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (blob) => {
          if (blob instanceof Blob) document.body.dataset.downloadType = blob.type;
          return create(blob);
        };
      });
      const requests: string[] = [];
      page.on('request', (request) => requests.push(request.url()));
      for (const [width, format, ext, type] of [
        [1280, 'Markdown', 'md', 'text/markdown'],
        [1280, 'OPML', 'opml', 'text/x-opml'],
        [390, 'OPML', 'opml', 'text/x-opml'],
      ] as const) {
        const trigger = page.getByRole('button', { name: '导出' });
        if (width === 390) {
          await page.setViewportSize({ width, height: 844 });
          await expect(trigger).toHaveCount(0);
          const title = await page.getByTestId('editor-title').boundingBox();
          const button = await more(page).boundingBox();
          if (!title || !button) throw Error('missing header controls');
          expect(Math.abs(title.y + title.height / 2 - button.y - button.height / 2)).toBeLessThan(
            2,
          );
          await more(page).click();
          await entry(page, '导出').click();
        } else await trigger.click();
        const item = page.getByRole('menuitem', { name: format, exact: true });
        await expect(item).toBeInViewport({ ratio: 1 });
        await expect(save.saveStatus(page)).toHaveText('保存中…');
        if (width === 390 || ext === 'md')
          await page.screenshot({
            path: '.run/ui-evidence/717-export-' + String(width) + '-' + theme + '.png',
          });
        await page.evaluate(() => {
          delete document.body.dataset.downloadType;
        });
        const [file] = await Promise.all([page.waitForEvent('download'), item.click()]);
        expect(file.suggestedFilename()).toBe(map.title + '.' + ext);
        await expect(page.locator('body')).toHaveAttribute('data-download-type', type);
        const text = await readFile(await file.path(), 'utf8');
        if (ext === 'md') expect(text).toBe('# 新标题\n\n- 文学\n\n  每月两本\n');
        else {
          expect(text).toContain('<title>读书计划</title>');
          expect(text).toContain(
            '<outline text="新标题">\n      <outline text="文学" _note="每月两本"/>',
          );
        }
      }
      expect(requests).toEqual([]);
    } finally {
      release();
    }
    await save.waitForSaved(page);
    expect(await errors.noise()).toEqual([]);
  });
}
