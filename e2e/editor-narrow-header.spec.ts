import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { MindMap, MindNode } from '../src/contexts/map/domain/types';
import { readRelay, relayChat } from './support/chat-relay';
import { collectExpectedResponses, type ExpectedResponse } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';

// Task 10.2 (design D13, spec responsive-viewing "The narrow editor header collapses into an
// overflow menu", fixture #700 Revision 1). Below 640 px the header is one row: the back link, the
// title, the save status, 停止生成 while a session runs, and 更多. The editor is fixed at inset 0,
// so a clipped header would not scroll the document: every row control's right edge is read
// against the 390 px viewport, in one animation frame, as editor-header.spec.ts samples. The mock
// streams at 150 ms per op (scripts/e2e-server.mjs), so every session is held until Stop: Generate,
// Grow and Import at the network, as context-menu.spec.ts holds Grow, and Chat after its first op
// by the relay chat-panel.spec.ts uses. Stop is then the only way the session can end.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const PHONE = { width: 390, height: 844 };
const ROOT: MindNode = {
  id: 'r',
  text: '中心主题',
  children: [
    { id: 'a', text: '分支一', children: [] },
    { id: 'b', text: '分支二', children: [] },
    { id: 'c', text: '分支三', children: [] },
  ],
};
const PASTED = '读书笔记 narrow-700\n每专注二十五分钟，休息五分钟。\n四轮之后长休息一次。';

function mapOf(id: string, title = '窄屏页头'): MindMap {
  return {
    id,
    title,
    createdAt: '2026-12-17T09:00:00.000Z',
    updatedAt: '2026-12-17T10:00:00.000Z',
    roots: [ROOT],
  };
}

interface Box {
  left: number;
  right: number;
  centre: number;
}
interface RowSample {
  controls: Record<string, Box>;
  chatShown: boolean;
  sessionMenuShown: boolean;
  pageFits: boolean;
}

const more = (page: Page) => page.getByRole('button', { name: '更多', exact: true });
const overflow = (page: Page) => page.getByRole('menu', { name: '更多', exact: true });
const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
const entry = (page: Page, name: string) =>
  overflow(page).getByRole('menuitem', { name, exact: true });
const themeChoice = (page: Page, name: string) =>
  overflow(page).getByRole('menuitemradio', { name, exact: true });
const chatPanel = (page: Page) => page.getByRole('complementary', { name: '对话', exact: true });
const back = (page: Page) => page.getByRole('link', { name: '返回导图列表', exact: true });
const LONG_TITLE = '一二三四五六七八九十'.repeat(5);

// The header row in one animation frame where 停止生成 is shown or not (`stop`) and, when given,
// the node named `marker` is rendered: every shown row control's box, and whether 对话, the inline
// session menu and any horizontal page overflow show.
async function rowSample(page: Page, stopShown: boolean, marker = ''): Promise<RowSample> {
  const handle = await page.waitForFunction(
    ({ running, node }): RowSample | false => {
      const header = document.querySelector('[data-testid="map-editor-ready"] header');
      if (header === null) return false;
      const shown = (element: Element | null | undefined): element is Element =>
        element !== null && element !== undefined && element.getBoundingClientRect().width > 0;
      const button = (text: string) =>
        [...header.querySelectorAll('button')].find((element) => element.textContent === text);
      if (shown(button('停止生成')) !== running) return false;
      if (
        node !== '' &&
        document.querySelector(`.react-flow__node [aria-label="${node}"]`) === null
      )
        return false;
      const row = {
        back: header.querySelector('a[href="/"]'),
        title: header.querySelector('[data-testid="editor-title"]'),
        saveStatus: header.querySelector('[data-testid="save-status"]'),
        retry: button('重试'),
        stop: button('停止生成'),
        more: button('更多'),
      };
      const controls: Record<string, Box> = {};
      for (const [name, element] of Object.entries(row)) {
        if (!shown(element)) continue;
        const { left, right, top, height } = element.getBoundingClientRect();
        controls[name] = { left, right, centre: top + height / 2 };
      }
      const root = document.documentElement;
      return {
        controls,
        chatShown: shown(button('对话')),
        sessionMenuShown: shown(header.querySelector('[data-testid="session-username"]')),
        pageFits: root.scrollWidth <= root.clientWidth,
      };
    },
    { running: stopShown, node: marker },
    { polling: 'raf' },
  );
  const value = await handle.jsonValue();
  if (value === false) throw new Error('waitForFunction resolved without a sample');
  return value;
}

// One row inside the viewport: the listed controls only, centres within 2 px of the back link's,
// every edge within 0..390, and neither 对话 nor the session menu in the row.
function expectOneRow(sample: RowSample, names: string[]): Record<string, Box> {
  expect(Object.keys(sample.controls)).toStrictEqual(names);
  const boxes = Object.values(sample.controls);
  const centre = sample.controls.back?.centre ?? Number.NaN;
  for (const box of boxes) {
    expect(Math.abs(box.centre - centre)).toBeLessThanOrEqual(2);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(PHONE.width);
  }
  expect(sample.chatShown).toBe(false);
  expect(sample.sessionMenuShown).toBe(false);
  expect(sample.pageFits).toBe(true);
  return sample.controls;
}

const REST = ['back', 'title', 'saveStatus', 'more'];
const RUNNING = ['back', 'title', 'saveStatus', 'stop', 'more'];
const WORST = ['back', 'title', 'saveStatus', 'retry', 'stop', 'more'];

async function openSeeded(page: Page, map: MindMap): Promise<void> {
  await seedRecords(page, [envelopeOf(map)]);
  await page.goto(`/maps/${map.id}`);
  await expect(page.getByTestId('editor-title')).toHaveText(map.title);
  await expect(page.getByTestId('session-username')).toBeAttached();
}

async function openNewMap(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByText('还没有导图')).toBeVisible();
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveText(['新导图']);
  await expect(page.getByTestId('session-username')).toBeAttached();
}

async function openOverflow(page: Page): Promise<void> {
  await more(page).click();
  await expect(overflow(page)).toBeVisible();
}

// Holds the AI request at `path` until the returned release runs.
async function holdAi(page: Page, path: string): Promise<() => void> {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${path}`, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

async function startGrow(page: Page): Promise<void> {
  await page.getByRole('button', { name: '适应画布', exact: true }).click();
  await page.locator('.react-flow__node[data-id="r"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'AI 生长', exact: true }).click();
  await page.getByRole('menuitem', { name: '展开', exact: true }).click();
}

// Stop is pressed from the row with the overflow menu closed, and leaves with the session.
async function stopFromRow(page: Page): Promise<void> {
  await expect(overflow(page)).toHaveCount(0);
  await stop(page).click();
  await expect(stop(page)).toHaveCount(0);
}

// The stopped session adds nothing once its held request is let through: the map keeps `count`
// nodes past the rest of a stream (5 ops at 150 ms).
async function expectStopped(page: Page, release: () => void, count: number): Promise<void> {
  release();
  await page.waitForTimeout(1000);
  await expect(page.locator('.react-flow__node')).toHaveCount(count);
}

// Each row control's left and right edge at 390 px, kept as evidence beside the screenshots.
function recordRow(name: string, controls: Record<string, Box>): void {
  const edges = Object.fromEntries(
    Object.entries(controls).map(([control, { left, right }]) => [control, { left, right }]),
  );
  fs.writeFileSync(`${EVIDENCE}/700-narrow-header-row-${name}.json`, JSON.stringify(edges));
}

test.describe('editor-narrow-header', () => {
  // Every test reads zero console errors, warnings and page errors; a declared response is the
  // only exception.
  let quiet: (declarations?: ExpectedResponse[]) => () => Promise<void>;
  test.beforeEach(({ page }) => {
    quiet = (declarations = []) => {
      const collector = collectExpectedResponses(page, declarations);
      return async () => {
        expect(await collector.noise()).toEqual([]);
      };
    };
  });

  test('at 390 px the header is one row without 对话 or the session menu', async ({ page }) => {
    const quietEnd = quiet();
    await page.setViewportSize(PHONE);
    await openSeeded(page, mapOf('narrow-idle', LONG_TITLE));
    await expect(more(page)).toBeVisible();
    await expect(page.getByRole('button', { name: '对话', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('session-username')).toBeHidden();
    await expect(back(page)).toHaveText('返回', { useInnerText: true });
    recordRow('rest', expectOneRow(await rowSample(page, false), REST));
    await page.screenshot({ path: `${EVIDENCE}/700-narrow-header-idle.png` });
    await quietEnd();
  });

  test('the overflow menu offers 对话, 模型设置, the three themes and 退出登录', async ({
    page,
  }) => {
    const quietEnd = quiet();
    await page.setViewportSize(PHONE);
    await openSeeded(page, mapOf('narrow-menu'));
    await openOverflow(page);
    await expect(overflow(page).getByRole('menuitem')).toHaveText(['对话', '模型设置', '退出登录']);
    await expect(entry(page, '模型设置')).toHaveAttribute('href', '/settings');
    await expect(
      overflow(page).getByRole('group', { name: '主题', exact: true }).getByRole('menuitemradio'),
    ).toHaveText(['浅色', '深色', '跟随系统']);
    await expect(entry(page, '管理后台')).toHaveCount(0);
    await expect(overflow(page)).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `${EVIDENCE}/700-narrow-header-menu.png` });
    await entry(page, '模型设置').click();
    await expect(page).toHaveURL('/settings');
    await quietEnd();
  });

  test('the overflow menu offers 管理后台 to the administrator', async ({ adminPage }) => {
    const collector = collectExpectedResponses(adminPage, []);
    await adminPage.setViewportSize(PHONE);
    await openSeeded(adminPage, mapOf('narrow-admin'));
    await openOverflow(adminPage);
    await expect(overflow(adminPage).getByRole('menuitem')).toHaveText([
      '对话',
      '管理后台',
      '模型设置',
      '退出登录',
    ]);
    await expect(entry(adminPage, '管理后台')).toHaveAttribute('href', '/admin');
    expect(await collector.noise()).toEqual([]);
  });

  test('choosing 深色 in the overflow menu turns the editor dark and marks 深色', async ({
    page,
  }) => {
    const quietEnd = quiet();
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize(PHONE);
    await openSeeded(page, mapOf('narrow-theme'));
    await expect(page.locator('html')).toHaveClass('light');
    await openOverflow(page);
    await expect(themeChoice(page, '跟随系统')).toHaveAttribute('aria-checked', 'true');
    await themeChoice(page, '深色').click();
    await expect(page.locator('html')).toHaveClass('dark');
    await expect(themeChoice(page, '深色')).toHaveAttribute('aria-checked', 'true');
    await expect(themeChoice(page, '跟随系统')).toHaveAttribute('aria-checked', 'false');
    await page.screenshot({ path: `${EVIDENCE}/700-narrow-header-menu-dark.png` });
    await page.keyboard.press('Escape');
    await expect(overflow(page)).toHaveCount(0);
    await openOverflow(page);
    await expect(themeChoice(page, '深色')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveClass('dark');
    await quietEnd();
  });

  test('对话 in the overflow menu opens the chat panel', async ({ page }) => {
    const quietEnd = quiet();
    await page.setViewportSize(PHONE);
    await openSeeded(page, mapOf('narrow-chat'));
    await openOverflow(page);
    await entry(page, '对话').click();
    await expect(chatPanel(page)).toBeVisible();
    await expect(overflow(page)).toHaveCount(0);
    await quietEnd();
  });

  test('a running generation is stopped from the header row', async ({ page }) => {
    const quietEnd = quiet();
    await page.setViewportSize(PHONE);
    const release = await holdAi(page, '/api/ai/generate');
    await openNewMap(page);
    await page.getByRole('textbox', { name: '主题' }).fill('学习 TypeScript');
    await page.getByRole('button', { name: '生成', exact: true }).click();
    expectOneRow(await rowSample(page, true), RUNNING);
    await stopFromRow(page);
    await expectStopped(page, release, 1);
    await expect(page.locator('.react-flow__node')).toHaveText(['新导图']);
    await quietEnd();
  });

  test('a running Grow is stopped from the header row', async ({ page }) => {
    const quietEnd = quiet();
    await page.setViewportSize(PHONE);
    const release = await holdAi(page, '/api/ai/grow');
    await openSeeded(page, mapOf('narrow-grow'));
    await startGrow(page);
    recordRow('running', expectOneRow(await rowSample(page, true), RUNNING));
    await page.screenshot({ path: `${EVIDENCE}/700-narrow-header-generating.png` });
    await stopFromRow(page);
    await expectStopped(page, release, 4);
    await quietEnd();
  });

  test('a running import is stopped from the header row', async ({ page }) => {
    const quietEnd = quiet();
    await page.setViewportSize(PHONE);
    const release = await holdAi(page, '/api/ai/import');
    await openNewMap(page);
    await page
      .getByRole('radiogroup', { name: '输入方式' })
      .getByRole('radio', { name: '粘贴文本' })
      .check();
    await page.getByRole('textbox', { name: '粘贴文本' }).fill(PASTED);
    await page.getByRole('button', { name: '导入', exact: true }).click();
    expectOneRow(await rowSample(page, true), RUNNING);
    await stopFromRow(page);
    await expectStopped(page, release, 1);
    await expect(page.locator('.react-flow__node')).toHaveText(['新导图']);
    await quietEnd();
  });

  test('a running chat turn is stopped from the header row', async ({ page }) => {
    const quietEnd = quiet();
    await page.setViewportSize(PHONE);
    await page.addInitScript(relayChat);
    await openSeeded(page, mapOf('narrow-chat-stop'));
    await openOverflow(page);
    await entry(page, '对话').click();
    await expect(chatPanel(page)).toBeVisible();
    await chatPanel(page)
      .getByRole('textbox', { name: '对话消息', exact: true })
      .fill('mock:edit-all');
    await chatPanel(page).getByRole('button', { name: '发送', exact: true }).click();
    expectOneRow(await rowSample(page, true, '新想法'), RUNNING);
    // The server has sent the whole turn; the relay holds everything after the first op.
    await expect.poll(() => readRelay(page)).toEqual(['done']);
    await stopFromRow(page);
    const turn = chatPanel(page)
      .getByRole('list', { name: '对话记录', exact: true })
      .getByRole('listitem')
      .first();
    await expect(turn.getByText('已停止', { exact: true })).toBeVisible();
    await expect.poll(() => readRelay(page)).toContain('abort');
    await quietEnd();
  });

  test('保存失败 with 重试 and 停止生成 still fit the row', async ({ page }) => {
    const map = mapOf('narrow-worst', LONG_TITLE);
    const quietEnd = quiet([{ url: `/api/maps/${map.id}`, status: 500 }]);
    await page.setViewportSize(PHONE);
    await page.route(`**/api/maps/${map.id}`, (route) =>
      route.request().method() === 'PUT'
        ? route.fulfill({ status: 500, body: '' })
        : route.continue(),
    );
    const release = await holdAi(page, '/api/ai/grow');
    await openSeeded(page, map);
    await page.locator('.react-flow__node[data-id="a"]').dblclick();
    const input = page.getByRole('textbox', { name: '节点标题' });
    await input.fill('未保存的改名');
    await input.press('Enter');
    const retry = page.getByTestId('save-status').getByRole('button', { name: '重试' });
    await expect(retry).toBeVisible();
    await startGrow(page);
    await expect(retry).toBeVisible();
    recordRow('worst', expectOneRow(await rowSample(page, true), WORST));
    await page.screenshot({ path: `${EVIDENCE}/700-narrow-header-worst.png` });
    await stopFromRow(page);
    release();
    await quietEnd();
  });

  test('a refused 退出登录 from the overflow menu shows its alert at 390 px', async ({ page }) => {
    const quietEnd = quiet([{ url: '/api/auth/logout', status: 500 }]);
    await page.setViewportSize(PHONE);
    await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 500, body: '' }));
    await openSeeded(page, mapOf('narrow-sign-out'));
    await openOverflow(page);
    const refused = page.waitForResponse((response) => response.url().endsWith('/api/auth/logout'));
    await entry(page, '退出登录').click();
    expect((await refused).status()).toBe(500);
    const alert = page.getByRole('banner').getByRole('alert');
    await expect(alert).toHaveText('请求失败，请重试');
    await expect(alert).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('map-editor-ready').getByRole('alert')).toHaveCount(1);
    expectOneRow(await rowSample(page, false), REST);
    expect(new URL(page.url()).pathname).toBe('/maps/narrow-sign-out');
    await quietEnd();
  });

  test('639 px is narrow; 640 px and 768 px are the desktop header', async ({ page }) => {
    const quietEnd = quiet();
    await openSeeded(page, mapOf('narrow-breakpoint'));
    for (const [width, narrow] of [
      [639, true],
      [640, false],
      [768, false],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await expect(more(page)).toBeVisible({ visible: narrow });
      await expect(page.getByRole('button', { name: '对话', exact: true })).toBeVisible({
        visible: !narrow,
      });
      await expect(page.getByTestId('session-username')).toBeVisible({ visible: !narrow });
      await expect(back(page)).toHaveText(narrow ? '返回' : '返回导图列表', { useInnerText: true });
    }
    await quietEnd();
  });
});
