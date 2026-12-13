import * as fs from 'node:fs';
import { expect, type Locator } from '@playwright/test';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { seedTheme } from './support/theme';

// Evidence for #682 (task 6.6): the empty-map form on the shared input, text area and button in
// both themes. The rules of both modes are proved by topic-generation and text-import; this spec
// checks what jsdom cannot: the filled submit takes the primary token, `rows` (not the content)
// decides the 粘贴文本 height, the box resizes only vertically and stays within 480 px, and the bar
// sits above the canvas instead of covering it. Screenshots finish transitions first, so the submit
// is not caught mid-fade from its disabled opacity.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const MAP_ID = 'topic-form-theme';
const EMPTY_MAP = {
  id: MAP_ID,
  title: '新导图',
  createdAt: '2026-11-05T10:00:00.000Z',
  updatedAt: '2026-11-05T10:00:00.000Z',
  roots: [{ id: `${MAP_ID}-root`, text: '新导图', children: [] }],
};
const SIX_LINES = ['第一行', '第二行', '第三行', '第四行', '第五行', '第六行'].join('\n');

interface BarFacts {
  boxWidth: number;
  boxInBar: boolean;
  submitInBar: boolean;
  barAboveCanvas: boolean;
  submitBackground: string;
  primary: string;
}

// The bar's boxes and the submit's fill, read in one frame. The primary token is resolved by a
// probe element, so both colours come out of the same computed-style serialisation.
function barFacts(box: Locator): Promise<BarFacts> {
  return box.evaluate((element) => {
    const form = element.closest('form');
    const submit = form?.querySelector('button[type="submit"]');
    const canvas = document.querySelector('[role="region"][aria-label="思维导图画布"]');
    if (!form || !submit || !canvas)
      throw new Error('the form, its submit or the canvas is missing');
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--primary)';
    document.body.append(probe);
    const primary = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const bar = form.getBoundingClientRect();
    const inBar = (rect: DOMRect) =>
      rect.top >= bar.top && rect.bottom <= bar.bottom && rect.right <= bar.right;
    return {
      boxWidth: element.getBoundingClientRect().width,
      boxInBar: inBar(element.getBoundingClientRect()),
      submitInBar: inBar(submit.getBoundingClientRect()),
      barAboveCanvas: bar.bottom <= canvas.getBoundingClientRect().top,
      submitBackground: getComputedStyle(submit).backgroundColor,
      primary,
    };
  });
}

function expectBar(facts: BarFacts): void {
  expect(facts.boxWidth).toBeGreaterThan(0);
  expect(facts.boxWidth).toBeLessThanOrEqual(480);
  expect(facts.boxInBar).toBe(true);
  expect(facts.submitInBar).toBe(true);
  expect(facts.barAboveCanvas).toBe(true);
  expect(facts.submitBackground).toBe(facts.primary);
}

for (const theme of ['light', 'dark'] as const) {
  test(`topic-form: 主题 and 粘贴文本 on the shared controls (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const expected = collectExpectedResponses(page, []);
    await seedTheme(page, theme);
    await seedRecords(page, [envelopeOf(EMPTY_MAP)]);
    await page.goto(`/maps/${MAP_ID}`);
    await expect(page.locator('html')).toHaveClass(theme);
    const form = page.getByRole('form', { name: '生成导图', exact: true });
    await expect(form).toBeVisible();
    await expect(page.getByTestId('session-username')).toBeVisible();

    const topic = form.getByRole('textbox', { name: '主题', exact: true });
    await topic.fill('学习 TypeScript');
    await expect(form.getByRole('button', { name: '生成', exact: true })).toBeEnabled();
    expectBar(await barFacts(topic));
    await page.screenshot({
      path: `${EVIDENCE}/682-topic-form-${theme}.png`,
      animations: 'disabled',
    });

    await form.getByRole('radio', { name: '粘贴文本', exact: true }).check();
    const paste = form.getByRole('textbox', { name: '粘贴文本', exact: true });
    await paste.fill(SIX_LINES);
    await expect(form.getByRole('button', { name: '导入', exact: true })).toBeEnabled();
    expectBar(await barFacts(paste));
    const sizing = await paste.evaluate((element) => {
      const style = getComputedStyle(element);
      const content =
        element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      return { resize: style.resize, rows: content / parseFloat(style.lineHeight) };
    });
    expect(sizing.resize).toBe('vertical');
    expect(sizing.rows).toBeCloseTo(3, 1);
    await page.screenshot({
      path: `${EVIDENCE}/682-paste-form-${theme}.png`,
      animations: 'disabled',
    });
    expect(await expected.noise()).toEqual([]);
  });
}
