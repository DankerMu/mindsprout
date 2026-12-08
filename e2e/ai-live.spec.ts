import { errors, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { item, openFitted } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { test } from './support/session';

// The live acceptance run (decision 0039 as amended by proposed 0049): only `pnpm e2e:live`
// collects this spec, and in that mode it is the only one collected (playwright.config.ts). One
// test + one generation + one 展开 per run; no retries or --repeat-each. With the owner's key it
// measures PRD §6 (first node < 8 s) and §8 (three layers < 15 s); a rehearsal with process
// AI_PROVIDER=mock exercises the same walk without any key.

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
  const noticed = `document.querySelector('[role="alert"] > button[aria-label="关闭提示"]')`;
  // Never 0: Playwright reads a zero timeout as no timeout.
  const timeout = Math.max(1, budgetMs - (Date.now() - start));
  try {
    await page.waitForFunction(`(${ready}) || ${noticed} !== null`, undefined, {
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

async function withinGrowBudget<T>(pending: Promise<T>, start: number, label: string): Promise<T> {
  const remaining = Math.max(1, GROW_BUDGET_MS - (Date.now() - start));
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(
          `${label} deadline exceeded after ${String(Date.now() - start)} ms (budget ${String(GROW_BUDGET_MS)} ms)`,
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
  await timed(
    page,
    'expand',
    growStart,
    "![...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '停止生成')",
    GROW_BUDGET_MS,
  );

  const savedGrow = await growSaved;
  expect(savedGrow.ok()).toBe(true);
  await withinGrowBudget(savedGrow.finished(), growStart, 'Grow save body');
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

test('Live generation meets the latency and depth targets', async ({ page }) => {
  if (test.info().retry > 0 || test.info().repeatEachIndex > 0)
    throw new Error(
      'one test + one generation + one 展开 per run (0039 as amended by proposed 0049): no retries or --repeat-each',
    );
  // Keep the original 60 s generation allowance, then allow 115 s for Grow and 5 s for cleanup.
  test.setTimeout(180_000);
  const provider = process.env.AI_PROVIDER ?? 'unset';
  const rehearsal = provider === 'mock' ? ' (rehearsal, not real-key evidence)' : '';
  process.stdout.write(
    `provider: ${provider} model: ${process.env.AI_MODEL ?? 'unset'}${rehearsal}\n`,
  );
  const collector = collectExpectedResponses(page, []);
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
  const complete = await timed(
    page,
    'complete',
    start,
    "![...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '停止生成')",
    GENERATION_BUDGET_MS,
  );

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
});
