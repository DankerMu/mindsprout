import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { collectExpectedResponses } from './support/expected-responses';
import { waitForSaved } from './support/save-status';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { seedTheme } from './support/theme';

// Task 6.4 (design D9, spec editor-chrome): the header's controls keep their place across a
// generation, a 200-character title stays on one line, and evidence in both themes. The mock
// stream is 5 ops at 150 ms (scripts/e2e-server.mjs), so every "during" fact is read in one
// animation frame; the baseline and "after" reads are taken while no session runs.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const LONG_TITLE = '一二三四五六七八九十'.repeat(20);
const SHORT_TITLE = '短标题';
const TOPIC = '学习 TypeScript';
const COMPLETE = 17;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
type Rects = Record<
  | 'back'
  | 'title'
  | 'saveStatus'
  | 'aiStatus'
  | 'export'
  | 'versions'
  | 'view'
  | 'chat'
  | 'menu'
  | 'header',
  Rect
>;
interface Sample {
  rects: Rects;
  statusText: boolean;
  stop: boolean;
  aiStatusFits: boolean;
  firstOp: boolean;
}

const nodes = (page: Page) => page.locator('.react-flow__node');
const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
const header = (page: Page) => page.getByTestId('map-editor-ready').getByRole('banner');

// Resolves in the first animation frame where a session is running (`generating`) or not, and
// returns every header box and the AI status facts from that same frame. While generating, it
// waits for op 1 (`要点 4` rendered), so the sample is taken mid-stream with the title replaced.
async function sample(page: Page, generating: boolean): Promise<Sample> {
  const handle = await page.waitForFunction(
    (running): Sample | false => {
      const root = document.querySelector('[data-testid="map-editor-ready"] header');
      if (root === null) return false;
      const byText = (selector: string, text: string) =>
        [...root.querySelectorAll(selector)].find((element) => element.textContent === text);
      const stopButton = byText('button', '停止生成');
      const firstOp = document.querySelector('.react-flow__node [aria-label="要点 4"]') !== null;
      if (running !== (stopButton !== undefined && firstOp)) return false;
      const required = (element: Element | null | undefined): Element => {
        if (element === null || element === undefined) throw new Error('missing header element');
        return element;
      };
      const box = (element: Element | null | undefined) => {
        const { x, y, width, height } = required(element).getBoundingClientRect();
        return { x, y, width, height };
      };
      const shown = (element: Element | undefined) =>
        element !== undefined && element.getBoundingClientRect().width > 0;
      const aiStatus = required(root.querySelector('[data-testid="ai-status"]'));
      return {
        rects: {
          back: box(root.querySelector('a[href="/"]')),
          title: box(root.querySelector('[data-testid="editor-title"]')),
          saveStatus: box(root.querySelector('[data-testid="save-status"]')),
          aiStatus: box(aiStatus),
          export: box(byText('button', '导出')),
          versions: box(byText('button', '版本')),
          view: box(byText('button', '视图与操作')),
          chat: box(byText('button', '对话')),
          menu: box(root.querySelector('[data-testid="session-username"]')?.parentElement),
          header: box(root),
        },
        statusText: shown(byText('[data-testid="ai-status"] span', 'AI 正在生成…')),
        stop: shown(stopButton),
        aiStatusFits: aiStatus.scrollWidth <= aiStatus.clientWidth,
        firstOp,
      };
    },
    generating,
    { polling: 'raf' },
  );
  const value = await handle.jsonValue();
  if (value === false) throw new Error('waitForFunction resolved without a sample');
  return value;
}

async function openNewMap(page: Page, narrow = false): Promise<void> {
  await page.goto('/');
  await expect(page.getByText('还没有导图')).toBeVisible();
  await page.getByRole('button', { name: '新建导图' }).click();
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(nodes(page)).toHaveText(['新导图']);
  await expect(page.getByTestId('session-username')).toBeAttached();
  if (!narrow) await expect(page.getByTestId('session-username')).toBeVisible();
}

async function submit(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: '主题' }).fill(TOPIC);
  await page.getByRole('button', { name: '生成', exact: true }).click();
}

function seededMap(id: string, title: string) {
  return {
    id,
    title,
    createdAt: '2026-11-05T10:00:00.000Z',
    updatedAt: '2026-11-05T10:00:00.000Z',
    roots: [{ id: `${id}-root`, text: '根节点', children: [] }],
  };
}

async function openSeeded(page: Page, id: string, title: string): Promise<void> {
  await page.goto(`/maps/${id}`);
  await expect(page.getByTestId('editor-title')).toHaveText(title);
  await expect(page.getByTestId('session-username')).toBeVisible();
}

interface TitleFacts {
  titleHeight: number;
  headerHeight: number;
  truncated: boolean;
  textOverflow: string;
  whiteSpace: string;
  headerFits: boolean;
  pageFits: boolean;
}

function titleFacts(page: Page): Promise<TitleFacts> {
  return page.getByTestId('editor-title').evaluate((title) => {
    const banner = title.parentElement;
    if (banner === null) throw new Error('the title has no header');
    const style = getComputedStyle(title);
    return {
      titleHeight: title.getBoundingClientRect().height,
      headerHeight: banner.getBoundingClientRect().height,
      truncated: title.scrollWidth > title.clientWidth,
      textOverflow: style.textOverflow,
      whiteSpace: style.whiteSpace,
      headerFits: banner.scrollWidth <= banner.clientWidth,
      pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    };
  });
}

test.describe('editor-header', () => {
  let noise: () => Promise<string[]>;
  test.beforeEach(({ page }) => {
    const collector = collectExpectedResponses(page, []);
    noise = () => collector.noise();
  });
  test.afterEach(async () => {
    expect(await noise()).toEqual([]);
  });

  for (const width of [390, 640, 1280]) {
    test(`saved layout choices work by keyboard without AI at ${String(width)} px`, async ({
      page,
    }) => {
      const narrow = width < 640;
      await page.setViewportSize({ width, height: 800 });
      await page.route('**/api/ai/status', (route) =>
        route.fulfill({ json: { available: false } }),
      );
      await openNewMap(page, narrow);
      await expect(page.getByText('AI 未配置', { exact: true })).toBeVisible();
      const trigger = header(page).getByRole('button', { name: narrow ? '更多' : '视图与操作' });
      const group = page.getByRole('group', { name: '布局' });
      const choices = group.getByRole('menuitemradio');
      if (narrow) {
        await expect(header(page).getByText('视图与操作')).toHaveCount(0);
      } else {
        const { rects } = await sample(page, false);
        const row = [
          rects.back,
          rects.title,
          rects.saveStatus,
          rects.aiStatus,
          rects.export,
          rects.versions,
          rects.view,
          rects.chat,
          rects.menu,
        ];
        for (const [index, box] of row.entries()) {
          expect(box.width).toBeGreaterThan(0);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
          const prev = row[index - 1];
          if (prev && box.y < prev.y + prev.height)
            expect(box.x).toBeGreaterThanOrEqual(prev.x + prev.width);
        }
        expect(rects.header.height).toBeLessThanOrEqual(width === 640 ? 81 : 49);
      }
      async function open(active: string) {
        await trigger.press('Enter');
        if (narrow) {
          await page.getByRole('menuitem', { name: '视图与操作' }).press('ArrowRight');
        }
        await expect(choices).toHaveText(['从左向右', '从上向下', '左右展开']);
        await expect(group.getByRole('menuitemradio', { checked: true })).toHaveText(active);
        await expect(group).toBeInViewport({ ratio: 1 });
      }
      await open('从左向右');
      await page.screenshot({ path: `${EVIDENCE}/1082-view-${String(width)}.png` });
      await page.keyboard.press('Escape');
      if (narrow) await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await open('从左向右');
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowDown');
      await expect(choices.nth(1)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(trigger).toBeFocused();
      await waitForSaved(page);
      await page.reload();
      await open('从上向下');
      await choices.last().click();
      await expect(trigger).toBeFocused();
      await waitForSaved(page);
      await open('左右展开');
      await choices.first().click();
      await expect(trigger).toBeFocused();
      await waitForSaved(page);
    });
  }

  test('pressing the disabled view control leaves an inline draft untouched', async ({ page }) => {
    await openNewMap(page);
    await nodes(page).first().dblclick();
    const draft = page.getByRole('textbox', { name: '节点标题' });
    await draft.fill('未提交的草稿');
    const view = header(page).getByRole('button', { name: '视图与操作' });
    await expect(view).toBeDisabled();
    await view.click({ force: true });
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue('未提交的草稿');
    await draft.press('Escape');
    await expect(view).toBeEnabled();
    await expect(nodes(page)).toHaveText(['新导图']);
  });

  test('controls keep their position when a generation starts and ends', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openNewMap(page);
    const before = await sample(page, false);
    expect(before.statusText).toBe(false);
    expect(before.stop).toBe(false);
    // At 1280 px even the trailing session menu shares the title's row.
    expect(before.rects.menu.y).toBeLessThan(before.rects.title.y + before.rects.title.height);

    await submit(page);
    const during = await sample(page, true);
    expect(during.firstOp).toBe(true);
    expect(during.statusText).toBe(true);
    expect(during.stop).toBe(true);
    expect(during.aiStatusFits).toBe(true);
    expect(during.rects).toStrictEqual(before.rects);

    await expect(nodes(page)).toHaveCount(COMPLETE);
    await expect(page.getByTestId('editor-title')).toHaveText(TOPIC);
    const after = await sample(page, false);
    expect(after.statusText).toBe(false);
    expect(after.stop).toBe(false);
    await expect(header(page).getByText('AI 正在生成…', { exact: true })).toHaveCount(0);
    await expect(stop(page)).toHaveCount(0);
    expect(after.rects).toStrictEqual(before.rects);
  });

  test('a 200-character title stays on one line at 1280 px and 640 px', async ({ page }) => {
    await seedRecords(page, [
      envelopeOf(seededMap('header-long', LONG_TITLE)),
      envelopeOf(seededMap('header-short', SHORT_TITLE)),
    ]);
    const heights: Record<string, number> = {};
    for (const width of [1280, 640]) {
      await page.setViewportSize({ width, height: 800 });
      await openSeeded(page, 'header-short', SHORT_TITLE);
      const short = await titleFacts(page);
      await openSeeded(page, 'header-long', LONG_TITLE);
      await expect(header(page).getByRole('heading', { name: LONG_TITLE, exact: true })).toHaveText(
        LONG_TITLE,
      );
      const long = await titleFacts(page);
      expect(long.titleHeight).toBe(short.titleHeight);
      expect(long.truncated).toBe(true);
      expect(long.textOverflow).toBe('ellipsis');
      expect(long.whiteSpace).toBe('nowrap');
      expect(long.headerFits).toBe(true);
      expect(long.pageFits).toBe(true);
      // Revision 3: at 640 px the session menu's own wrapping is 4.2/10.2; it is measured, not
      // asserted. At 1280 px the long title leaves the header as tall as the short one.
      if (width === 1280) expect(long.headerHeight).toBe(short.headerHeight);
      heights[String(width)] = long.headerHeight;
    }
    // Revision 3 asks for the two heights to be reported, not asserted equal.
    fs.writeFileSync(`${EVIDENCE}/678-header-heights.json`, JSON.stringify(heights));
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`widening the tablet header keeps the title visible (${theme})`, async ({ page }) => {
      const title = '图书馆阅读计划';
      const id = 'tablet-header';
      await seedTheme(page, theme);
      await page.setViewportSize({ width: 767, height: 800 });
      await seedRecords(page, [envelopeOf(seededMap(id, title))]);
      await openSeeded(page, id, title);
      await expect(page.locator('html')).toHaveClass(theme);

      async function measure(width: number) {
        await page.setViewportSize({ width, height: 800 });
        const { rects } = await sample(page, false);
        const facts = await titleFacts(page);
        expect(rects.header.width).toBe(width);
        expect(facts.headerFits && facts.pageFits).toBe(true);
        // The title shares a row with the same controls at both widths.
        const { back, title, saveStatus, aiStatus, versions, chat, menu } = rects;
        const row = [back, title, saveStatus, aiStatus, rects.export, versions, rects.view, chat];
        for (const box of row) {
          expect(box.width).toBeGreaterThan(0);
          expect(Math.abs(box.y + box.height / 2 - title.y - title.height / 2)).toBeLessThan(2);
        }
        expect(menu.y).toBeGreaterThanOrEqual(chat.y + chat.height);
        await page.screenshot({ path: `${EVIDENCE}/966-header-${String(width)}-${theme}.png` });
        return { rects, truncated: facts.truncated };
      }

      const before = await measure(767);
      const after = await measure(768);
      fs.writeFileSync(`${EVIDENCE}/966-header-${theme}.json`, JSON.stringify({ before, after }));
      expect(before.truncated).toBe(false);
      expect(after.rects.title.width).toBeGreaterThanOrEqual(before.rects.title.width);
      expect(after.truncated).toBe(false);

      await nodes(page).first().click();
      await header(page).getByRole('button', { name: '对话', exact: true }).click();
      for (const width of [768, 640]) {
        await page.setViewportSize({ width, height: 800 });
        for (const name of ['备注', '对话']) {
          await expect(page.getByRole('complementary', { name })).toBeVisible();
        }
      }
    });

    test(`evidence: idle with a long title and generating (${theme})`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await seedTheme(page, theme);
      // The generate request is held until the screenshot is taken: the session runs from the
      // submit, so the header shows its AI status without racing the 600 ms mock stream.
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/api/ai/generate', async (route) => {
        await held;
        await route.continue();
      });
      await openNewMap(page);
      await expect(page.locator('html')).toHaveClass(theme);
      await submit(page);
      await expect(header(page).getByText('AI 正在生成…', { exact: true })).toBeVisible();
      await expect(stop(page)).toBeVisible();
      await page.screenshot({ path: `${EVIDENCE}/678-header-generating-${theme}.png` });
      release();
      await expect(nodes(page)).toHaveCount(COMPLETE);
      await expect(stop(page)).toHaveCount(0);

      await seedRecords(page, [envelopeOf(seededMap(`header-evidence-${theme}`, LONG_TITLE))]);
      await waitForSaved(page);
      await openSeeded(page, `header-evidence-${theme}`, LONG_TITLE);
      await page.screenshot({ path: `${EVIDENCE}/678-header-${theme}.png` });
    });
  }
});
