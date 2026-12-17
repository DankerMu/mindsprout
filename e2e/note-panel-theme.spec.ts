import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { MindMap } from '../src/contexts/map/domain/types';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { declaredColor, seedTheme } from './support/theme';

// Evidence for #693 (task 7.10, design D7): the note panel on the shared label and text area in
// both themes. Behaviour is proved by NotePanel.test.tsx and the note flows of context-menu,
// m1-acceptance, context-menu-focus and collapse-control; this spec checks what only the restyle
// sets. The panel keeps its docked geometry, which the notice overlay and the chat panel rely on,
// and its height for the same note.
const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
// Measured on main (7699e3a, CSS Module panel) at the default 1280 × 720 viewport with NOTE below:
// 12 px padding and 1 px border on each side, a 21 px label line, an 8 px gap and the 160 px
// textarea floor.
const MAIN_PANEL_HEIGHT = 215;
const NOTE = '读书笔记的第一行\n第二行：保留原样';
const MAP: MindMap = {
  id: 'note-panel-theme',
  title: '备注面板主题',
  createdAt: '2026-12-17T09:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
  roots: [
    {
      id: 'r',
      text: '中心主题',
      children: [{ id: 'noted', text: '有备注的节点', note: NOTE, children: [] }],
    },
  ],
};

// The panel's box against its offset parent, the canvas column, and the text metrics of its
// label and field.
async function panelFacts(page: Page) {
  return page.locator('aside[aria-label="备注"]').evaluate((panel: HTMLElement) => {
    const column = panel.offsetParent;
    const label = panel.querySelector('label');
    const field = panel.querySelector('textarea');
    if (!(column instanceof HTMLElement) || !label || !field)
      throw new Error('the note panel is incomplete');
    const text = (element: Element) => {
      const style = getComputedStyle(element);
      return {
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
        fontWeight: style.fontWeight,
      };
    };
    return {
      top: panel.offsetTop,
      right: column.clientWidth - panel.offsetLeft - panel.offsetWidth,
      width: panel.offsetWidth,
      height: panel.offsetHeight,
      label: text(label),
      field: { ...text(field), minHeight: getComputedStyle(field).minHeight },
    };
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`note panel on the shared label and text area (${theme})`, async ({ page }) => {
    const expected = collectExpectedResponses(page, []);
    await seedTheme(page, theme);
    await seedRecords(page, [envelopeOf(MAP)]);
    await page.goto(`/maps/${MAP.id}`);
    await expect(page.locator('html')).toHaveClass(theme);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await page.locator('.react-flow__node[data-id="noted"]').click();

    const panel = page.getByRole('complementary', { name: '备注', exact: true });
    const field = panel.getByRole('textbox', { name: '节点备注' });
    await expect(field).toHaveValue(NOTE);
    await page.screenshot({
      path: `${EVIDENCE}/693-note-panel-${theme}.png`,
      animations: 'disabled',
    });

    // Soft, so one run reports every look check and still records the sizes.
    await expect.soft(panel).toHaveCSS('background-color', declaredColor(theme, 'background'));
    await expect.soft(panel).toHaveCSS('border-top-color', declaredColor(theme, 'border'));
    await expect
      .soft(panel.locator('label'))
      .toHaveCSS('color', declaredColor(theme, 'foreground'));
    await expect.soft(field).toHaveAttribute('data-slot', 'textarea');

    const facts = await panelFacts(page);
    fs.writeFileSync(`${EVIDENCE}/693-note-panel-${theme}.json`, JSON.stringify(facts, null, 2));
    expect(facts).toStrictEqual({
      top: 64,
      right: 16,
      width: 280,
      height: MAIN_PANEL_HEIGHT,
      label: { fontSize: '14px', lineHeight: '21px', fontWeight: '400' },
      field: { fontSize: '14px', lineHeight: '21px', fontWeight: '400', minHeight: '160px' },
    });
    expect(await expected.noise()).toEqual([]);
  });
}
