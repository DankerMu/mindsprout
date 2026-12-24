import { expect } from '@playwright/test';
import postgres from 'postgres';
import { assertDevelopmentDatabaseSetup } from '../scripts/db-setup.mjs';
import { deriveTestDatabaseTarget } from '../scripts/test-database.mjs';
import { collectExpectedResponses } from './support/expected-responses';
import { chooseFromMore, more } from './support/overflow-menu';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { seedTheme } from './support/theme';

test.use({ timezoneId: 'UTC' });
const map = {
  id: 'history',
  title: '项目规划',
  roots: [{ id: 'r', text: '规划', children: [{ id: 'a', text: '目标', children: [] }] }],
  createdAt: '2026-12-18T08:00:00.000Z',
  updatedAt: '2026-12-18T09:00:00.000Z',
};

async function seedVersion(username: string) {
  assertDevelopmentDatabaseSetup();
  const { databaseUrl } = deriveTestDatabaseTarget('app_e2e', process.env);
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('app.user_id', id::text, true) from users where username = ${username}`;
      await tx`insert into map_versions (owner_id, map_id, roots, node_count, created_at)
        select owner_id, id, map->'roots', 2, '2026-12-18T08:30:00Z' from maps where id = ${map.id}`;
    });
  } finally {
    await sql.end();
  }
}

for (const theme of ['light', 'dark'] as const) {
  test(
    'version history lists a seeded version and reopens on mobile (' + theme + ')',
    async ({ page, session }) => {
      const errors = collectExpectedResponses(page, []);
      await seedTheme(page, theme);
      await page.setViewportSize({ width: 1280, height: 800 });
      await seedRecords(page, [envelopeOf(map)]);
      await page.goto('/maps/' + map.id);
      const button = page.getByRole('button', { name: '版本', exact: true });
      const dialog = page.getByRole('dialog', { name: '版本历史' });
      const close = dialog.getByRole('button', { name: '关闭' });
      await expect(page.getByTestId('session-username')).toBeVisible();
      await expect(button).toBeVisible();
      await button.click();
      await expect(dialog).toContainText(
        '还没有历史版本。保存修改后，系统大约每 10 分钟留一个版本，最多保留 20 个。',
      );
      await close.click();
      await expect(button).toBeFocused();
      await seedVersion(session.username);
      for (const width of [1280, 390]) {
        if (width === 390) {
          await page.setViewportSize({ width, height: 844 });
          await expect(button).toHaveCount(0);
          const title = await page.getByTestId('editor-title').boundingBox();
          const trigger = await more(page).boundingBox();
          if (!title || !trigger) throw Error('missing header controls');
          expect(
            Math.abs(title.y + title.height / 2 - trigger.y - trigger.height / 2),
          ).toBeLessThan(2);
          await chooseFromMore(page, '版本');
        } else await button.click();
        await expect(dialog.getByRole('listitem')).toHaveText(['2026年12月18日 08:30 · 2 个节点']);
        await expect(close).toBeFocused();
        await page.screenshot({
          path: '.run/ui-evidence/740-versions-' + String(width) + '-' + theme + '.png',
        });
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(width === 390 ? more(page) : button).toBeFocused();
      }
      expect(await errors.noise()).toEqual([]);
    },
  );
}
