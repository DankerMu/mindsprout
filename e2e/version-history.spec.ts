import { expect, type Locator, type Request } from '@playwright/test';
import postgres from 'postgres';
import { assertDevelopmentDatabaseSetup } from '../scripts/db-setup.mjs';
import { deriveTestDatabaseTarget } from '../scripts/test-database.mjs';
import { nodeAt, redo, undo } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { holdAi } from './support/hold-ai';
import { chooseFromMore, more } from './support/overflow-menu';
import { renameRoot, waitForSaved } from './support/save-status';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { prepareDevIndicatorFont, seedTheme } from './support/theme';

test.use({ timezoneId: 'UTC' });
const map = {
  id: 'history',
  title: '项目规划',
  roots: [{ id: 'root', text: '规划', children: [{ id: 'a', text: '目标', children: [] }] }],
  createdAt: '2026-12-18T08:00:00.000Z',
  updatedAt: '2026-12-18T09:00:00.000Z',
};

async function seedVersion(username: string, age = false) {
  assertDevelopmentDatabaseSetup();
  const { databaseUrl } = deriveTestDatabaseTarget('app_e2e', process.env);
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('app.user_id', id::text, true) from users where username = ${username}`;
      await tx`insert into map_versions (owner_id, map_id, roots, node_count, created_at)
        select owner_id, id, map->'roots', 2,
          case when ${age} then now() - interval '10 minutes' else '2026-12-18T08:30:00Z' end
        from maps where id = ${map.id}`;
    });
  } finally {
    await sql.end();
  }
}

async function expectHistoryFocus(history: Locator, after: string) {
  const focus = await history.evaluate((dialog) =>
    dialog.contains(document.activeElement) ? 'inside' : document.activeElement?.tagName,
  );
  expect.soft(focus, 'focus after ' + after).toBe('inside');
}

async function checkPending(
  history: Locator,
  rows: number,
  behind: readonly (readonly [number, number])[],
) {
  const page = history.page();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expectHistoryFocus(history, 'confirmation');
  const buttons = history.getByRole('button');
  await expect(buttons).toHaveCount(rows + 1);
  for (const button of await buttons.all()) await expect(button).toBeDisabled();
  for (const key of ['Tab', 'Shift+Tab', 'Escape']) {
    await page.keyboard.press(key);
    await expectHistoryFocus(history, key);
  }
  for (const [x, y] of behind) {
    await page.mouse.click(x, y);
    await expectHistoryFocus(history, 'outside click');
  }
  for (const key of ['Control+Enter', 'Meta+Enter', 'Control+/', 'Meta+/', 'Enter']) {
    await page.keyboard.press(key);
    await expectHistoryFocus(history, key);
  }
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(history.getByRole('status')).toHaveText('正在恢复…');
  await expect(history.getByRole('status')).toBeVisible();
}

const restorePath = /^\/api\/maps\/history\/versions\/\d+\/restore$/;
const restoreRoute = '/api/maps/history/versions/*/restore';

for (const width of [390, 1440]) {
  test(`version history returns focus after expiry at ${String(width)}`, async ({
    page,
    session,
  }) => {
    const errors = collectExpectedResponses(page, [{ url: restorePath, status: 401 }]);
    await page.setViewportSize({ width, height: 844 });
    await seedRecords(page, [envelopeOf(map)]);
    await seedVersion(session.username);
    await page.goto('/maps/' + map.id);
    const trigger =
      width === 390 ? more(page) : page.getByRole('button', { name: '版本', exact: true });
    if (width === 390) await chooseFromMore(page, '版本');
    else await trigger.click();
    await page.route('**' + restoreRoute, (route) => route.fulfill({ status: 401 }));
    const history = page.getByRole('dialog', { name: '版本历史' });
    await history.getByRole('listitem').getByRole('button').click();
    await page.getByRole('alertdialog').getByRole('button', { name: '恢复' }).click();
    await expect(history).toHaveCount(0);
    await expect(trigger).toBeFocused();
    const login = page.getByRole('link', { name: '重新登录' });
    await expect(login).toBeVisible();
    for (let presses = 0; presses < 12; presses += 1) {
      if (await login.evaluate((link) => link === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(login).toBeFocused();
    expect(await errors.noise()).toEqual([]);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test('version history retries on mobile (' + theme + ')', async ({ page, session }) => {
    const errors = collectExpectedResponses(page, [{ url: restorePath, status: 500 }]);
    await seedTheme(page, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await seedRecords(page, [envelopeOf(map)]);
    await seedVersion(session.username);
    await page.goto('/maps/' + map.id);
    await chooseFromMore(page, '版本');
    const history = page.getByRole('dialog', { name: '版本历史' });
    const row = history.getByRole('listitem').getByRole('button');
    const ask = page.getByRole('alertdialog');
    const confirm = ask.getByRole('button', { name: '恢复' });
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST') requests.push(new URL(request.url()).pathname);
    });
    await row.click();
    await ask.getByRole('button', { name: '取消' }).click();
    await expect(row).toBeFocused();
    expect(requests).toEqual([]);
    await page.route('**' + restoreRoute, (route) => route.fulfill({ status: 500 }), { times: 1 });
    await page.keyboard.press('Enter');
    await confirm.click();
    await expect(history.getByRole('alert')).toHaveText('恢复失败，请重试');
    await expectHistoryFocus(history, 'failure');
    await page.keyboard.press('Tab');
    await expect(row).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(history.getByRole('button', { name: '关闭' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    const release = await holdAi(page, restoreRoute);
    try {
      await Promise.all([
        page.waitForRequest((request) => restorePath.test(new URL(request.url()).pathname)),
        confirm.click(),
      ]);
      await checkPending(history, 1, [[8, 8]]);
      await page.screenshot({ path: '.run/ui-evidence/1026-held-mobile-' + theme + '.png' });
    } finally {
      release();
    }
    await expect(history).toHaveCount(0);
    await expect(more(page)).toBeFocused();
    await expect(page.getByRole('alert').filter({ hasText: '已恢复到' })).toBeVisible();
    expect(requests).toEqual([
      expect.stringMatching(restorePath),
      expect.stringMatching(restorePath),
    ]);
    expect(await errors.noise()).toEqual([]);
  });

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
        await expect(dialog.getByRole('listitem')).toHaveText([
          '2026年12月18日 08:30 · 2 个节点恢复',
        ]);
        await expect(
          dialog.getByRole('button', { name: '恢复 2026年12月18日 08:30 的版本' }),
        ).toBeVisible();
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

  test('restore a version during editing (' + theme + ')', async ({ page, session }) => {
    const errors = collectExpectedResponses(page, []);
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedTheme(page, theme);
    await seedRecords(page, [envelopeOf(map)]);
    await page.goto('/maps/' + map.id);
    const url = page.url();
    const root = nodeAt(page, 'root');
    await expect(root).toHaveText('规划');
    for (const title of ['初稿', '改稿']) {
      await renameRoot(page, title);
      await expect(root).toHaveText(title);
      await waitForSaved(page);
      if (title === '初稿') await seedVersion(session.username, true);
    }
    await page.getByRole('button', { name: '对话', exact: true }).click();
    const input = page.getByRole('textbox', { name: '对话消息' });
    await input.fill('mock:text-only');
    await page.getByRole('button', { name: '发送', exact: true }).click();
    const turns = page.getByRole('list', { name: '对话记录' });
    await expect(turns).toContainText('这是一条只用文字的回答。');
    await expect(input).toBeEnabled();
    const savedTurns = await turns.innerText();
    await root.click();
    await expect(root).toHaveClass(/selected/);
    await expect(undo(page)).toBeEnabled();
    const behind = await page
      .getByRole('button', { name: /^(导出|版本|视图与操作|对话)$/ })
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const box = button.getBoundingClientRect();
          return [box.x + box.width / 2, box.y + box.height / 2] as const;
        }),
      );
    expect(behind).toHaveLength(4);
    await page.getByRole('button', { name: '版本', exact: true }).click();
    const history = page.getByRole('dialog', { name: '版本历史' });
    const rows = history.getByRole('listitem');
    await expect(rows).toHaveCount(3);
    const time = (await rows.first().innerText()).split(' · ')[0];
    if (!time) throw Error('missing version time');
    await rows.first().getByRole('button').click();
    const ask = page.getByRole('alertdialog', {
      name: '恢复到 ' + time + ' 的版本吗？当前内容会先存为一个版本。',
    });
    await expect(ask).toBeVisible();
    await page.screenshot({ path: '.run/ui-evidence/741-confirm-' + theme + '.png' });
    await prepareDevIndicatorFont(page);
    const release = await holdAi(page, restoreRoute);
    const restore = /^POST \/api\/maps\/history\/versions\/\d+\/restore$/;
    const describe = (request: Request) => request.method() + ' ' + new URL(request.url()).pathname;
    const requests: string[] = [];
    page.on('request', (request) => requests.push(describe(request)));
    try {
      await Promise.all([
        page.waitForRequest((request) => restore.test(describe(request))),
        ask.getByRole('button', { name: '恢复' }).click(),
      ]);
      await checkPending(history, 3, behind);
      await expect(root).toHaveClass(/selected/);
      await expect(root).toHaveText('改稿');
      await expect(page.locator('.react-flow__node')).toHaveCount(2);
      await page.screenshot({ path: '.run/ui-evidence/741-held-' + theme + '.png' });
    } finally {
      release();
    }
    await expect(history).toHaveCount(0);
    await expect(page.getByRole('button', { name: '版本', exact: true })).toBeFocused();
    await expect(root).toHaveText('初稿');
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(0);
    await waitForSaved(page);
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();
    const notice = page.getByRole('alert').filter({ hasText: '已恢复到' });
    await expect(notice).toContainText('已恢复到 ' + time + ' 的版本');
    await expect(notice).toHaveAttribute('data-level', 'info');
    await expect(page).toHaveURL(url);
    await expect(page.getByTestId('editor-title')).toHaveText(map.title);
    await expect(turns).toHaveText(savedTurns, { useInnerText: true });
    expect(requests).toEqual([expect.stringMatching(restore)]);
    await page.reload();
    await expect(root).toHaveText('初稿');
    expect(await errors.noise()).toEqual([]);
  });
}
