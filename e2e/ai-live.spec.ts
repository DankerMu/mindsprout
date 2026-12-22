import { errors, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import type { ChatEntry } from '../src/contexts/map/domain/chat-history';
import { item, openFitted } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { readyOrNotice } from './support/notice-probe';
import { waitForSaved } from './support/save-status';
import { withFreshRequest } from './support/seed';
import { test } from './support/session';

// The live acceptance run (decision 0039 as amended by 0049 and 0057): only `pnpm e2e:live`
// collects this spec, and in that mode it is the only one collected (playwright.config.ts). Run
// size: one test + one generation + one 展开 + one import + one chat turn; no retries or
// --repeat-each. With the owner's key it measures PRD §6 (first node < 8 s) and §8
// (three layers < 15 s); import and chat timings are printed without thresholds. A rehearsal with
// process AI_PROVIDER=mock exercises the same walk without any key.

const EVIDENCE = '.run/ui-evidence';
mkdirSync(EVIDENCE, { recursive: true });
const TOPIC = '学习 TypeScript';
const FIRST_NODE_MS = 8000;
const COMPLETE_MS = 15_000;
const DEPTH = 2;
// Both generation waits share one budget from submit, so a slow run still prints before failing.
const GENERATION_BUDGET_MS = 45_000;
// The Grow response, session and settled save share this sub-120-s budget from the menu action.
const GROW_BUDGET_MS = 115_000;
// Import and Chat have only the server's 120 s idle limit and no total limit (decision 0056), so
// these are harness wait ceilings, not acceptance thresholds: generous, so that a slow but healthy
// paid run (Import takes up to 8 model turns) never forces a second paid run.
const IMPORT_BUDGET_MS = 300_000;
const CHAT_BUDGET_MS = 180_000;
// Its first line is the mock subject, so it must not start with `mock:` (import-prompt.ts).
const IMPORT_TEXT =
  '番茄工作法\n每专注二十五分钟，休息五分钟。\n四轮之后安排一次较长的休息。\n专注时记下打断，休息时再处理。';
// Names no node: after the import the primary root carries the import's title.
const CHAT_MESSAGE = '请在中心节点下新增一个子节点「复习计划」';
const SESSION_ENDED =
  "![...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '停止生成')";

interface TreeNode {
  readonly id: string;
  readonly children: readonly TreeNode[];
}

const nodes = (page: Page) => page.locator('.react-flow__node');
// The editor's NoticeToast: an alert with its dismiss button (Next's empty route announcer is an
// alert too, so the role alone would always match).
const notice = (page: Page) =>
  page.getByRole('alert').filter({ has: page.getByRole('button', { name: '关闭提示' }) });

// The primary root is depth 0; the persisted tree has no parent links, only nested children.
function maxDepth(node: TreeNode): number {
  return node.children.reduce((deepest, child) => Math.max(deepest, 1 + maxDepth(child)), 0);
}

function findNode(roots: readonly TreeNode[], id: string): TreeNode | undefined {
  for (const root of roots) {
    if (root.id === id) return root;
    const match = findNode(root.children, id);
    if (match !== undefined) return match;
  }
  return undefined;
}

// Samples `ready` on every animation frame, so the time is frame-accurate. A notice fails the run at
// once; running out of budget prints `>N ms (timed out)` first.
async function timed(
  page: Page,
  label: string,
  start: number,
  ready: string,
  budgetMs: number,
): Promise<number> {
  // Never 0: Playwright reads a zero timeout as no timeout.
  const timeout = Math.max(1, budgetMs - (Date.now() - start));
  try {
    await page.waitForFunction(readyOrNotice(ready), undefined, {
      polling: 'raf',
      timeout,
    });
  } catch (error) {
    if (error instanceof errors.TimeoutError)
      process.stdout.write(`${label}: >${String(budgetMs)} ms (timed out)\n`);
    throw error;
  }
  const ms = Date.now() - start;
  if (await notice(page).count())
    throw new Error(
      `${label}: error notice after ${String(ms)} ms: ${await notice(page).innerText()}`,
    );
  process.stdout.write(`${label}: ${String(ms)} ms\n`);
  return ms;
}

async function withinBudget<T>(
  pending: Promise<T>,
  start: number,
  budgetMs: number,
  label: string,
): Promise<T> {
  const remaining = Math.max(1, budgetMs - (Date.now() - start));
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(
          `${label} deadline exceeded after ${String(Date.now() - start)} ms (budget ${String(budgetMs)} ms)`,
        ),
      );
    }, remaining);
  });
  try {
    return await Promise.race([pending, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function expand(
  page: Page,
  mapId: string,
  targetId: string,
  oldChildIds: readonly string[],
): Promise<void> {
  // Arm both waits before the sole menu action so neither a fast response nor autosave is missed.
  const growResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/ai/grow' && response.request().method() === 'POST',
    { timeout: GROW_BUDGET_MS },
  );
  const growSaved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/maps/${mapId}` &&
      response.request().method() === 'PUT',
    { timeout: GROW_BUDGET_MS },
  );
  const growStart = Date.now();
  await openFitted(page, targetId);
  await item(page, 'AI 生长').click();
  await item(page, '展开').click();
  expect((await growResponse).ok()).toBe(true);
  await timed(page, 'expand', growStart, SESSION_ENDED, GROW_BUDGET_MS);

  const savedGrow = await growSaved;
  expect(savedGrow.ok()).toBe(true);
  await withinBudget(savedGrow.finished(), growStart, GROW_BUDGET_MS, 'Grow save body');
  const growEnvelope = JSON.parse(savedGrow.request().postData() ?? '') as {
    map: { roots: readonly TreeNode[] };
  };
  const grownTarget = findNode(growEnvelope.map.roots, targetId);
  if (grownTarget === undefined) throw new Error('the post-Grow save lost the target node');
  const grownChildIds = grownTarget.children.map((child) => child.id);
  expect(grownChildIds.slice(0, oldChildIds.length)).toEqual(oldChildIds);
  const freshChildIds = grownChildIds.slice(oldChildIds.length);
  expect(
    freshChildIds.some((childId) => childId.trim() !== '' && !oldChildIds.includes(childId)),
  ).toBe(true);
  await expect(notice(page)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/ai-live-grow.png`, fullPage: true });
}

// A second map: one import through the empty-canvas form, then one chat turn on the imported map.
async function importAndChat(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(nodes(page)).toHaveText(['新导图']);
  const mapId = new URL(page.url()).pathname.slice('/maps/'.length);
  await page
    .getByRole('radiogroup', { name: '输入方式' })
    .getByRole('radio', { name: '粘贴文本' })
    .check();
  await page.getByRole('textbox', { name: '粘贴文本' }).fill(IMPORT_TEXT);

  // Autosave waits for the import group to close, so the first PUT after the click is the
  // completed map, title included.
  const importResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/ai/import' &&
      response.request().method() === 'POST',
    { timeout: IMPORT_BUDGET_MS },
  );
  const importSaved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/maps/${mapId}` &&
      response.request().method() === 'PUT',
    { timeout: IMPORT_BUDGET_MS },
  );
  const importStart = Date.now();
  await page.getByRole('button', { name: '导入', exact: true }).click();
  expect((await importResponse).ok()).toBe(true);
  await timed(page, 'import', importStart, SESSION_ENDED, IMPORT_BUDGET_MS);
  const savedImport = await importSaved;
  expect(savedImport.ok()).toBe(true);
  await withinBudget(savedImport.finished(), importStart, IMPORT_BUDGET_MS, 'Import save body');
  const imported = JSON.parse(savedImport.request().postData() ?? '') as {
    map: { roots: readonly TreeNode[] };
  };
  expect(imported.map.roots[0]?.children.length ?? 0).toBeGreaterThan(0);
  await expect(notice(page)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/ai-live-import.png`, fullPage: true });

  const historyRead = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/maps/${mapId}/chat` &&
      response.request().method() === 'GET',
  );
  await page.getByRole('button', { name: '对话', exact: true }).click();
  expect((await historyRead).status()).toBe(200);
  const panel = page.getByRole('complementary', { name: '对话', exact: true });
  await panel.getByRole('textbox', { name: '对话消息', exact: true }).fill(CHAT_MESSAGE);
  const chatResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/ai/chat' && response.request().method() === 'POST',
    { timeout: CHAT_BUDGET_MS },
  );
  const chatStart = Date.now();
  await panel.getByRole('button', { name: '发送', exact: true }).click();
  expect((await chatResponse).ok()).toBe(true);
  await timed(page, 'chat', chatStart, SESSION_ENDED, CHAT_BUDGET_MS);

  // The server stores `completed` only on `done`; a stopped or failed turn would still show its
  // partial reply in the panel, so the stored history is the evidence. A first turn never
  // compacts (src/app/server/chat-fit.ts:84), so no summary entry may appear.
  const stored = async (): Promise<ChatEntry[]> =>
    withFreshRequest(page, async (reader) => {
      const response = await reader.get(`/api/maps/${mapId}/chat`);
      expect(response.status()).toBe(200);
      return ((await response.json()) as { entries: ChatEntry[] }).entries;
    });
  await expect.poll(async () => (await stored()).length, { timeout: 15_000 }).toBeGreaterThan(0);
  const entries = await stored();
  expect(entries).toHaveLength(1);
  const [turn] = entries;
  if (turn?.kind !== 'turn') throw new Error('the stored chat history holds no turn');
  expect(turn.status).toBe('completed');
  const { added, updated, deleted, moved } = turn.changes;
  expect(turn.assistantText.trim() !== '' || added + updated + deleted + moved > 0).toBe(true);
  process.stdout.write(
    `chat stored: ${JSON.stringify({ assistantText: turn.assistantText, changes: turn.changes })}\n`,
  );
  await expect(notice(page)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/ai-live-chat.png`, fullPage: true });
}

test('Live generation meets the latency and depth targets', async ({ page }) => {
  if (test.info().retry > 0 || test.info().repeatEachIndex > 0)
    throw new Error(
      'one test + one generation + one 展开 + one import + one chat turn per run (0039 as amended by 0049 and 0057): no retries or --repeat-each',
    );
  // 60 s for the generation, 115 s for Grow, 300 s for Import, 180 s for Chat, and 45 s for the
  // second map, the chat history reads and cleanup.
  test.setTimeout(700_000);
  const provider = process.env.AI_PROVIDER ?? 'unset';
  const rehearsal = provider === 'mock' ? ' (rehearsal, not real-key evidence)' : '';
  process.stdout.write(
    `provider: ${provider} model: ${process.env.AI_MODEL ?? 'unset'}${rehearsal}\n`,
  );
  const collector = collectExpectedResponses(page, []);
  // Billing invariant: each AI step is exactly one request, whatever model turns and server retry
  // happen inside it.
  const aiRequests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && path.startsWith('/api/ai/')) aiRequests.push(path);
  });
  await page.goto('/');
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(nodes(page)).toHaveText(['新导图']);
  const id = new URL(page.url()).pathname.slice('/maps/'.length);

  await page.getByRole('textbox', { name: '主题' }).fill(TOPIC);
  const start = Date.now();
  await page.getByRole('button', { name: '生成', exact: true }).click();
  const firstNode = await timed(
    page,
    'first-node',
    start,
    "document.querySelectorAll('.react-flow__node').length > 1",
    GENERATION_BUDGET_MS,
  );
  const complete = await timed(page, 'complete', start, SESSION_ENDED, GENERATION_BUDGET_MS);

  // Autosave is suppressed while the generate group is open and fires about 500 ms after it
  // closes, so a wait registered now sees the completed map.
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

  await page.screenshot({ path: `${EVIDENCE}/ai-live-complete.png`, fullPage: true });
  await expect(notice(page)).toHaveCount(0);
  expect(firstNode).toBeLessThan(FIRST_NODE_MS);
  expect(complete).toBeLessThan(COMPLETE_MS);
  expect(maxDepth(root)).toBe(DEPTH);
  expect(await collector.noise()).toEqual([]);

  const target = root.children[0];
  if (target === undefined || target.id.trim() === '')
    throw new Error('the saved map has no persisted first first-level target id');
  const targetId = target.id;
  const oldChildIds = target.children.map((child) => child.id);
  await expand(page, id, targetId, oldChildIds);
  expect(await collector.noise()).toEqual([]);

  await waitForSaved(page);
  await importAndChat(page);
  expect(aiRequests).toEqual([
    '/api/ai/generate',
    '/api/ai/grow',
    '/api/ai/import',
    '/api/ai/chat',
  ]);
  expect(await collector.noise()).toEqual([]);
});
