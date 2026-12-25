import { expect } from '@playwright/test';
import postgres from 'postgres';
import { assertDevelopmentDatabaseSetup } from '../scripts/db-setup.mjs';
import { deriveTestDatabaseTarget } from '../scripts/test-database.mjs';
import { collectExpectedResponses } from './support/expected-responses';
import { holdAi } from './support/hold-ai';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { seedTheme } from './support/theme';

for (const [total, theme] of [
  [60, 'light'],
  [120, 'dark'],
] as const) {
  test(`chat-history loads ${String(total)} turns on request (${theme})`, async ({
    page,
    session,
  }) => {
    await seedTheme(page, theme);
    const errors = collectExpectedResponses(page, []);
    const id = 'chat-pages';
    const time = '2026-12-01T09:00:00.000Z';
    const roots = [{ id: 'root', text: '中心主题', children: [] }];
    const map = { id, title: '分页历史', roots, createdAt: time, updatedAt: time };
    await seedRecords(page, [envelopeOf(map)]);
    assertDevelopmentDatabaseSetup();
    const { databaseUrl } = deriveTestDatabaseTarget('app_e2e', process.env);
    const sql = postgres(databaseUrl, { max: 1 });
    try {
      await sql.begin(async (tx) => {
        await tx`select set_config('app.user_id', id::text, true) from users where username = ${session.username}`;
        await tx`insert into chat_turns (owner_id, map_id, kind, user_text, assistant_text, changes, status)
        select owner_id, id, 'turn', '第' || n || '轮', '好的',
          '{"added":0,"updated":0,"deleted":0,"moved":0}', 'completed'
        from maps cross join generate_series(1, ${total}::int) n where id = ${id} order by n`;
      });
    } finally {
      await sql.end();
    }

    await page.goto('/maps/' + id);
    await expect(page.locator('html')).toHaveClass(theme);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    const path = '/api/maps/' + id + '/chat';
    const newest = page.waitForResponse('**' + path);
    await page.getByRole('button', { name: '对话', exact: true }).click();
    const list = page.getByRole('list', { name: '对话记录' });
    const button = list.getByRole('button', { name: '加载更早' });
    const labels = Array.from({ length: total }, (_, i) => '第' + String(i + 1) + '轮');
    let response = await newest;
    for (let first = total - 50; first > 0; first -= 50) {
      const body = (await response.json()) as { entries: { id: string }[]; hasMore: boolean };
      expect(body.entries).toHaveLength(50);
      expect(body.hasMore).toBe(true);
      await expect(list.getByRole('listitem')).toHaveCount(total - first);
      await expect(list.getByText(/^第\d+轮$/)).toHaveText(labels.slice(first));
      await list.evaluate((element) => {
        element.scrollTop = 0;
      });
      await expect(button).toBeInViewport();
      const anchor = list.getByText('第' + String(first + 1) + '轮', { exact: true });
      const offset = () =>
        anchor.evaluate(
          (el) =>
            el.getBoundingClientRect().top - (el.closest('ol')?.getBoundingClientRect().top ?? 0),
        );
      await expect(anchor).toBeInViewport();
      if (first === total - 50)
        await page.screenshot({ path: `.run/ui-evidence/745-before-${theme}.png` });
      const url = path + '?before=' + String(body.entries[0]?.id);
      const release = await holdAi(page, url);
      const next = page.waitForResponse('**' + url);
      let before: number;
      try {
        await button.click();
        await expect(list.getByRole('button', { name: '正在加载…' })).toBeDisabled();
        if (total === 120)
          await list.evaluate((element) => {
            element.scrollTop = 25;
          });
        before = await offset();
      } finally {
        release();
      }
      response = await next;
      await expect(list.getByRole('listitem')).toHaveCount(Math.min(total, total - first + 50));
      await expect(anchor).toBeInViewport();
      expect(await offset()).toBe(before);
      expect(
        await list.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop),
      ).toBeGreaterThan(4);
    }
    await expect(button).toHaveCount(0);
    await expect(list.getByText(/^第\d+轮$/)).toHaveText(labels);
    await page.screenshot({ path: `.run/ui-evidence/745-after-${theme}.png` });
    await list.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect(list.getByText('第1轮', { exact: true })).toBeInViewport();
    expect(await errors.noise()).toEqual([]);
  });
}
