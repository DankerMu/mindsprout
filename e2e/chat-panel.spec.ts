import { expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';

// The docked chat panel's layout ("#583 triage" Revision 1 item 10): the panel opens to the right
// of the canvas, which narrows and keeps the note card, and a reload closes it. No message is
// sent; the streaming walks are 10.9. Role names are exact: 对话 is part of 清空对话.

const EVIDENCE = '.run/ui-evidence';
mkdirSync(EVIDENCE, { recursive: true });
// Layout boxes are fractional; one pixel absorbs sub-pixel rounding.
const TOLERANCE = 1;

const MAP = {
  id: 'chat-panel',
  title: '对话布局',
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  roots: [
    {
      id: 'r',
      text: '中心主题',
      children: [
        { id: 'a', text: '分支一', note: '分支一的备注', children: [] },
        { id: 'b', text: '分支二', children: [] },
      ],
    },
  ],
};

const toggle = (page: Page) => page.getByRole('button', { name: '对话', exact: true });
const canvas = (page: Page) => page.getByRole('region', { name: '思维导图画布', exact: true });
const panel = (page: Page) => page.getByRole('complementary', { name: '对话', exact: true });
const noteCard = (page: Page) => page.getByRole('complementary', { name: '备注', exact: true });

async function box(locator: Locator) {
  const measured = await locator.boundingBox();
  if (measured === null) throw new Error('expected a rendered element');
  return measured;
}

function historyRead(page: Page) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/maps/${MAP.id}/chat` &&
      response.request().method() === 'GET',
  );
}

test.describe('chat-panel', () => {
  test('chat-panel docked beside a note card', async ({ page }) => {
    const collector = collectExpectedResponses(page, []);
    await seedRecords(page, [envelopeOf(MAP)]);
    await page.goto(`/maps/${MAP.id}`);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
    const fullWidth = (await box(canvas(page))).width;

    await page.locator('.react-flow__node[data-id="a"]').click();
    await expect(noteCard(page)).toBeVisible();
    const read = historyRead(page);
    await toggle(page).click();
    expect((await read).status()).toBe(200);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('textbox', { name: '对话消息', exact: true })).toBeVisible();

    const narrowed = await box(canvas(page));
    const docked = await box(panel(page));
    const note = await box(noteCard(page));
    expect(Math.abs(narrowed.width + docked.width - fullWidth)).toBeLessThanOrEqual(TOLERANCE);
    expect(narrowed.x + narrowed.width).toBeLessThanOrEqual(docked.x + TOLERANCE);
    expect(note.x).toBeGreaterThanOrEqual(narrowed.x - TOLERANCE);
    expect(note.x + note.width).toBeLessThanOrEqual(narrowed.x + narrowed.width + TOLERANCE);
    expect(note.x + note.width).toBeLessThanOrEqual(docked.x + TOLERANCE);
    await page.screenshot({ path: `${EVIDENCE}/chat-panel.png`, fullPage: true });

    await toggle(page).click();
    await expect(panel(page)).toHaveCount(0);
    await expect
      .poll(async () => Math.abs((await box(canvas(page))).width - fullWidth))
      .toBeLessThanOrEqual(TOLERANCE);

    await toggle(page).click();
    await expect(panel(page)).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await collector.noise()).toEqual([]);
  });
});
