import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page, type Request } from '@playwright/test';
import type { MindMap } from '../src/contexts/map/domain/types';
import { A, nodeAt, redo, undo } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { entry, more } from './support/overflow-menu';
import * as save from './support/save-status';
import { envelopeOf, readRecord, seedRecords } from './support/seed';
import { test } from './support/session';
import { declaredColor, prepareDevIndicatorFont, seedTheme } from './support/theme';
import { viewportOf } from './support/viewport';

const book = { id: 'a', text: '文学', note: '每月两本', children: [] };
const map = {
  id: 'text-export',
  title: '读书计划',
  createdAt: '2026-12-18T09:00:00.000Z',
  updatedAt: '2026-12-18T09:00:00.000Z',
  roots: [{ id: 'root', text: '书目', children: [book] }],
};

async function trackDownloadType(page: Page) {
  await page.evaluate(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      if (blob instanceof Blob) document.body.dataset.downloadType = blob.type;
      return create(blob);
    };
  });
}

async function download(page: Page, item: Locator, ext: string, type: string) {
  await page.evaluate(() => {
    delete document.body.dataset.downloadType;
  });
  const [file] = await Promise.all([page.waitForEvent('download'), item.click()]);
  expect(file.suggestedFilename()).toBe(map.title + '.' + ext);
  await expect(page.locator('body')).toHaveAttribute('data-download-type', type);
  return readFile(await file.path());
}

for (const theme of ['light', 'dark'] as const) {
  test(
    'PNG and all four exports leave the collapsed map and undo intact (' + theme + ')',
    async ({ page, context }) => {
      const errors = collectExpectedResponses(page, []);
      await seedTheme(page, theme);
      const collapsed: MindMap = {
        ...map,
        roots: [{ id: 'root', text: '书目', children: [{ ...A, collapsed: true, color: 'blue' }] }],
      };
      await seedRecords(page, [envelopeOf(collapsed)]);
      await page.goto('/maps/' + map.id);
      const root = nodeAt(page, 'root');
      await expect(root).toHaveText('书目');
      await save.renameRoot(page, '书目二');
      await expect(root).toHaveText('书目二');
      await save.waitForSaved(page);
      const before = await readRecord(page, map.id);
      await expect(undo(page)).toBeEnabled();
      await expect(redo(page)).toBeDisabled();
      await expect(nodeAt(page, 'aa')).toHaveCount(0);
      await prepareDevIndicatorFont(page);
      await trackDownloadType(page);
      const requests: string[] = [];
      const observe = (request: Request) => requests.push(request.url());
      page.on('request', observe);
      const files = new Map<string, Buffer>();
      for (const [format, ext, type] of [
        ['PNG 图片', 'png', 'image/png'],
        ['SVG 图片', 'svg', 'image/svg+xml'],
        ['Markdown', 'md', 'text/markdown'],
        ['OPML', 'opml', 'text/x-opml'],
      ] as const) {
        await page.getByRole('button', { name: '导出' }).click();
        const item = page.getByRole('menuitem', { name: format, exact: true });
        await expect(item).toBeVisible();
        files.set(ext, await download(page, item, ext, type));
      }
      page.off('request', observe);
      expect(requests).toEqual([]);
      const png = files.get('png');
      const svg = files.get('svg');
      if (!png || !svg) throw Error('missing downloaded image');
      expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      const dimensions = /<svg [^>]*width="([\d.]+)" height="([\d.]+)"/.exec(svg.toString('utf8'));
      expect(png.readUInt32BE(16)).toBe(Math.floor(2 * Number(dimensions?.[1])));
      expect(png.readUInt32BE(20)).toBe(Math.floor(2 * Number(dimensions?.[2])));
      const viewer = await context.newPage();
      const viewerErrors = collectExpectedResponses(viewer, []);
      await viewer.goto('data:image/png;base64,' + png.toString('base64'));
      const image = viewer.locator('img');
      await expect(image).toBeVisible();
      const colours = await image.evaluate((img: HTMLImageElement) => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw Error('no canvas');
        ctx.drawImage(img, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        return new Set(new Uint32Array(pixels.buffer)).size;
      });
      expect(colours).toBeGreaterThan(2);
      await image.screenshot({ path: '.run/ui-evidence/722-png-' + theme + '.png' });
      expect(await viewerErrors.noise()).toEqual([]);
      await viewer.close();
      expect(await readRecord(page, map.id)).toEqual(before);
      await expect(root).toHaveText('书目二');
      await expect(
        nodeAt(page, 'a').getByRole('button', { name: '展开子节点（已折叠 4 个节点）' }),
      ).toBeVisible();
      await expect(nodeAt(page, 'aa')).toHaveCount(0);
      await expect(redo(page)).toBeDisabled();
      await undo(page).click();
      await expect(root).toHaveText('书目');
      await expect(undo(page)).toBeDisabled();
      await expect(redo(page)).toBeEnabled();
      await save.waitForSaved(page);
      expect(await errors.noise()).toEqual([]);
    },
  );

  test('text export while saving (' + theme + ')', async ({ page }) => {
    const errors = collectExpectedResponses(page, []);
    await seedTheme(page, theme);
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedRecords(page, [envelopeOf(map)]);
    await page.goto('/');
    const row = page.getByRole('listitem').filter({ hasText: map.title });
    await expect(row).toBeVisible();
    await expect(row.getByText('导出')).toHaveCount(0);
    await expect(row.getByRole('button', { name: '导出' })).toHaveCount(0);
    await row.getByRole('link').click();
    await expect(page.getByTestId('session-username')).toBeVisible();
    const writes = await save.controlWrites(page, map.id);
    const release = save.holdWrites(writes);
    try {
      await save.renameRoot(page, '新标题');
      await expect.poll(() => writes.writes).toBe(1);
      await prepareDevIndicatorFont(page);
      await trackDownloadType(page);
      const requests: string[] = [];
      page.on('request', (request) => requests.push(request.url()));
      for (const [width, format, ext, type] of [
        [1280, 'Markdown', 'md', 'text/markdown'],
        [1280, 'OPML', 'opml', 'text/x-opml'],
        [390, 'OPML', 'opml', 'text/x-opml'],
      ] as const) {
        const trigger = page.getByRole('button', { name: '导出' });
        if (width === 390) {
          await page.setViewportSize({ width, height: 844 });
          await expect(trigger).toHaveCount(0);
          const title = await page.getByTestId('editor-title').boundingBox();
          const button = await more(page).boundingBox();
          if (!title || !button) throw Error('missing header controls');
          expect(Math.abs(title.y + title.height / 2 - button.y - button.height / 2)).toBeLessThan(
            2,
          );
          await more(page).click();
          await entry(page, '导出').click();
        } else await trigger.click();
        const item = page.getByRole('menuitem', { name: format, exact: true });
        await expect(item).toBeInViewport({ ratio: 1 });
        await expect(save.saveStatus(page)).toHaveText('保存中…');
        if (width === 390 || ext === 'md')
          await page.screenshot({
            path: '.run/ui-evidence/717-export-' + String(width) + '-' + theme + '.png',
          });
        const text = (await download(page, item, ext, type)).toString('utf8');
        if (ext === 'md') expect(text).toBe('# 新标题\n\n- 文学\n\n  每月两本\n');
        else {
          expect(text).toContain('<title>读书计划</title>');
          expect(text).toContain(
            '<outline text="新标题">\n      <outline text="文学" _note="每月两本"/>',
          );
        }
      }
      expect(requests).toEqual([]);
    } finally {
      release();
    }
    await save.waitForSaved(page);
    expect(await errors.noise()).toEqual([]);
  });
}

test('SVG export includes hidden and floating trees regardless of zoom, pan or theme', async ({
  page,
  context,
}) => {
  const errors = collectExpectedResponses(page, []);
  await seedTheme(page, 'light');
  await page.setViewportSize({ width: 1280, height: 800 });
  const imageMap: MindMap = {
    ...map,
    roots: [
      {
        id: 'root',
        text: '主题',
        children: [{ ...A, text: '文学', collapsed: true, color: 'blue' }],
      },
      {
        id: 'f',
        text: '灵感',
        position: { x: 160, y: 220 },
        children: [{ id: 'fc', text: '待整理', children: [] }],
      },
    ],
  };
  await seedRecords(page, [envelopeOf(imageMap)]);
  await page.goto('/maps/' + map.id);
  await expect(nodeAt(page, 'a')).toBeVisible();
  await expect(nodeAt(page, 'aa')).toHaveCount(0);
  await expect(page.locator('html')).toHaveClass('light');
  await prepareDevIndicatorFont(page);
  await trackDownloadType(page);
  async function svg() {
    const requests: string[] = [];
    const observe = (request: Request) => requests.push(request.url());
    page.on('request', observe);
    await page.getByRole('button', { name: '导出' }).click();
    const item = page.getByRole('menuitem', { name: 'SVG 图片' });
    await expect(item).toBeVisible();
    const result = await download(page, item, 'svg', 'image/svg+xml');
    page.off('request', observe);
    expect(requests).toEqual([]);
    return result;
  }
  const viewer = await context.newPage();
  const viewerErrors = collectExpectedResponses(viewer, []);
  async function inspect(bytes: Buffer, theme: string) {
    await viewer.goto('data:image/svg+xml;base64,' + bytes.toString('base64'));
    const root = viewer.locator('svg');
    await expect(root).toBeVisible();
    await expect(viewer.locator('parsererror, foreignObject')).toHaveCount(0);
    await expect(root.locator('text')).toHaveText([
      '主题',
      '文学',
      'AA',
      'AB',
      'ABA',
      'ABB',
      '灵感',
      '待整理',
    ]);
    const boxes = root.locator('rect');
    for (const [box, token] of [
      [boxes.first(), 'export-background'],
      [boxes.nth(2), 'export-node-blue'],
    ] as const) {
      await expect(box).toHaveAttribute('fill', /^#[0-9a-f]{6}$/i);
      await expect(box).toHaveCSS('fill', declaredColor('light', token));
    }
    await root.screenshot({ path: '.run/ui-evidence/721-svg-' + theme + '.png' });
  }
  await expect.poll(async () => (await viewportOf(page)).zoom).toBe(1);
  const original = await svg();
  await inspect(original, 'light');
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, 500);
  await expect.poll(async () => (await viewportOf(page)).zoom).toBe(0.5);
  await page.mouse.move(100, 600);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(1200, 600, { steps: 10 });
  await page.mouse.up({ button: 'middle' });
  await expect
    .poll(() =>
      page
        .locator('.react-flow__node')
        .evaluateAll(
          (nodes) =>
            nodes.length > 0 &&
            nodes.every((n) => n.getBoundingClientRect().left > window.innerWidth),
        ),
    )
    .toBe(true);
  expect(await svg()).toEqual(original);
  await page.getByRole('radiogroup', { name: '主题' }).getByText('深色').click();
  await expect(page.locator('html')).toHaveClass('dark');
  const dark = await svg();
  expect(dark).toEqual(original);
  await inspect(dark, 'dark');
  expect(await viewerErrors.noise()).toEqual([]);
  await viewer.close();
  await page.getByRole('button', { name: '适应画布' }).click();
  await nodeAt(page, 'a').getByRole('button', { name: '展开子节点（已折叠 4 个节点）' }).click();
  await expect(nodeAt(page, 'aa')).toBeVisible();
  await save.waitForSaved(page);
  expect(await svg()).toEqual(original);
  expect(await errors.noise()).toEqual([]);
});

// One-letter titles fit the minimum 48 × 32 box. With the 32 px gap and 24 px
// margin these are the expanded boxes' top-lefts. F stays (240, 200) from R.
const imageLayouts = {
  BOTH: {
    label: '左右展开',
    size: [576, 312],
    positions: {
      R: [184, 56],
      A: [264, 24],
      B: [104, 56],
      C: [264, 88],
      D: [24, 56],
      F: [424, 256],
      G: [504, 256],
    },
  },
  TB: {
    label: '从上向下',
    size: [416, 344],
    positions: {
      R: [104, 24],
      A: [24, 88],
      B: [104, 88],
      C: [184, 88],
      D: [104, 152],
      F: [344, 224],
      G: [344, 288],
    },
  },
};

async function checkImages(
  viewer: Page,
  layout: keyof typeof imageLayouts,
  svg: Buffer,
  png: Buffer,
) {
  const expected = imageLayouts[layout];
  const source = svg.toString('utf8');
  const diagram = await viewer.evaluate((xml) => {
    const document = new DOMParser().parseFromString(xml, 'image/svg+xml');
    const root = document.querySelector('svg');
    if (!root) throw Error('Missing SVG');
    const titles = Array.from(root.querySelectorAll('tspan'));
    const positions = Array.from(root.querySelectorAll('rect[rx]'), (box) => {
      const x = Number(box.getAttribute('x'));
      const y = Number(box.getAttribute('y'));
      if (box.getAttribute('width') !== '48' || box.getAttribute('height') !== '32')
        throw Error('Unexpected one-letter box size');
      const contained = titles.filter((span) => {
        const tx = Number(span.getAttribute('x'));
        const ty = Number(span.getAttribute('y'));
        return tx > x && tx < x + 48 && ty > y && ty < y + 32;
      });
      const title = contained[0]?.textContent;
      if (!title || contained.length !== 1) throw Error('Expected one title inside each box');
      return [title, [x, y]] as const;
    });
    return {
      size: [Number(root.getAttribute('width')), Number(root.getAttribute('height'))],
      viewBox: root.getAttribute('viewBox'),
      counts: [titles.length, positions.length],
      positions: Object.fromEntries(positions),
    };
  }, source);
  expect(diagram).toEqual({
    size: expected.size,
    viewBox: '0 0 ' + expected.size.join(' '),
    counts: [7, 7],
    positions: expected.positions,
  });

  // Compare all pixels of the downloaded bitmap against the checked SVG rendered
  // in the same browser, so font rasterization need not match a different host.
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  await viewer.goto('data:image/png;base64,' + png.toString('base64'));
  const image = viewer.locator('img');
  const actual = await image.evaluate(async (img: HTMLImageElement, xml) => {
    await img.decode();
    const reference = new Image();
    reference.src = 'data:image/svg+xml,' + encodeURIComponent(xml);
    await reference.decode();
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    function pixels(input: HTMLImageElement) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('No canvas');
      ctx.drawImage(input, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height).data;
    }
    const raster = pixels(reference);
    return { size: [width, height], mismatch: pixels(img).findIndex((v, i) => v !== raster[i]) };
  }, source);
  expect(actual).toEqual({ size: expected.size.map((n) => 2 * n), mismatch: -1 });
  await image.screenshot({ path: '.run/ui-evidence/1084-png-' + layout + '.png' });
}

test('SVG and PNG expand hidden nodes in each unsaved layout', async ({ page, context }) => {
  const errors = collectExpectedResponses(page, []);
  const diagram: MindMap = {
    ...map,
    roots: [
      {
        id: 'root',
        text: 'R',
        children: [
          { id: 'a', text: 'A', children: [] },
          { id: 'b', text: 'B', collapsed: true, children: [{ id: 'd', text: 'D', children: [] }] },
          { id: 'c', text: 'C', children: [] },
        ],
      },
      {
        id: 'f',
        text: 'F',
        position: { x: 240, y: 200 },
        children: [{ id: 'g', text: 'G', children: [] }],
      },
    ],
  };
  await seedRecords(page, [envelopeOf(diagram)]);
  await page.goto('/maps/' + map.id);
  await expect(nodeAt(page, 'b')).toBeVisible();
  await expect(nodeAt(page, 'd')).toHaveCount(0);
  await trackDownloadType(page);
  const viewer = await context.newPage();
  const viewerErrors = collectExpectedResponses(viewer, []);
  const writes = await save.controlWrites(page, map.id);
  const release = save.holdWrites(writes);
  try {
    const trigger = page.getByRole('button', { name: '导出' });
    const vector = page.getByRole('menuitem', { name: 'SVG 图片' });
    const bitmap = page.getByRole('menuitem', { name: 'PNG 图片' });
    for (const layout of ['BOTH', 'TB'] as const) {
      await page.getByRole('button', { name: '视图与操作' }).click();
      await page.getByRole('menuitemradio', { name: imageLayouts[layout].label }).click();
      await expect.poll(() => writes.writes).toBe(1);
      await expect(save.saveStatus(page)).toHaveText('保存中…');
      await trigger.click();
      const svg = await download(page, vector, 'svg', 'image/svg+xml');
      await trigger.click();
      const png = await download(page, bitmap, 'png', 'image/png');
      await checkImages(viewer, layout, svg, png);
      await expect(nodeAt(page, 'b')).toBeVisible();
      await expect(nodeAt(page, 'd')).toHaveCount(0);
      await expect(save.saveStatus(page)).toHaveText('保存中…');
      expect(await readRecord(page, map.id)).toEqual(envelopeOf(diagram).value);
      await page.screenshot({ path: '.run/ui-evidence/1084-canvas-' + layout + '.png' });
    }
    expect(await viewerErrors.noise()).toEqual([]);
  } finally {
    release();
    await viewer.close();
  }
  await save.waitForSaved(page);
  expect(await readRecord(page, map.id)).toMatchObject({
    map: { layout: 'TB', roots: diagram.roots },
  });
  expect(await errors.noise()).toEqual([]);
});
