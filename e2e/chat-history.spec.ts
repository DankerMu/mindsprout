import { expect } from '@playwright/test';
import postgres from 'postgres';
import { assertDevelopmentDatabaseSetup } from '../scripts/db-setup.mjs';
import { deriveTestDatabaseTarget } from '../scripts/test-database.mjs';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';

test('chat-history lists all 60 turns across two pages', async ({ page, session }) => {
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
        from maps cross join generate_series(1, 60) n where id = ${id} order by n`;
    });
  } finally {
    await sql.end();
  }

  await page.goto('/maps/' + id);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  const path = '/api/maps/' + id + '/chat';
  const newest = page.waitForResponse('**' + path);
  await page.getByRole('button', { name: '对话', exact: true }).click();
  const body = (await (await newest).json()) as { entries: { id: string }[]; hasMore: boolean };
  expect(body.entries).toHaveLength(50);
  expect(body.hasMore).toBe(true);
  const list = page.getByRole('list', { name: '对话记录' });
  await expect(list.getByRole('listitem')).toHaveCount(60);
  await expect(list.getByText(/^第\d+轮$/)).toHaveText(
    Array.from({ length: 60 }, (_, i) => '第' + String(i + 1) + '轮'),
  );
  await page.screenshot({ path: '.run/ui-evidence/743-chat-history.png' });
  expect(await errors.noise()).toEqual([]);
});
