import { expect, type Page } from '@playwright/test';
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

interface TreeNode {
  readonly children: readonly TreeNode[];
}

const nodes = (page: Page) => page.locator('.react-flow__node');
const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
// The editor's NoticeToast: an alert with its dismiss button (Next's empty route announcer is an
// alert too, so the role alone would always match).
const notice = (page: Page) =>
  page.getByRole('alert').filter({ has: page.getByRole('button', { name: '关闭提示' }) });

// The primary root is depth 0; the persisted tree has no parent links, only nested children.
function maxDepth(node: TreeNode): number {
  return node.children.reduce((deepest, child) => Math.max(deepest, 1 + maxDepth(child)), 0);
}

test('Live generation meets the latency and depth targets', async ({ page }) => {
  const collector = collectExpectedResponses(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(nodes(page)).toHaveText(['新导图']);
  const id = new URL(page.url()).pathname.slice('/maps/'.length);

  await page.getByRole('textbox', { name: '主题' }).fill(TOPIC);
  const start = Date.now();
  await page.getByRole('button', { name: '生成', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.react-flow__node').length > 1,
    undefined,
    { polling: 'raf' },
  );
  const firstNode = Date.now() - start;
  process.stdout.write(`first-node: ${String(firstNode)} ms\n`);
  // Longer than the target, so a slow run is measured and reported rather than timed out.
  await expect(stop(page)).toHaveCount(0, { timeout: 20_000 });
  const complete = Date.now() - start;
  process.stdout.write(`complete: ${String(complete)} ms\n`);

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
