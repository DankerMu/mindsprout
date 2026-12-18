import { mkdirSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { MindMap } from '../src/contexts/map/domain/types';
import { boxOf } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { holdAi } from './support/hold-ai';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';

// Task 8.3 (design D7; chat-panel "Where the notice shows", "The notice inside the panel"; fixture
// #696 Revision 1): a mock chat failure while the docked panel is open shows above the message
// input and raises no editor notice, the alert with a data-level. Its 关闭提示 removes it, closing
// and reopening the panel keeps it, and the next sent message clears it at send, while the request
// is still held at the network. The drawer case at 390 px is in e2e/chat-drawer.spec.ts. Every test rejects any
// console error, warning or page error.

const EVIDENCE = '.run/ui-evidence';
mkdirSync(EVIDENCE, { recursive: true });
const REFUSED = '对话失败：AI 拒绝了这个请求，请换个说法';

const MAP: MindMap = {
  id: 'chat-failure-panel',
  title: '对话失败',
  createdAt: '2026-12-17T09:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
  roots: [{ id: 'r', text: '中心主题', children: [{ id: 'a', text: '分支一', children: [] }] }],
};

const toggle = (page: Page) => page.getByRole('button', { name: '对话', exact: true });
const panel = (page: Page) => page.getByRole('complementary', { name: '对话', exact: true });
const composer = (page: Page) =>
  panel(page).getByRole('textbox', { name: '对话消息', exact: true });
const panelAlert = (page: Page) => panel(page).getByRole('alert');
const dismiss = (page: Page) =>
  panelAlert(page).getByRole('button', { name: '关闭提示', exact: true });
const stop = (page: Page) => panel(page).getByRole('button', { name: '停止', exact: true });
const editorNotice = (page: Page) => page.locator('[role="alert"][data-level]');

async function openPanel(page: Page): Promise<void> {
  await seedRecords(page, [envelopeOf(MAP)]);
  await page.goto(`/maps/${MAP.id}`);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await toggle(page).click();
  await expect(panel(page).getByRole('list', { name: '对话记录', exact: true })).toBeVisible();
}

async function send(page: Page, message: string): Promise<void> {
  await composer(page).fill(message);
  await panel(page).getByRole('button', { name: '发送', exact: true }).click();
}

// The refusal shows in the panel, above the input with its own 关闭提示, and nowhere as an editor
// notice; the count is read only once the panel's alert is visible.
async function expectRefusedInPanel(page: Page): Promise<void> {
  await expect(panelAlert(page).getByText(REFUSED, { exact: true })).toBeVisible();
  await expect(dismiss(page)).toBeVisible();
  await expect(editorNotice(page)).toHaveCount(0);
  const alert = await boxOf(panelAlert(page));
  const input = await boxOf(composer(page));
  expect(alert.y + alert.height).toBeLessThanOrEqual(input.y);
}

// The first chat request of a run pays the route's cold compile under `next dev`, which can eat
// the 5 s expect on a slow runner; waiting for the response leaves that to the test timeout. Not
// in send(): scenario 4 holds its request with holdAi and would deadlock.
function chatResponse(page: Page) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/ai/chat' && response.request().method() === 'POST',
  );
}

async function refuseInPanel(page: Page): Promise<void> {
  await openPanel(page);
  const responded = chatResponse(page);
  await send(page, 'mock:refused');
  await responded;
  await expectRefusedInPanel(page);
}

test.describe('chat-failure-panel', () => {
  let quietEnd: () => Promise<void>;
  test.beforeEach(({ page }) => {
    const collector = collectExpectedResponses(page, []);
    quietEnd = async () => {
      expect(await collector.noise()).toEqual([]);
    };
  });

  test('a chat failure notice shows in the open panel and raises no editor notice', async ({
    page,
  }) => {
    await refuseInPanel(page);
    await expect(composer(page)).toHaveValue('mock:refused');
    await page.screenshot({ path: `${EVIDENCE}/696-chat-failure-panel.png` });
    await quietEnd();
  });

  test('the chat failure notice goes on its 关闭提示, focus in the input', async ({ page }) => {
    await refuseInPanel(page);
    await dismiss(page).click();
    await expect(panelAlert(page)).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
    await expect(editorNotice(page)).toHaveCount(0);
    await quietEnd();
  });

  test('the chat failure notice stays across closing and reopening the panel', async ({ page }) => {
    await refuseInPanel(page);
    await toggle(page).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(editorNotice(page)).toHaveCount(0);
    await toggle(page).click();
    await expectRefusedInPanel(page);
    await quietEnd();
  });

  test('the chat failure notice is cleared when the next message is sent', async ({ page }) => {
    await refuseInPanel(page);
    const release = await holdAi(page, '/api/ai/chat');
    await send(page, '你好');
    // The request is held: the turn is pending, so the notice went at send.
    await expect(stop(page)).toBeVisible();
    await expect(panelAlert(page)).toHaveCount(0);
    release();
    await expect(
      panel(page).getByText('好的，已按你的要求调整导图。', { exact: true }),
    ).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    await expect(panelAlert(page)).toHaveCount(0);
    await expect(editorNotice(page)).toHaveCount(0);
    await quietEnd();
  });
});
