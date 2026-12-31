import { expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { editorNotice } from './fixtures/notice-levels';
import { readRelay, relayChat } from './support/chat-relay';
import { collectExpectedResponses } from './support/expected-responses';
import { waitForSaved } from './support/save-status';
import { readRoots } from './support/seed';
import { storageNames, test } from './support/session';
import { seedTheme } from './support/theme';

// The mock generation walk ("Issue #311 Fixture Triage"). scripts/e2e-server.mjs forces the mock.
// The default script sends 5 ops at 150 ms, for counts of 5, 8, 11, 14, 17. Every
// timing assertion is a range all pacing outcomes satisfy. Every test rejects any console error,
// warning or uncaught page error; an aborted fetch logs nothing in Chromium, so none is declared.

const EVIDENCE = '.run/ui-evidence';
mkdirSync(EVIDENCE, { recursive: true });
const TOPIC = '学习 TypeScript';
const COMPLETE = 17;
const FIRST_LEVEL = ['要点 1', '要点 2', '要点 3', '要点 4'];
const STREAM_ERROR = '生成中断：AI 服务出错，请稍后重试';

const nodes = (page: Page) => page.locator('.react-flow__node');
const node = (page: Page, text: string) =>
  nodes(page).getByRole('button', { name: text, exact: true });
const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
const title = (page: Page) => page.getByTestId('editor-title');
const canvas = (page: Page) => page.getByRole('region', { name: '思维导图画布' });

async function capture(page: Page, name: string) {
  await page.screenshot({ path: `${EVIDENCE}/topic-generation-${name}.png`, fullPage: true });
}

// Opens a new map from the hydrated library by client navigation, as a user does.
async function openNewMap(page: Page): Promise<string> {
  await page.goto('/');
  await expect(page.getByText('还没有导图')).toBeVisible();
  return createMap(page);
}

async function createMap(page: Page): Promise<string> {
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(nodes(page)).toHaveText(['新导图']);
  return new URL(page.url()).pathname.slice('/maps/'.length);
}

async function addManualChild(page: Page) {
  await node(page, '新导图').click();
  await page.keyboard.press('Tab');
  const field = page.getByRole('textbox', { name: '节点标题' });
  await field.fill('手动添加');
  await field.press('Enter');
  await expect(node(page, '手动添加')).toBeVisible();
  await waitForSaved(page);
}

// A one-pixel change around 1024 must not flip a guide that already has room.
async function checkGuideLayout(page: Page, available: boolean, theme: string) {
  const heading = page.getByRole('heading', { name: '开始方式' });
  async function measure(width: number) {
    await page.setViewportSize({ width, height: 800 });
    const result = await heading.evaluate((title) => {
      const guide = title.closest('section');
      const list = guide?.querySelector('ul');
      if (!guide || !list) throw Error('missing guide');
      return {
        width: window.innerWidth,
        fits: [document.documentElement, document.body, guide, list].every(
          (el) => el.scrollWidth <= el.clientWidth,
        ),
        direction: getComputedStyle(list).flexDirection,
        height: guide.clientHeight,
      };
    });
    expect(result.width).toBe(width);
    expect(result.fits).toBe(true);
    return { direction: result.direction, height: result.height };
  }
  for (const mode of available ? ['主题', '粘贴文本'] : [null]) {
    if (mode) await page.getByRole('radio', { name: mode }).check();
    const tablet = await measure(1023);
    expect(await measure(1024)).toEqual(tablet);
    await measure(390);
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('按 Tab 给根节点添加子节点，手动搭建')).toBeInViewport({
      ratio: 1,
    });
    if (!available)
      await expect(page.getByRole('link', { name: '去模型设置' })).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: '适应画布' }).click();
    await expect(node(page, '新导图')).toBeInViewport({ ratio: 1 });
    const variant = mode === '主题' ? 'topic' : mode === '粘贴文本' ? 'paste' : 'manual';
    await capture(page, '733-390-' + variant + '-' + theme);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: '适应画布' }).click();
}

async function submit(page: Page, topic: string) {
  await page.getByRole('textbox', { name: '主题' }).fill(topic);
  await page.getByRole('button', { name: '生成', exact: true }).click();
}

// Resolves in the first animation frame where op 1 (`要点 1`–`要点 4`) is rendered, sampling
// that same frame: a buffered response would already show all 17 nodes and no Stop.
async function firstOp(page: Page): Promise<{ count: number; stopping: boolean }> {
  const sample = await page.waitForFunction(
    () => {
      if (document.querySelector('.react-flow__node [aria-label="要点 4"]') === null) return false;
      return {
        count: document.querySelectorAll('.react-flow__node').length,
        stopping: [...document.querySelectorAll('button')].some(
          (button) => button.textContent === '停止生成',
        ),
      };
    },
    undefined,
    { polling: 'raf' },
  );
  const value = await sample.jsonValue();
  if (value === false) throw new Error('waitForFunction resolved without a sample');
  return value;
}

async function expectComplete(page: Page) {
  await expect(nodes(page)).toHaveCount(COMPLETE);
  await expect(stop(page)).toHaveCount(0);
  await expect(node(page, '要点 4.3')).toBeVisible();
}

async function expectFirstLevel(page: Page) {
  for (const text of FIRST_LEVEL) await expect(node(page, text)).toBeVisible();
}

async function partialCount(page: Page): Promise<number> {
  const count = await nodes(page).count();
  expect(count).toBeGreaterThanOrEqual(5);
  expect(count).toBeLessThanOrEqual(14);
  return count;
}

async function stopAfterFirstOp(page: Page) {
  // Keep later frames at the relay so a slow click cannot race the final op.
  await page.addInitScript(relayChat, '/api/ai/generate');
  await openNewMap(page);
  await submit(page, TOPIC);
  expect(await firstOp(page)).toEqual({ count: 5, stopping: true });
  await expect.poll(() => readRelay(page)).toContain('done');
  await expect(nodes(page)).toHaveCount(5);
  await stop(page).click();
  await expect(stop(page)).toHaveCount(0);
  await expect.poll(() => readRelay(page)).toContain('abort');
}

test.describe('topic-generation', () => {
  let noise: () => Promise<string[]>;
  test.beforeEach(({ page }) => {
    const collector = collectExpectedResponses(page, []);
    noise = () => collector.noise();
  });
  test.afterEach(async () => {
    expect(await noise()).toEqual([]);
  });

  for (const theme of ['light', 'dark'] as const) {
    for (const available of [true, false]) {
      const variant = available ? 'all' : 'manual';
      test(`Empty canvas guide: ${variant} (${theme})`, async ({ page }) => {
        await seedTheme(page, theme);
        if (!available) {
          await page.route('**/api/ai/status', (route) => route.fulfill({ json: { available } }));
        }
        await page.goto('/');
        await expect(page.getByText('还没有导图')).toBeVisible();
        const before = await storageNames(page);
        await createMap(page);
        const heading = page.getByRole('heading', { name: '开始方式' });
        const settings = page.getByRole('link', { name: '去模型设置' });
        for (const reload of [false, true]) {
          if (reload) await page.reload();
          await expect(heading).toBeVisible();
          if (!available) {
            await expect(settings).toHaveAttribute('href', '/settings');
            await expect(page.getByText('AI 未配置', { exact: true })).toHaveCount(1);
          } else {
            await expect(page.getByRole('textbox', { name: '主题' })).toBeVisible();
            await expect(settings).toHaveCount(0);
          }
          for (const line of ['输入主题，AI 生成导图骨架', '粘贴文本，AI 提炼成导图']) {
            await expect(page.getByText(line, { exact: true })).toHaveCount(available ? 1 : 0);
          }
          await expect(page.getByText('按 Tab 给根节点添加子节点，手动搭建')).toBeVisible();
          await expect(page.locator('html')).toHaveClass(theme);
          expect(await storageNames(page)).toEqual(before);
        }
        await capture(page, '733-' + variant + '-' + theme);
        await checkGuideLayout(page, available, theme);
        await addManualChild(page);
        await expect(heading).toHaveCount(0);
        await expect(settings).toHaveCount(0);
      });
    }

    test(
      'AI status leaves editing available before its answer (' + theme + ')',
      async ({ page, session }) => {
        await seedTheme(page, theme);
        const requests: string[] = [];
        const bindings: (string | undefined)[] = [];
        page.on('request', (request) => {
          const path = new URL(request.url()).pathname;
          if (path.startsWith('/api/ai/')) requests.push(request.method() + ' ' + path);
        });
        let release!: () => void;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route('**/api/ai/status', async (route) => {
          bindings.push(route.request().headers()['x-mindsprout-session-binding']);
          await held;
          await route.fulfill({ json: { available: false } });
        });
        const unavailable = page.getByText('AI 未配置', { exact: true });
        try {
          await openNewMap(page);
          await expect.poll(() => bindings.length).toBe(1);
          await expect(page.getByRole('button', { name: '生成', exact: true })).toBeVisible();
          await expect(unavailable).toHaveCount(0);
          await addManualChild(page);
          await page.getByRole('button', { name: '撤销', exact: true }).click();
          await expect(page.getByRole('textbox', { name: '主题' })).toBeVisible();
        } finally {
          release();
        }
        await expect(unavailable).toBeVisible();
        const chat = page.getByRole('button', { name: '对话', exact: true });
        for (const kind of ['new', 'populated']) {
          if (kind === 'populated') {
            await chat.click();
            await addManualChild(page);
            await page.reload();
            await expect(node(page, '手动添加')).toBeVisible();
          }
          await chat.click();
          const panel = page.locator('aside[aria-label="对话"]');
          await expect(panel.getByText('AI 未配置')).toBeVisible();
          await panel.getByRole('textbox', { name: '对话消息' }).fill('这里无法发送');
          await expect(panel.getByRole('button', { name: '发送' })).toBeDisabled();
          await expect(editorNotice(page)).toHaveCount(0);
          await expect(page.locator('html')).toHaveClass(theme);
          await capture(page, '732-' + kind + '-' + theme);
          if (kind === 'populated') {
            await node(page, '手动添加').click({ button: 'right' });
            for (const name of ['AI 生长', '导入文本…']) {
              const entry = page.getByRole('menuitem', { name, exact: true });
              await expect(entry).toBeDisabled();
              await expect(entry).toContainText('AI 未配置');
            }
          }
        }
        const binding = Buffer.from(session.username).toString('base64url');
        expect(bindings).toEqual([binding, binding]);
        expect(requests).toEqual(['GET /api/ai/status', 'GET /api/ai/status']);
      },
    );
  }

  // "Issue #552 Fixture Triage": the form opens in 主题 and switches to 粘贴文本 without pressing
  // 导入 (the import walk is 5.8's case).
  test('New map', async ({ page }) => {
    await openNewMap(page);
    const modes = page.getByRole('radiogroup', { name: '输入方式' });
    const paste = page.getByRole('textbox', { name: '粘贴文本' });
    const importButton = page.getByRole('button', { name: '导入', exact: true });
    await expect(modes.getByRole('radio', { name: '主题' })).toBeChecked();
    await expect(page.getByRole('textbox', { name: '主题' })).toBeVisible();
    await expect(page.getByRole('button', { name: '生成', exact: true })).toBeVisible();
    await modes.getByRole('radio', { name: '粘贴文本' }).check();
    await expect(paste).toBeVisible();
    await expect(importButton).toBeDisabled();
    await paste.fill('第一段笔记\n第二段笔记');
    await expect(importButton).toBeEnabled();
    await capture(page, 'paste-mode');
    await modes.getByRole('radio', { name: '主题' }).check();
    await expect(page.getByRole('textbox', { name: '主题' })).toBeVisible();
    await expect(paste).toHaveCount(0);
  });

  test('Progressive appearance', async ({ page }) => {
    await openNewMap(page);
    await submit(page, TOPIC);
    const sample = await firstOp(page);
    await capture(page, 'mid-stream');
    expect(sample.stopping).toBe(true);
    expect(sample.count).toBeLessThanOrEqual(14);
    await expectComplete(page);
    await expect(editorNotice(page)).toHaveCount(0);
    await expect(node(page, TOPIC)).toBeVisible();
    await expect(title(page)).toHaveText(TOPIC);
    await capture(page, 'complete');
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`Truncation notice after capped generation (${theme})`, async ({ page }) => {
      await seedTheme(page, theme);
      const id = await openNewMap(page);
      await submit(page, 'mock:over-cap');
      const notice = editorNotice(page);
      await expect(notice).toHaveAttribute('data-level', 'info');
      await expect(
        notice.getByText('AI 输出超出上限，超出的部分未加入导图', { exact: true }),
      ).toBeVisible();
      await expect(notice.getByRole('button')).toHaveCount(1);
      await expect(notice.getByRole('link')).toHaveCount(0);
      await expect(stop(page)).toHaveCount(0);
      await expect(page.locator('html')).toHaveClass(theme);
      await waitForSaved(page);
      const [root] = await readRoots(page, id);
      expect(root?.children.map((child) => child.text)).toEqual([
        ...FIRST_LEVEL,
        '要点 5',
        '要点 6',
        '要点 7',
      ]);
      await page.getByRole('button', { name: '适应画布' }).click();
      await expect(node(page, '要点 7')).toBeInViewport({ ratio: 1 });
      await expect(notice).toBeVisible();
      await capture(page, '730-truncated-' + theme);
    });
  }

  test('Stop after the first capped op suppresses the truncation notice', async ({ page }) => {
    // Keep the real route and its final frame, but deliver only the first op before Stop.
    await page.addInitScript(relayChat, '/api/ai/generate');
    const id = await openNewMap(page);
    await submit(page, 'mock:over-cap');
    await expect.poll(() => readRelay(page)).toContain('done');
    await expect(nodes(page)).toHaveCount(8);
    await expect(editorNotice(page)).toHaveCount(0);
    await stop(page).click();
    await expect(stop(page)).toHaveCount(0);
    await expect.poll(() => readRelay(page)).toContain('abort');
    await waitForSaved(page);
    const [root] = await readRoots(page, id);
    expect(root?.children).toHaveLength(7);
    expect(root?.children.every((child) => child.children.length === 0)).toBe(true);
    await expect(editorNotice(page)).toHaveCount(0);
  });

  test('Stop', async ({ page }) => {
    await stopAfterFirstOp(page);
    await expect(page.getByRole('button', { name: '关闭提示' })).toHaveCount(0);
    const count = await partialCount(page);
    // Keep checking the stopped tree after pending editor work has settled.
    await page.waitForTimeout(1000);
    await expect(nodes(page)).toHaveCount(count);
    await expectFirstLevel(page);
    await capture(page, 'stopped');
    await page.getByRole('button', { name: '适应画布' }).click();
    await node(page, TOPIC).click();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('textbox', { name: '节点标题' })).toBeFocused();
    await expect(nodes(page)).toHaveCount(count + 1);
  });

  test('Mid-stream error', async ({ page }) => {
    await openNewMap(page);
    await submit(page, 'mock:error-after-2');
    await expect(page.getByRole('alert').filter({ hasText: STREAM_ERROR })).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    await expect(nodes(page)).toHaveCount(8);
    await capture(page, 'stream-error');
  });

  // Task 6.5 (design D9): mock:error-after-2 is the only mid-stream Generate failure (2 ops, 8
  // nodes). The topic input already held the topic after submit, so the empty map, the restored
  // title and the shown form carry the proof here; the unit tests prove the fill itself.
  test('撤销并重试 after a mid-stream error, then a new generation', async ({ page }) => {
    await openNewMap(page);
    await submit(page, 'mock:error-after-2');
    const alert = page.getByRole('alert').filter({ hasText: STREAM_ERROR });
    const undoRetry = alert.getByRole('button', { name: '撤销并重试', exact: true });
    await expect(undoRetry).toBeVisible();
    await expect(nodes(page)).toHaveCount(8);
    await expect(title(page)).toHaveText('mock:error-after-2');
    await page.screenshot({ path: `${EVIDENCE}/681-undo-retry.png`, fullPage: true });
    await undoRetry.click();
    // Next.js keeps its own empty route-announcer alert, so the notice is counted by 关闭提示.
    await expect(page.getByRole('button', { name: '关闭提示' })).toHaveCount(0);
    await expect(page.getByText(STREAM_ERROR)).toHaveCount(0);
    await expect(nodes(page)).toHaveText(['新导图']);
    await expect(title(page)).toHaveText('新导图');
    const input = page.getByRole('textbox', { name: '主题' });
    await expect(input).toHaveValue('mock:error-after-2');
    await input.fill(TOPIC);
    await page.getByRole('button', { name: '生成', exact: true }).click();
    await expectComplete(page);
    await expect(title(page)).toHaveText(TOPIC);
  });

  test('Undo after a mid-stream error keeps the notice without 撤销并重试', async ({ page }) => {
    await openNewMap(page);
    await submit(page, 'mock:error-after-2');
    const alert = page.getByRole('alert').filter({ hasText: STREAM_ERROR });
    await expect(alert.getByRole('button', { name: '撤销并重试', exact: true })).toBeVisible();
    await expect(nodes(page)).toHaveCount(8);
    await expect(canvas(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(nodes(page)).toHaveText(['新导图']);
    await expect(alert).toBeVisible();
    await expect(page.getByRole('button', { name: '撤销并重试' })).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(nodes(page)).toHaveCount(8);
    await expect(alert).toBeVisible();
    await expect(page.getByRole('button', { name: '撤销并重试' })).toHaveCount(0);
  });

  test('Leaving saves partial result', async ({ page }) => {
    await openNewMap(page);
    const aborted = page
      .waitForEvent('requestfailed', {
        predicate: (request) => new URL(request.url()).pathname === '/api/ai/generate',
      })
      .then(() => Date.now());
    await submit(page, TOPIC);
    await firstOp(page);
    const left = Date.now();
    // No wait: 新建导图 routes client-side, so goBack() unloads no document; the generation must still run.
    await page.goBack();
    const abortedAt = await aborted;
    process.stdout.write(`leave-to-abort: ${String(abortedAt - left)} ms\n`);
    await expect(page.getByRole('listitem').getByRole('link')).toHaveText([TOPIC]);
    await page.getByRole('link', { name: TOPIC, exact: true }).click();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expectFirstLevel(page);
    await partialCount(page);
    await capture(page, 'left-reopened');
  });

  test('Saved after completion', async ({ page }) => {
    const id = await openNewMap(page);
    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/maps/${id}` &&
        response.request().method() === 'PUT' &&
        (response.request().postData() ?? '').includes('要点 4.3'),
    );
    await page.getByRole('textbox', { name: '主题' }).fill(TOPIC);
    await page.getByRole('textbox', { name: '主题' }).press('Enter');
    await expectComplete(page);
    expect((await saved).ok()).toBe(true);
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expectComplete(page);
    await capture(page, 'reloaded');
  });

  test('Undo completed generation', async ({ page }) => {
    await openNewMap(page);
    await submit(page, TOPIC);
    await expectComplete(page);
    // The canvas takes focus when the generation ends (#343); the effect flushes after paint.
    await expect(canvas(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(nodes(page)).toHaveText(['新导图']);
    await expect(title(page)).toHaveText(TOPIC);
    await capture(page, 'undone');
  });

  test('Undo partial generation', async ({ page }) => {
    await stopAfterFirstOp(page);
    const count = await partialCount(page);
    await expect(canvas(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(nodes(page)).toHaveText(['新导图']);
    await expect(title(page)).toHaveText(TOPIC);
    await expect(canvas(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(nodes(page)).toHaveCount(count);
    await expectFirstLevel(page);
  });
});
