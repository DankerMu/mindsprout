import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { errors, expect, test, type Page, type Request } from '@playwright/test';
import { readyOrNotice } from './support/notice-probe';
import { waitForSaved } from './support/save-status';
import { withFreshRequest } from './support/seed';

// Module evaluation precedes every fixture and request, including the automatic session fixture used
// by other e2e specs. Collection ignores this file outside E2E_AI_LIVE=user.
function requiredConfiguration(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`Missing required variable: ${name}`);
  return value;
}

const baseUrl = requiredConfiguration('E2E_LIVE_USER_BASE_URL');
const apiKey = requiredConfiguration('E2E_LIVE_USER_API_KEY');
const model = requiredConfiguration('E2E_LIVE_USER_MODEL');
// playwright.config.ts pins this from the starting process before loading .env.
const rehearsal = process.env.AI_PROVIDER === 'mock';
const rehearsalFailure = process.env.E2E_LIVE_USER_REHEARSAL_FAILURE ?? '';
if (rehearsalFailure !== '' && !rehearsal)
  throw new Error('E2E_LIVE_USER_REHEARSAL_FAILURE requires AI_PROVIDER=mock');
if (
  rehearsalFailure !== '' &&
  rehearsalFailure !== 'fill' &&
  rehearsalFailure !== 'post-save' &&
  rehearsalFailure !== 'cleanup-navigation' &&
  rehearsalFailure !== 'screenshot' &&
  rehearsalFailure !== 'post-save-screenshot' &&
  rehearsalFailure !== 'cleanup-only' &&
  rehearsalFailure !== 'extra-probe' &&
  rehearsalFailure !== 'extra-probe-close'
)
  throw new Error(
    'E2E_LIVE_USER_REHEARSAL_FAILURE must be fill, post-save, cleanup-navigation, screenshot, post-save-screenshot, cleanup-only, extra-probe, or extra-probe-close',
  );

// Configuration values must not enter automatic failure artifacts.
test.use({ screenshot: 'off', trace: 'off' });

const TOPIC = '学习 TypeScript';
const MOCK_FIRST_LEVEL = ['要点 1', '要点 2', '要点 3', '要点 4'];
const RUNNER_WAIT_MS = 150_000;
const EVIDENCE = '.run/ui-evidence';

interface TreeNode {
  readonly text: string;
  readonly children: readonly TreeNode[];
}

const form = (page: Page) => page.getByRole('form', { name: '模型设置', exact: true });
const nodes = (page: Page) => page.locator('.react-flow__node');
const notice = (page: Page) =>
  page.getByRole('alert').filter({ has: page.getByRole('button', { name: '关闭提示' }) });

function maxDepth(node: TreeNode): number {
  return node.children.reduce((deepest, child) => Math.max(deepest, 1 + maxDepth(child)), 0);
}

async function register(page: Page): Promise<void> {
  const response = await page.request.post('/api/auth/register', {
    data: { username: `u-${randomUUID()}`, password: 'e2e-user-password' },
  });
  if (response.status() !== 201)
    throw new Error(`/api/auth/register: expected 201, received ${String(response.status())}`);
}

// This timeout only bounds a stalled runner; the recorded durations have no acceptance threshold.
async function timed(page: Page, label: string, start: number, ready: string): Promise<void> {
  const timeout = Math.max(1, RUNNER_WAIT_MS - (Date.now() - start));
  try {
    await page.waitForFunction(readyOrNotice(ready), undefined, {
      polling: 'raf',
      timeout,
    });
  } catch (error) {
    if (error instanceof errors.TimeoutError)
      process.stdout.write(`${label}: >${String(RUNNER_WAIT_MS)} ms (timed out)\n`);
    throw error;
  }
  const ms = Date.now() - start;
  if (await notice(page).count()) throw new Error(`${label}: generation notice appeared`);
  process.stdout.write(`${label}: ${String(ms)} ms\n`);
}

async function runStep(label: string, run: () => Promise<void>): Promise<string | undefined> {
  try {
    await run();
    return undefined;
  } catch {
    return `${label} failed`;
  }
}

async function configureProvider(page: Page): Promise<void> {
  await page.goto('/settings');
  await expect(page.getByTestId('settings-ready')).toBeVisible();
  const settings = form(page);
  const baseUrlInput = settings.getByRole('textbox', { name: 'Base URL', exact: true });
  await expect(baseUrlInput).toBeEnabled();
  await settings.getByRole('radio', { name: 'OpenAI 兼容', exact: true }).check();
  if (rehearsalFailure === 'fill')
    await baseUrlInput.evaluate((element) => {
      (element as HTMLInputElement).disabled = true;
    });
  await baseUrlInput.fill(baseUrl, rehearsalFailure === 'fill' ? { timeout: 5_000 } : {});
  await settings.getByLabel('API Key', { exact: true }).fill(apiKey);
  await settings.getByRole('textbox', { name: '模型', exact: true }).fill(model);

  await settings.getByRole('button', { name: '测试连接', exact: true }).click();
  await expect(settings.getByRole('status')).toHaveText('连接成功');
  await settings.getByRole('button', { name: '保存', exact: true }).click();
  await expect(settings.getByRole('status')).toHaveText('已保存');
  await expect(page.getByText('当前使用：自定义模型', { exact: true })).toBeVisible();
  if (rehearsalFailure === 'extra-probe' || rehearsalFailure === 'extra-probe-close') {
    if (rehearsalFailure === 'extra-probe-close') await page.close();
    await settings.getByRole('button', { name: '测试连接', exact: true }).click();
    await expect(settings.getByRole('status')).toHaveText('连接成功');
  }
  if (rehearsalFailure === 'cleanup-navigation')
    await settings.getByLabel('API Key', { exact: true }).fill(apiKey);
  if (
    rehearsalFailure === 'post-save' ||
    rehearsalFailure === 'post-save-screenshot' ||
    rehearsalFailure === 'cleanup-navigation'
  )
    throw new Error('forced post-save rehearsal failure');
}

async function generateMap(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(nodes(page)).toHaveText(['新导图']);
  const id = new URL(page.url()).pathname.slice('/maps/'.length);

  await page.getByRole('textbox', { name: '主题' }).fill(TOPIC);
  const start = Date.now();
  await page.getByRole('button', { name: '生成', exact: true }).click();
  await timed(
    page,
    'first-node',
    start,
    "document.querySelectorAll('.react-flow__node').length > 1",
  );
  await timed(
    page,
    'complete',
    start,
    "![...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '停止生成')",
  );
  await expect(notice(page)).toHaveCount(0);

  // Autosave resumes after generation closes. This reads a map PUT, never the settings PUT body.
  const saved = await page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/maps/${id}` &&
      response.request().method() === 'PUT',
  );
  expect(saved.ok()).toBe(true);
  const envelope = JSON.parse(saved.request().postData() ?? '') as {
    map: { roots: readonly TreeNode[] };
  };
  const root = envelope.map.roots[0];
  if (root === undefined) throw new Error('the saved map has no primary root');
  expect(root.children.some((child) => child.children.length > 0)).toBe(true);
  expect(maxDepth(root)).toBeLessThanOrEqual(2);

  if (!rehearsal) {
    const firstLevel = root.children.map((child) => child.text);
    const isMockSkeleton =
      firstLevel.length === MOCK_FIRST_LEVEL.length &&
      firstLevel.every((text, index) => text === MOCK_FIRST_LEVEL[index]);
    if (isMockSkeleton) throw new Error('a real run returned the fixed mock skeleton');
  }
  await waitForSaved(page);
}

async function clearConfiguration(page: Page): Promise<void> {
  if (rehearsalFailure === 'cleanup-navigation' || rehearsalFailure === 'cleanup-only')
    await page.route('**/settings', (route) => route.abort('aborted'));
  await page.goto('/settings');
  await expect(page.getByTestId('settings-ready')).toBeVisible();
  const clear = form(page).getByRole('button', { name: '清除配置', exact: true });
  await expect(clear).toBeEnabled();
  await clear.click();
  // 清除配置 asks through the shared confirmation dialog, portaled outside the form (design D14).
  await page.getByRole('alertdialog').getByRole('button', { name: '清除', exact: true }).click();
  await expect(form(page).getByRole('status')).toHaveText('已清除，将使用平台默认模型');
  const view = await withFreshRequest(page, async (reader) => {
    const response = await reader.get('/api/settings/provider');
    if (response.status() !== 200)
      throw new Error(`cleanup GET: expected 200, received ${String(response.status())}`);
    return JSON.parse(await response.text()) as { settings?: unknown };
  });
  if (view.settings !== null) throw new Error('cleanup left provider settings configured');
  process.stdout.write('cleanup: settings null\n');
}

test('User provider configuration generates a two-level map', async ({ page }, testInfo) => {
  if (
    testInfo.project.retries !== 0 ||
    testInfo.project.repeatEach !== 1 ||
    testInfo.retry !== 0 ||
    testInfo.repeatEachIndex !== 0
  )
    throw new Error('one probe and one generation per run: no retries or --repeat-each');
  test.setTimeout(180_000);
  await register(page);

  let connectionTests = 0;
  let generations = 0;
  const countRequest = (request: Request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/settings/provider/test' && request.method() === 'POST') connectionTests += 1;
    if (path === '/api/ai/generate' && request.method() === 'POST') generations += 1;
  };
  page.on('request', countRequest);

  let primaryFailure: string | undefined;
  let cleanupFailure: string | undefined;
  try {
    primaryFailure =
      (await runStep('provider configuration', () => configureProvider(page))) ??
      (await runStep('map generation', () => generateMap(page)));
  } finally {
    page.off('request', countRequest);
    cleanupFailure = await runStep('provider cleanup', () => clearConfiguration(page));
  }

  const phaseFailures = [primaryFailure, cleanupFailure].filter(
    (failure): failure is string => failure !== undefined,
  );
  if (phaseFailures.length > 0) throw new Error(phaseFailures.join('; '));

  expect(connectionTests).toBe(1);
  expect(generations).toBe(1);

  if (rehearsal) {
    let screenshotWriteErrorCode: string | undefined;
    const captureFailure = await runStep('rehearsal evidence capture', async () => {
      const id = randomUUID();
      const path = `${EVIDENCE}/${id}.png`;
      const pending = `${EVIDENCE}/${id}.pending.png`;
      mkdirSync(EVIDENCE, { recursive: true });
      try {
        if (rehearsalFailure === 'post-save-screenshot') await page.close();
        if (rehearsalFailure === 'screenshot') {
          writeFileSync(pending, 'partial PNG contents', { mode: 0o444 });
          chmodSync(pending, 0o444);
        }
        try {
          await page.screenshot({ path: pending, type: 'png', fullPage: true });
        } catch (error) {
          if (rehearsalFailure === 'screenshot')
            screenshotWriteErrorCode = (error as NodeJS.ErrnoException).code;
          throw error;
        }
        if (rehearsalFailure === 'screenshot')
          throw new Error('the read-only pending PNG write unexpectedly succeeded');
        renameSync(pending, path);
        process.stdout.write(`evidence: ${path}\n`);
      } finally {
        rmSync(pending, { force: true });
      }
    });
    if (rehearsalFailure === 'screenshot')
      expect(screenshotWriteErrorCode).toMatch(/^(?:EACCES|EPERM)$/);
    if (captureFailure !== undefined) throw new Error(captureFailure);
  }
});
