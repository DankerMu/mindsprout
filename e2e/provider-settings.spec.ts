import { expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { collectExpectedResponses } from './support/expected-responses';
import { test } from './support/session';

const EVIDENCE = '.run/ui-evidence';
mkdirSync(EVIDENCE, { recursive: true });
const BASE_URL = 'http://127.0.0.1:1/v1';
const INVALID_BASE_URL = 'https://x/v1 ';
const BASE_URL_ERROR =
  'Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment';
const TOPIC = '学习 TypeScript';
const COMPLETE = 17;
const FIRST_LEVEL = ['要点 1', '要点 2', '要点 3', '要点 4'];
const STALE_SESSION_TEST = 'Stale Save is rejected after the browser switches accounts';

const form = (page: Page) => page.getByRole('form', { name: '模型设置', exact: true });
const nodes = (page: Page) => page.locator('.react-flow__node');
const node = (page: Page, text: string) =>
  nodes(page).getByRole('button', { name: text, exact: true });
const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
// Next's route announcer is also an alert; the editor's NoticeToast has a dismiss button.
const notice = (page: Page) =>
  page.getByRole('alert').filter({ has: page.getByRole('button', { name: '关闭提示' }) });

async function fillSettings(page: Page, apiKey: string, model: string) {
  const settings = form(page);
  const baseUrl = settings.getByRole('textbox', { name: 'Base URL', exact: true });
  await expect(baseUrl).toBeEnabled();
  await settings.getByRole('radio', { name: 'OpenAI 兼容', exact: true }).check();
  await baseUrl.fill(BASE_URL);
  await settings.getByLabel('API Key', { exact: true }).fill(apiKey);
  await settings.getByRole('textbox', { name: '模型', exact: true }).fill(model);
}

async function testConnection(page: Page) {
  await form(page).getByRole('button', { name: '测试连接', exact: true }).click();
  await expect(form(page).getByRole('status')).toHaveText('连接成功');
}

async function saveSettings(page: Page) {
  await form(page).getByRole('button', { name: '保存', exact: true }).click();
  await expect(form(page).getByRole('status')).toHaveText('已保存');
  await expect(page.getByText('当前使用：自定义模型', { exact: true })).toBeVisible();
}

async function generateOnEmptyMap(page: Page) {
  await page.goto('/');
  await expect(page.getByText('还没有导图')).toBeVisible();
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(nodes(page)).toHaveText(['新导图']);

  await page.getByRole('textbox', { name: '主题' }).fill(TOPIC);
  await page.getByRole('button', { name: '生成', exact: true }).click();
  await expect(nodes(page)).toHaveCount(COMPLETE);
  await expect(stop(page)).toHaveCount(0);
  for (const text of FIRST_LEVEL) await expect(node(page, text)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
}

test.describe('provider-settings', () => {
  let noise: () => Promise<string[]>;
  test.beforeEach(({ page }, testInfo) => {
    const collector = collectExpectedResponses(
      page,
      testInfo.title === STALE_SESSION_TEST ? [{ url: '/api/settings/provider', status: 401 }] : [],
    );
    noise = () => collector.noise();
  });
  test.afterEach(async () => {
    expect(await noise()).toEqual([]);
  });

  test('Save, test and clear', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByTestId('settings-ready')).toBeVisible();
    await fillSettings(page, 'sk-e2e-settings', 'e2e-model');
    await testConnection(page);
    await saveSettings(page);

    const apiKey = form(page).getByLabel('API Key', { exact: true });
    await expect(apiKey).toHaveValue('');
    await expect(apiKey).toHaveAttribute('placeholder', '已设置，留空保持不变');

    await generateOnEmptyMap(page);
    await page.screenshot({ path: `${EVIDENCE}/provider-settings-generated.png`, fullPage: true });

    await page.goto('/settings');
    await expect(page.getByTestId('settings-ready')).toBeVisible();
    await expect(page.getByText('当前使用：自定义模型', { exact: true })).toBeVisible();
    await form(page).getByRole('button', { name: '清除配置', exact: true }).click();
    await expect(form(page).getByRole('status')).toHaveText('已清除，将使用平台默认模型');
    await expect(page.getByText('当前使用：平台默认模型', { exact: true })).toBeVisible();

    const response = await page.request.get('/api/settings/provider');
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ available: true, settings: null });
    await page.screenshot({
      path: `${EVIDENCE}/provider-settings-save-test-clear.png`,
      fullPage: true,
    });
  });

  test('Stored user configuration under the mock', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByTestId('settings-ready')).toBeVisible();
    await fillSettings(page, 'sk-e2e-unroutable', 'unroutable-model');
    await saveSettings(page);
    await testConnection(page);

    await generateOnEmptyMap(page);
    await page.screenshot({
      path: `${EVIDENCE}/provider-settings-mock-override.png`,
      fullPage: true,
    });
  });

  test('Context length round trip', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByTestId('settings-ready')).toBeVisible();
    await fillSettings(page, 'sk-e2e-context-length', 'context-length-model');
    const contextTokens = () =>
      form(page).getByRole('textbox', { name: '上下文长度（tokens）', exact: true });
    await contextTokens().fill('128000');
    await saveSettings(page);

    await page.reload();
    await expect(page.getByTestId('settings-ready')).toBeVisible();
    await expect(contextTokens()).toHaveValue('128000');
    await expect(
      form(page).getByText('填写模型的真实上下文上限；留空则按 500000 计算'),
    ).toBeVisible();
    await page.screenshot({
      path: `${EVIDENCE}/provider-settings-context-length.png`,
      fullPage: true,
    });
  });

  test('Invalid Base URL is rejected without provider API writes', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByTestId('settings-ready')).toBeVisible();

    const providerRequests: string[] = [];
    page.on('request', (request) => {
      const method = request.method();
      const path = new URL(request.url()).pathname;
      if (
        (method === 'PUT' || method === 'POST') &&
        (path === '/api/settings/provider' || path === '/api/settings/provider/test')
      )
        providerRequests.push(`${method} ${path}`);
    });

    await fillSettings(page, 'sk-e2e-invalid-base-url', 'invalid-base-url-model');
    const baseUrl = form(page).getByRole('textbox', { name: 'Base URL', exact: true });
    await baseUrl.fill(INVALID_BASE_URL);
    await form(page).getByRole('button', { name: '保存', exact: true }).click();

    await expect(form(page).getByRole('alert').filter({ hasText: BASE_URL_ERROR })).toHaveText(
      BASE_URL_ERROR,
    );
    await expect(baseUrl).toHaveValue(INVALID_BASE_URL);
    expect(providerRequests).toEqual([]);
    await page.screenshot({
      path: `${EVIDENCE}/provider-settings-invalid-base-url.png`,
      fullPage: true,
    });
  });

  test(STALE_SESSION_TEST, async ({ page, session }) => {
    const accountSwitch = await page.context().newPage();
    try {
      await page.goto('/settings');
      await expect(page.getByTestId('settings-ready')).toBeVisible();
      await fillSettings(page, 'sk-e2e-stale-alice', 'stale-alice-model');

      expect((await accountSwitch.request.post('/api/auth/logout', { data: {} })).status()).toBe(
        204,
      );
      const registration = await accountSwitch.request.post('/api/auth/register', {
        data: { username: `${session.username}-b`, password: 'e2e-other-password' },
      });
      expect(registration.status()).toBe(201);

      const readSettings = async () => {
        const response = await accountSwitch.request.get('/api/settings/provider');
        expect(response.status()).toBe(200);
        expect(await response.json()).toEqual({ available: true, settings: null });
      };
      await readSettings();

      const staleSave = page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          new URL(response.url()).pathname === '/api/settings/provider',
      );
      await form(page).getByRole('button', { name: '保存', exact: true }).click();
      expect((await staleSave).status()).toBe(401);
      await expect(
        form(page).getByRole('alert').filter({
          hasText: '登录已过期，请在新标签页重新登录后继续编辑',
        }),
      ).toBeVisible();
      await readSettings();
      await page.screenshot({
        path: `${EVIDENCE}/provider-settings-stale-session.png`,
        fullPage: true,
      });
    } finally {
      await accountSwitch.close();
    }
  });
});
