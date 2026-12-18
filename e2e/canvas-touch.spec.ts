import * as fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { MindMap, MindNode, Position } from '../src/contexts/map/domain/types';
import { position } from './support/canvas-geometry';
import { boxOf, nodeAt } from './support/context-menu';
import { region, select, selectedIds } from './support/drawer';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { viewportOf } from './support/viewport';

// Task 10.4 (design D13; spec responsive-viewing "The canvas pans and zooms by touch"; spec
// canvas-editing "Selection"; fixture #703 Revision 1). At 390 x 844 with touch input, a one-finger
// drag on blank canvas pans, a pinch zooms within the canvas-layout limits, and a touch drag never
// draws a rubber band. Touches are raw CDP touch events, as e2e/group-drag.spec.ts sends them.
// Every test rejects any console error, warning or page error.

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });
const PHONE = { width: 390, height: 844 };
// canvas-layout "Canvas pans and zooms"; e2e/map-editor.spec.ts pins the same clamp by wheel.
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
// Layout boxes and d3-zoom translations are fractional; one pixel absorbs the rounding.
const TOLERANCE = 1;
const STEPS = 10;

// A chain of three nodes on one row, so one diagonal drag can pass over all three.
const C: MindNode = { id: 'c', text: '第三个节点', children: [] };
const B: MindNode = { id: 'b', text: '第二个节点', children: [C] };
const A: MindNode = { id: 'a', text: '第一个节点', children: [B] };
const IDS = ['a', 'b', 'c'];

function mapOf(id: string): MindMap {
  return {
    id,
    title: '触摸平移',
    createdAt: '2026-12-18T09:00:00.000Z',
    updatedAt: '2026-12-18T10:00:00.000Z',
    roots: [A],
  };
}

// Opens the map and waits until the initial fit has settled: two equal reads in a row.
async function open(page: Page, id: string) {
  await seedRecords(page, [envelopeOf(mapOf(id))]);
  await page.goto(`/maps/${id}`);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  for (const node of IDS) await expect(nodeAt(page, node)).toBeVisible();
  let previous = '';
  await expect
    .poll(async () => {
      const current = JSON.stringify(await viewportOf(page));
      const settled = current === previous;
      previous = current;
      return settled;
    })
    .toBe(true);
  return viewportOf(page);
}

async function expectBlankPane(page: Page, points: readonly Position[]): Promise<void> {
  for (const point of points)
    expect(
      await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('react-flow__pane'),
        point,
      ),
    ).toBe(true);
}

// One gesture of one or more fingers: each finger moves in a straight line from its start to its
// end in STEPS moves, and `during` runs after every move, before the fingers lift.
async function gesture(
  page: Page,
  fingers: readonly { from: Position; to: Position }[],
  during?: () => Promise<void>,
): Promise<void> {
  const client = await page.context().newCDPSession(page);
  const at = (step: number) =>
    fingers.map(({ from, to }, index) => ({
      id: index + 1,
      x: Math.round(from.x + ((to.x - from.x) * step) / STEPS),
      y: Math.round(from.y + ((to.y - from.y) * step) / STEPS),
    }));
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let step = 1; step <= STEPS; step += 1) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step) });
    if (during !== undefined) await during();
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

// The rubber band the canvas draws, and React Flow's own selection rectangle.
const bands = (page: Page) =>
  page.locator(
    '[role="region"][aria-label="思维导图画布"] > [aria-hidden="true"], .react-flow__selection',
  );

test.describe('canvas touch at 390 px', () => {
  test.use({ hasTouch: true });
  let quietEnd: () => Promise<void>;
  test.beforeEach(async ({ page }) => {
    const collector = collectExpectedResponses(page, []);
    quietEnd = async () => {
      expect(await collector.noise()).toEqual([]);
    };
    await page.setViewportSize(PHONE);
  });

  test('Touch pan', async ({ page }) => {
    await open(page, 'touch-pan');
    await select(page, 'b');
    const canvas = await boxOf(region(page));
    const from = { x: Math.round(canvas.x + 40), y: Math.round(canvas.y + canvas.height - 200) };
    const to = { x: from.x + 100, y: from.y };
    await expectBlankPane(page, [from]);
    const before = await viewportOf(page);
    const positions = await Promise.all(IDS.map((id) => position(page, id)));

    await gesture(page, [{ from, to }]);

    const after = await viewportOf(page);
    expect(Math.abs(after.x - before.x - 100)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(TOLERANCE);
    expect(after.zoom).toBe(before.zoom);
    expect(await Promise.all(IDS.map((id) => position(page, id)))).toStrictEqual(positions);
    expect(await selectedIds(page)).toEqual(['b']);
    await page.screenshot({ path: `${EVIDENCE}/703-touch-pan.png` });
    await quietEnd();
  });

  test('Pinch zoom', async ({ page }) => {
    const s0 = (await open(page, 'touch-pinch')).zoom;
    // The initial fit caps the zoom at 1, so there is room to zoom in.
    expect(s0).toBeLessThan(MAX_ZOOM);
    const canvas = await boxOf(region(page));
    const x = Math.round(canvas.x + canvas.width / 2);
    const y = Math.round(canvas.y + canvas.height - 200);
    // Each finger moves between a point near the centre and one far from it.
    const left = { near: { x: x - 30, y }, far: { x: x - 110, y } };
    const right = { near: { x: x + 30, y }, far: { x: x + 110, y } };

    await expectBlankPane(page, [left.near, right.near]);
    await gesture(page, [
      { from: left.near, to: left.far },
      { from: right.near, to: right.far },
    ]);
    const s1 = (await viewportOf(page)).zoom;
    await page.screenshot({ path: `${EVIDENCE}/703-touch-pinch-out.png` });
    await expectBlankPane(page, [left.far, right.far]);
    await gesture(page, [
      { from: left.far, to: left.near },
      { from: right.far, to: right.near },
    ]);
    const s2 = (await viewportOf(page)).zoom;

    expect(s1).toBeGreaterThan(s0);
    expect(s2).toBeLessThan(s1);
    for (const scale of [s1, s2]) {
      expect(scale).toBeGreaterThanOrEqual(MIN_ZOOM);
      expect(scale).toBeLessThanOrEqual(MAX_ZOOM);
    }
    await page.screenshot({ path: `${EVIDENCE}/703-touch-pinch-in.png` });
    await quietEnd();
  });

  test('Touch drag does not rubber-band select', async ({ page }) => {
    await open(page, 'touch-band');
    const boxes = await Promise.all(IDS.map((id) => boxOf(nodeAt(page, id))));
    const left = Math.min(...boxes.map((box) => box.x));
    const top = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const bottom = Math.max(...boxes.map((box) => box.y + box.height));
    // A mouse drag between these corners would enclose all three nodes.
    const from = { x: Math.floor(left - 12), y: Math.floor(top - 4) };
    const to = { x: Math.ceil(right + 12), y: Math.ceil(bottom + 4) };
    await expectBlankPane(page, [from]);
    // The straight path, sampled every pixel of x, enters each node's box before the drag.
    for (const box of boxes) {
      const crosses = Array.from({ length: to.x - from.x + 1 }, (_, offset) => {
        const px = from.x + offset;
        const py = from.y + ((to.y - from.y) * offset) / (to.x - from.x);
        return px > box.x && px < box.x + box.width && py > box.y && py < box.y + box.height;
      }).some(Boolean);
      expect(crosses).toBe(true);
    }
    const positions = await Promise.all(IDS.map((id) => position(page, id)));
    expect(await selectedIds(page)).toEqual([]);

    await gesture(page, [{ from, to }], async () => {
      expect(await bands(page).count()).toBe(0);
    });

    expect(await selectedIds(page)).toEqual([]);
    expect(await Promise.all(IDS.map((id) => position(page, id)))).toStrictEqual(positions);
    await page.screenshot({ path: `${EVIDENCE}/703-touch-drag-across-nodes.png` });
    await quietEnd();
  });
});
