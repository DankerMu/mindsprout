import { expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { collectExpectedResponses } from './support/expected-responses';
import { waitForSaved } from './support/save-status';
import { test } from './support/session';
import { seedTheme } from './support/theme';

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
const ANSWER_400_TEST = 'A 400 answer still shows its message under the form';
const INPUT_ERROR = '填写的内容不符合要求，请检查后重试';
const CONTEXT = '上下文长度（tokens）';
const EXPECTED_RESPONSES: Record<string, { url: string; status: number }[]> = {
  [STALE_SESSION_TEST]: [{ url: '/api/settings/provider', status: 401 }],
  [ANSWER_400_TEST]: [{ url: '/api/settings/provider', status: 400 }],
};

const form = (page: Page) => page.getByRole('form', { name: '模型设置', exact: true });
const nodes = (page: Page) => page.locator('.react-flow__node');
const node = (page: Page, text: string) =>
  nodes(page).getByRole('button', { name: text, exact: true });
const textbox = (page: Page, name: string) =>
  form(page).getByRole('textbox', { name, exact: true });
const apiKeyInput = (page: Page) => form(page).getByLabel('API Key', { exact: true });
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

// Every PUT, POST or DELETE to the provider settings API, so a check made before sending can
// prove that nothing was sent.
function trackProviderWrites(page: Page): string[] {
  const providerRequests: string[] = [];
  page.on('request', (request) => {
    const method = request.method();
    const path = new URL(request.url()).pathname;
    if (
      (method === 'PUT' || method === 'POST' || method === 'DELETE') &&
      (path === '/api/settings/provider' || path === '/api/settings/provider/test')
    )
      providerRequests.push(`${method} ${path}`);
  });
  return providerRequests;
}

// Beside the field: the form's one alert sits in the input's row and its id ends the input's
// description, after any hint.
async function expectBeside(page: Page, input: Locator, text: string) {
  const alert = form(page).getByRole('alert');
  await expect(alert).toHaveText(text);
  await expect(input.locator('xpath=..').getByRole('alert')).toHaveText(text);
  const id = await alert.getAttribute('id');
  expect(id).toBeTruthy();
  await expect
    .poll(async () => (await input.getAttribute('aria-describedby'))?.split(' ').at(-1))
    .toBe(id);
}

const CLEAR_QUESTION = '确定清除模型配置吗？已保存的 Key 会被删除，之后使用平台默认模型';
const clearButton = (page: Page) =>
  form(page).getByRole('button', { name: '清除配置', exact: true });
// The confirmation is portaled outside the form (design D14).
const confirmation = (page: Page) =>
  page.getByRole('alertdialog', { name: CLEAR_QUESTION, exact: true });

async function openConfirmation(page: Page) {
  await clearButton(page).click();
  await expect(confirmation(page)).toBeVisible();
}

async function confirmClear(page: Page) {
  await openConfirmation(page);
  await confirmation(page).getByRole('button', { name: '清除', exact: true }).click();
  await expect(confirmation(page)).toHaveCount(0);
}

// A stored configuration, then the tracker, so only what the confirmation sends is counted.
async function storedConfiguration(page: Page) {
  await openSettings(page);
  await fillSettings(page, 'sk-e2e-clear-confirmation', 'clear-confirmation-model');
  await saveSettings(page);
  return trackProviderWrites(page);
}

async function openSettings(page: Page) {
  await page.goto('/settings');
  await expect(page.getByTestId('settings-ready')).toBeVisible();
  await expect(textbox(page, 'Base URL')).toBeEnabled();
}

async function save(page: Page) {
  await form(page).getByRole('button', { name: '保存', exact: true }).click();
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
    const collector = collectExpectedResponses(page, EXPECTED_RESPONSES[testInfo.title] ?? []);
    noise = () => collector.noise();
  });
  test.afterEach(async () => {
    expect(await noise()).toEqual([]);
  });

  test('Save, test and clear', async ({ page, playwright, baseURL }) => {
    if (baseURL === undefined) throw new Error('Missing Playwright baseURL');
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

    await waitForSaved(page);
    await page.goto('/settings');
    await expect(page.getByTestId('settings-ready')).toBeVisible();
    await expect(page.getByText('当前使用：自定义模型', { exact: true })).toBeVisible();
    await confirmClear(page);
    await expect(form(page).getByRole('status')).toHaveText('已清除，将使用平台默认模型');
    await expect(page.getByText('当前使用：平台默认模型', { exact: true })).toBeVisible();

    // A fresh context with the page's session: page.request's keep-alive socket has idled since
    // the fixture's register, and reused at the server's 6 s idle close it resets (#892).
    const reader = await playwright.request.newContext({
      baseURL,
      storageState: await page.context().storageState(),
    });
    try {
      const response = await reader.get('/api/settings/provider');
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ available: true, settings: null });
    } finally {
      await reader.dispose();
    }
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

    const providerRequests = trackProviderWrites(page);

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
  for (const theme of ['light', 'dark'] as const) {
    test(`Fields, labels and required marks (${theme})`, async ({ page }) => {
      await seedTheme(page, theme);
      await openSettings(page);
      await expect(page.locator('html')).toHaveClass(theme);
      const fields = [
        ['Base URL', textbox(page, 'Base URL'), 'true'],
        ['API Key', apiKeyInput(page), null],
        ['模型', textbox(page, '模型'), 'true'],
        [CONTEXT, textbox(page, CONTEXT), null],
      ] as const;
      let bottom = 0;
      for (const [label, input, required] of fields) {
        const labelBox = await form(page).locator('label', { hasText: label }).boundingBox();
        const inputBox = await input.boundingBox();
        expect(labelBox && inputBox && labelBox.y + labelBox.height <= inputBox.y).toBe(true);
        expect(labelBox && labelBox.y >= bottom).toBe(true);
        bottom = inputBox ? inputBox.y + inputBox.height : Infinity;
        const mark = input.locator('xpath=..').getByText('*', { exact: true });
        if (required) await expect(mark).toBeVisible();
        else await expect(mark).toHaveCount(0);
        await (required
          ? expect(input).toHaveAttribute('aria-required', required)
          : expect(input).not.toHaveAttribute('aria-required'));
      }
      await page.screenshot({ path: `${EVIDENCE}/671-settings-${theme}.png`, fullPage: true });
    });
  }

  test('Empty Base URL shows its message beside Base URL', async ({ page }) => {
    await openSettings(page);
    const providerRequests = trackProviderWrites(page);
    await textbox(page, '模型').fill('empty-base-url-model');
    await save(page);

    await expectBeside(page, textbox(page, 'Base URL'), BASE_URL_ERROR);
    await expect(form(page).locator(':scope > [role="alert"]')).toHaveCount(0);
    expect(providerRequests).toEqual([]);
    await page.screenshot({ path: `${EVIDENCE}/671-settings-field-message.png`, fullPage: true });
  });

  test('One field message at a time', async ({ page }) => {
    await openSettings(page);
    const providerRequests = trackProviderWrites(page);
    await textbox(page, '模型').fill('one-message-model');
    await textbox(page, CONTEXT).fill('abc');
    await save(page);
    await expectBeside(page, textbox(page, 'Base URL'), BASE_URL_ERROR);

    await textbox(page, 'Base URL').fill(BASE_URL);
    await save(page);
    await expect(form(page).getByText(BASE_URL_ERROR)).toHaveCount(0);
    await expectBeside(page, textbox(page, CONTEXT), INPUT_ERROR);
    expect(providerRequests).toEqual([]);
  });

  test('API Key is marked required under Anthropic 原生 only', async ({ page }) => {
    await openSettings(page);
    const mark = apiKeyInput(page).locator('xpath=..').getByText('*', { exact: true });
    await form(page).getByRole('radio', { name: 'Anthropic 原生', exact: true }).check();
    await expect(apiKeyInput(page)).toHaveAttribute('aria-required', 'true');
    await expect(mark).toBeVisible();
    await form(page).getByRole('radio', { name: 'OpenAI 兼容', exact: true }).check();
    await expect(apiKeyInput(page)).not.toHaveAttribute('aria-required');
    await expect(mark).toHaveCount(0);
  });

  test('Anthropic 原生 with a stored key saves with an empty API Key', async ({ page }) => {
    await openSettings(page);
    await form(page).getByRole('radio', { name: 'Anthropic 原生', exact: true }).check();
    await textbox(page, 'Base URL').fill(BASE_URL);
    await apiKeyInput(page).fill('sk-e2e-anthropic-kept');
    await textbox(page, '模型').fill('anthropic-kept-model');
    await saveSettings(page);

    await expect(apiKeyInput(page)).toHaveValue('');
    const secondSave = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        new URL(response.url()).pathname === '/api/settings/provider',
    );
    await saveSettings(page);
    expect((await secondSave).status()).toBe(200);
    await expect(form(page).getByRole('alert')).toHaveCount(0);
  });

  test(ANSWER_400_TEST, async ({ page }) => {
    await openSettings(page);
    await fillSettings(page, 'sk-e2e-answer-400', 'answer-400-model');
    await textbox(page, CONTEXT).fill('999');
    const answer = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        new URL(response.url()).pathname === '/api/settings/provider',
    );
    await save(page);
    expect((await answer).status()).toBe(400);

    const alert = form(page).locator(':scope > [role="alert"]');
    await expect(alert).toHaveText(INPUT_ERROR);
    await expect(form(page).getByRole('alert')).toHaveCount(1);
    expect(await alert.getAttribute('id')).toBeNull();
    await expect(textbox(page, 'Base URL')).toHaveAttribute(
      'aria-describedby',
      'provider-base-url-hint',
    );
    await expect(apiKeyInput(page)).not.toHaveAttribute('aria-describedby');
    await expect(textbox(page, '模型')).not.toHaveAttribute('aria-describedby');
    await expect(textbox(page, CONTEXT)).toHaveAttribute(
      'aria-describedby',
      'provider-context-tokens-hint',
    );
    await expect(textbox(page, CONTEXT)).toHaveValue('999');
  });
  for (const theme of ['light', 'dark'] as const) {
    test(`清除配置 then 取消 sends nothing (${theme})`, async ({ page }) => {
      await seedTheme(page, theme);
      const providerRequests = await storedConfiguration(page);
      await openConfirmation(page);
      await expect(page.locator('html')).toHaveClass(theme);
      await page.screenshot({ path: `${EVIDENCE}/672-clear-dialog-${theme}.png`, fullPage: true });
      await confirmation(page).getByRole('button', { name: '取消', exact: true }).click();
      await expect(confirmation(page)).toHaveCount(0);
      await expect(page.getByText('当前使用：自定义模型', { exact: true })).toBeVisible();
      await expect(textbox(page, '模型')).toHaveValue('clear-confirmation-model');
      expect(providerRequests).toEqual([]);
    });
  }

  test('清除配置 then Escape sends nothing and returns focus to 清除配置', async ({ page }) => {
    const providerRequests = await storedConfiguration(page);
    await openConfirmation(page);
    await page.keyboard.press('Escape');
    await expect(confirmation(page)).toHaveCount(0);
    await expect(clearButton(page)).toBeFocused();
    await expect(page.getByText('当前使用：自定义模型', { exact: true })).toBeVisible();
    expect(providerRequests).toEqual([]);
  });

  test('清除配置 then 清除 sends one Clear request', async ({ page }) => {
    const providerRequests = await storedConfiguration(page);
    await confirmClear(page);
    await expect(form(page).getByRole('status')).toHaveText('已清除，将使用平台默认模型');
    await expect(page.getByText('当前使用：平台默认模型', { exact: true })).toBeVisible();
    expect(providerRequests).toEqual(['DELETE /api/settings/provider']);
  });
});
