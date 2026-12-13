import * as fs from 'node:fs';
import { expect } from '@playwright/test';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { seedTheme } from './support/theme';

// Evidence for #674 (design D14 "Library rows", spec map-library "Readable list presentation"):
// the restyled library with its rows, the inline rename form and the inline delete confirmation,
// in both themes, with zero console errors.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });

const UPDATED_AT = ['2026-11-05T10:00:00.000Z', '2026-11-05T11:00:00.000Z'] as const;
const MAPS = (['读书笔记', '方案提纲'] as const).map((title, index) => ({
  id: `library-theme-${String(index)}`,
  title,
  createdAt: UPDATED_AT[0],
  updatedAt: UPDATED_AT[index],
  roots: [{ id: `library-theme-${String(index)}-root`, text: title, children: [] }],
}));

for (const theme of ['light', 'dark'] as const) {
  test(`library: rows, rename form and delete confirmation (${theme})`, async ({ page }) => {
    const expected = collectExpectedResponses(page, []);
    await seedTheme(page, theme);
    await seedRecords(
      page,
      MAPS.map((map) => envelopeOf(map)),
    );
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(theme);
    const rows = page.getByRole('region', { name: '导图列表' }).getByRole('listitem');
    await expect(rows.getByRole('link')).toHaveText(['方案提纲', '读书笔记']);
    await expect(rows.first()).toContainText('更新于 ');
    await expect(rows.first().locator('time')).toHaveAttribute('datetime', UPDATED_AT[1]);
    await page.screenshot({ path: `${EVIDENCE}/674-library-${theme}.png`, fullPage: true });

    const row = rows.nth(1);
    await row.getByRole('button', { name: '重命名 读书笔记', exact: true }).click();
    const form = row.getByRole('form', { name: '重命名 读书笔记', exact: true });
    await expect(form.getByRole('textbox', { name: '标题', exact: true })).toBeFocused();
    await page.screenshot({ path: `${EVIDENCE}/674-library-rename-${theme}.png`, fullPage: true });
    await page.keyboard.press('Escape');
    await expect(form).toHaveCount(0);

    await row.getByRole('button', { name: '删除 读书笔记', exact: true }).click();
    const dialog = row.getByRole('dialog', { name: '删除 读书笔记', exact: true });
    await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused();
    await page.screenshot({ path: `${EVIDENCE}/674-library-delete-${theme}.png`, fullPage: true });
    expect(await expected.noise()).toEqual([]);
  });
}
