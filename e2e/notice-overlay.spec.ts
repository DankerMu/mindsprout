import * as fs from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import {
  editorNotice,
  NOTICE_LEVELS,
  NOTICE_MAPS,
  NOTICE_TEXT,
  NOTICE_TOKEN,
  openNoticeMap,
  raiseNotice,
} from './fixtures/notice-levels';
import { nodeAt } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { test } from './support/session';
import { declaredColor, seedTheme } from './support/theme';

// #680 (task 6.7, design D11): the notice is an overlay on the shared alert. What jsdom cannot
// show: nothing moves when it comes and goes, each level paints its token in both themes, it sits
// below the header and the topic form, and the canvas toolbar and the note panel stay operable
// beside it, even with the chat panel narrowing the canvas.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const SESSION_EXPIRED = '登录已过期，请在新标签页重新登录后继续编辑';

const notePanel = (page: Page) => page.getByRole('complementary', { name: '备注', exact: true });
const boxes = (locators: readonly Locator[]) =>
  Promise.all(locators.map((locator) => locator.boundingBox()));

// The alert against the canvas toolbar and the note panel, read in one frame. Its text keeps a
// readable width, every control stays inside its box and it stays short, so overflow can never
// pass for clearance; neither the alert nor any of its parts overlaps the toolbar, and a hit test
// at the centre of the note field and of each toolbar button lands in the field or the toolbar,
// not the notice (a disabled button takes no pointer events, so its hit is the toolbar). Where the
// canvas column is too narrow for the note panel beside the alert, only the toolbar is asserted
// and the note panel's overlap is recorded as an annotation.
async function expectBesideControls(page: Page, notePanelClear: boolean): Promise<void> {
  const facts = await page.evaluate(() => {
    const alert = document.querySelector('[role="alert"][data-level]');
    const text = alert?.querySelector('[data-slot="alert-description"]');
    const panel = document.querySelector('aside[aria-label="备注"]');
    const field = panel?.querySelector('textarea');
    const toolbar = [...document.querySelectorAll('.react-flow__panel.top.right button')];
    if (!alert || !text || !panel || !field)
      throw new Error('the alert or the note panel is missing');
    const box = alert.getBoundingClientRect();
    const parts = [alert, ...alert.querySelectorAll('*')].map((part) =>
      part.getBoundingClientRect(),
    );
    const meets = (a: DOMRect, b: DOMRect) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const overlaps = (element: Element) =>
      parts.some((part) => meets(part, element.getBoundingClientRect()));
    const reached = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return hit !== null && (element.closest('.react-flow__panel') ?? element).contains(hit);
    };
    return {
      toolbarButtons: toolbar.length,
      alert: {
        textWidth: text.getBoundingClientRect().width,
        height: box.height,
        partsInside: parts.every(
          (part) =>
            part.left >= box.left &&
            part.right <= box.right &&
            part.top >= box.top &&
            part.bottom <= box.bottom,
        ),
      },
      toolbar: { overlaps: toolbar.some(overlaps), reached: toolbar.every(reached) },
      notePanel: { overlaps: overlaps(panel), reached: reached(field) },
    };
  });
  expect(facts.toolbarButtons).toBeGreaterThanOrEqual(3);
  expect(facts.alert.textWidth).toBeGreaterThanOrEqual(160);
  expect(facts.alert.height).toBeLessThan(120);
  expect(facts.alert.partsInside).toBe(true);
  expect(facts.toolbar).toStrictEqual({ overlaps: false, reached: true });
  if (notePanelClear) expect(facts.notePanel).toStrictEqual({ overlaps: false, reached: true });
  else
    test
      .info()
      .annotations.push({ type: 'note panel', description: JSON.stringify(facts.notePanel) });
}

// Canvas column widths: 920, 664 and 800 px with the panels the notice must stay clear of; at
// 768 and 640 px with the chat open the column is 408 and 320 px, where the notice drops below
// the toolbar row and only the toolbar is required to stay clear.
const LAYOUTS = [
  { width: 1280, height: 800, chat: true, notePanelClear: true },
  { width: 1024, height: 768, chat: true, notePanelClear: true },
  { width: 800, height: 800, chat: false, notePanelClear: true },
  { width: 768, height: 800, chat: true, notePanelClear: false },
  { width: 640, height: 800, chat: true, notePanelClear: false },
] as const;

test.describe('notice-overlay', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test('keeps the header, canvas, note panel and nodes in place as a notice appears and goes', async ({
    page,
  }) => {
    const expected = collectExpectedResponses(page, []);
    await openNoticeMap(page, 'warning');
    await nodeAt(page, 'root').click();
    await expect(notePanel(page)).toBeVisible();
    const watched = [
      page.getByRole('banner'),
      page.getByRole('region', { name: '思维导图画布' }),
      notePanel(page),
      ...['root', 'a', 'b', 'c'].map((id) => nodeAt(page, id)),
    ];
    const before = await boxes(watched);
    expect(before.every((box) => box !== null)).toBe(true);

    await page.keyboard.press('Delete');
    await expect(editorNotice(page)).toBeVisible();
    expect(await boxes(watched)).toStrictEqual(before);
    await expect(editorNotice(page)).toHaveAttribute('data-level', 'warning');

    await editorNotice(page).getByRole('button', { name: '关闭提示' }).click();
    await expect(editorNotice(page)).toHaveCount(0);
    expect(await boxes(watched)).toStrictEqual(before);
    expect(await expected.noise()).toEqual([]);
  });

  for (const theme of ['light', 'dark'] as const) {
    for (const level of NOTICE_LEVELS) {
      test(`paints the ${level} notice in its token below the editor chrome (${theme})`, async ({
        page,
      }) => {
        const expected = collectExpectedResponses(page, []);
        await seedTheme(page, theme);
        await openNoticeMap(page, level);
        await expect(page.locator('html')).toHaveClass(theme);
        await raiseNotice(page, level);

        const alert = editorNotice(page);
        const token = declaredColor(theme, NOTICE_TOKEN[level]);
        await expect(alert).toHaveCSS('color', token);
        await expect(alert).toHaveCSS('border-top-color', token);
        await expect(alert).toHaveCSS('background-color', declaredColor(theme, 'background'));
        await expect(alert.getByText(NOTICE_TEXT[level], { exact: true })).toHaveCSS(
          'color',
          token,
        );
        // The failed Generate keeps the topic form up: the notice still sits below it.
        const form = page.getByRole('form', { name: '生成导图', exact: true });
        await expect(form).toHaveCount(level === 'error' ? 1 : 0);
        const chrome = await boxes([
          page.getByRole('banner'),
          ...(level === 'error' ? [form] : []),
        ]);
        const box = await alert.boundingBox();
        for (const above of chrome) {
          expect(box?.y).toBeGreaterThanOrEqual((above?.y ?? Infinity) + (above?.height ?? 0));
        }
        await page.screenshot({
          path: `${EVIDENCE}/680-notice-${level}-${theme}.png`,
          animations: 'disabled',
        });
        expect(await expected.noise()).toEqual([]);
      });
    }
  }

  for (const { width, height, chat, notePanelClear } of LAYOUTS) {
    const layout = `${String(width)}-${chat ? 'chat' : 'no-chat'}`;
    test(`leaves the canvas toolbar and the note panel operable beside a notice (${layout})`, async ({
      page,
    }) => {
      const path = `/api/maps/${NOTICE_MAPS.warning.id}`;
      const expected = collectExpectedResponses(page, [{ url: path, status: 401 }]);
      await page.setViewportSize({ width, height });
      await openNoticeMap(page, 'warning');
      if (chat) {
        await page.getByRole('button', { name: '对话', exact: true }).click();
        await expect(page.getByRole('complementary', { name: '对话', exact: true })).toBeVisible();
      }
      await raiseNotice(page, 'warning');
      await expect(notePanel(page)).toBeVisible();
      await expectBesideControls(page, notePanelClear);

      // The note edit saves into a refused session: its longer notice, with 重新登录, replaces the
      // first one and still leaves the controls clear.
      await page.route(path, (route) =>
        route.request().method() === 'PUT' ? route.fulfill({ status: 401 }) : route.fallback(),
      );
      const field = notePanel(page).getByRole('textbox');
      await field.click();
      await field.fill('提示时仍可编辑');
      await page.getByRole('button', { name: '适应画布', exact: true }).click();
      const alert = editorNotice(page);
      await expect(alert.getByText(SESSION_EXPIRED, { exact: true })).toBeVisible();
      await expect(alert).toHaveAttribute('data-level', 'warning');
      await expect(alert.getByRole('link', { name: '重新登录', exact: true })).toBeVisible();
      await expectBesideControls(page, notePanelClear);
      await page.screenshot({ path: `${EVIDENCE}/680-notice-${layout}.png` });
      expect(await expected.noise()).toEqual([]);
    });
  }
});
