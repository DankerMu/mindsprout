import { expect, type Locator, type Page } from '@playwright/test';
import postgres from 'postgres';
import { assertDevelopmentDatabaseSetup } from '../scripts/db-setup.mjs';
import { deriveTestDatabaseTarget } from '../scripts/test-database.mjs';
import { collectExpectedResponses } from './support/expected-responses';
import { region } from './support/drawer';
import { chooseFromMore } from './support/overflow-menu';
import { holdAi } from './support/hold-ai';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { seedTheme } from './support/theme';

async function openHistory(page: Page, username: string, total: number) {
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
      await tx`select set_config('app.user_id', id::text, true) from users where username = ${username}`;
      await tx`insert into chat_turns (owner_id, map_id, kind, user_text, assistant_text, changes, status)
        select owner_id, id, 'turn', '第' || n || '轮', '好的',
          '{"added":0,"updated":0,"deleted":0,"moved":0}', 'completed'
        from maps cross join generate_series(1, ${total}::int) n where id = ${id} order by n`;
    });
  } finally {
    await sql.end();
  }

  await page.goto('/maps/' + id);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  return '/api/maps/' + id + '/chat';
}

const offset = (anchor: Locator) =>
  anchor.evaluate(
    (el) => el.getBoundingClientRect().top - (el.closest('ol')?.getBoundingClientRect().top ?? 0),
  );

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
    const path = await openHistory(page, session.username, total);
    await expect(page.locator('html')).toHaveClass(theme);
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
        before = await offset(anchor);
      } finally {
        release();
      }
      response = await next;
      await expect(list.getByRole('listitem')).toHaveCount(Math.min(total, total - first + 50));
      await expect(anchor).toBeInViewport();
      expect(await offset(anchor)).toBe(before);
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

async function escapeFromHistory(page: Page, drawer: Locator) {
  const active = await drawer.evaluate((element) => ({
    inside: element.contains(document.activeElement),
    tag: document.activeElement?.tagName,
  }));
  expect.soft(active.inside, 'focus before Escape: ' + String(active.tag)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.soft(drawer).toHaveCount(0);
  await expect.soft(region(page)).toBeFocused();
}

for (const phase of ['pending', 'settled', 'moved'] as const) {
  test(`chat-history keyboard pagination in the drawer (${phase})`, async ({ page, session }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = collectExpectedResponses(page, []);
    const path = await openHistory(page, session.username, 60);
    const newest = page.waitForResponse('**' + path);
    await chooseFromMore(page, '对话');
    const drawer = page.getByRole('dialog', { name: '对话', exact: true });
    const composer = drawer.getByRole('textbox', { name: '对话消息' });
    const list = drawer.getByRole('list', { name: '对话记录' });
    const rows = list.getByRole('listitem');
    const older = list.getByRole('button', { name: '加载更早' });
    const anchor = list.getByText('第11轮', { exact: true });
    const body = (await (await newest).json()) as { entries: { id: string }[] };
    await expect(rows).toHaveCount(50);
    await expect(composer).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(older).toBeFocused();
    await expect(anchor).toBeInViewport();
    const before = await offset(anchor);
    const url = path + '?before=' + String(body.entries[0]?.id);
    const release = await holdAi(page, url);
    const requested = page.waitForRequest('**' + url);
    const response = page.waitForResponse('**' + url);
    try {
      await page.keyboard.press('Enter');
      await requested;
      await expect(list.getByRole('button', { name: '正在加载…' })).toBeDisabled();
      expect(await offset(anchor)).toBe(before);
      if (phase === 'pending') {
        await page.screenshot({ path: '.run/ui-evidence/974-pending.png' });
        await escapeFromHistory(page, drawer);
      }
      if (phase === 'moved') {
        await composer.click();
        await expect(composer).toBeFocused();
      }
    } finally {
      release();
    }
    expect((await response).status()).toBe(200);
    if (phase !== 'pending') {
      await expect(rows).toHaveCount(60);
      await expect(list.getByRole('button')).toHaveCount(0);
      await expect(anchor).toBeInViewport();
      expect(await offset(anchor)).toBe(before);
      await page.screenshot({ path: `.run/ui-evidence/974-${phase}.png` });
      if (phase === 'settled') await escapeFromHistory(page, drawer);
      else {
        await expect(composer).toBeFocused();
        const back = page.getByRole('link', { name: '返回导图列表' });
        await back.focus();
        await expect(back).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(drawer).toBeVisible();
      }
    }
    expect(await errors.noise()).toEqual([]);
  });
}
