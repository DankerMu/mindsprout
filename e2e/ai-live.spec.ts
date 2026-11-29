import { errors, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { collectExpectedResponses } from './support/expected-responses';
import { test } from './support/session';

// The live acceptance run (decision 0039): only `pnpm e2e:live` collects this spec, and in that
// mode it is the only one collected (playwright.config.ts). One generation per run, no retries.
// With the owner's key it measures PRD §6 (first node < 6 s) and §8 (three layers < 10 s); a
// rehearsal with process AI_PROVIDER=mock exercises the same walk without any key.

const EVIDENCE = '.run/ui-evidence';
mkdirSync(EVIDENCE, { recursive: true });
const TOPIC = '学习 TypeScript';
const FIRST_NODE_MS = 6000;
const COMPLETE_MS = 10_000;
const DEPTH = 2;
// Both waits share one budget from submit, so a slow run still prints its timings before failing.
const BUDGET_MS = 45_000;

interface TreeNode {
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

// Samples `ready` on every animation frame, so the time is frame-accurate. A notice fails the run at
// once; running out of budget prints `>N ms (timed out)` first.
async function timed(page: Page, label: string, start: number, ready: string): Promise<number> {
  const noticed = `document.querySelector('[role="alert"] > button[aria-label="关闭提示"]')`;
  // Never 0: Playwright reads a zero timeout as no timeout.
  const timeout = Math.max(1, BUDGET_MS - (Date.now() - start));
  try {
    await page.waitForFunction(`(${ready}) || ${noticed} !== null`, undefined, {
      polling: 'raf',
      timeout,
    });
  } catch (error) {
    if (error instanceof errors.TimeoutError)
      process.stdout.write(`${label}: >${String(BUDGET_MS)} ms (timed out)\n`);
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

test('Live generation meets the latency and depth targets', async ({ page }) => {
  if (test.info().retry > 0 || test.info().repeatEachIndex > 0)
    throw new Error('one generation per run (decision 0039): no retries or --repeat-each');
  test.setTimeout(60_000);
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
  );
  const complete = await timed(
    page,
    'complete',
    start,
    "![...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '停止生成')",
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
});
