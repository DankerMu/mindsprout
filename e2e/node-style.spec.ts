import { expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import type { ColorToken, MindMap, MindNode } from '../src/contexts/map/domain/types';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';
import { seedTheme } from './support/theme';

// Delta canvas-layout "Nodes have a maximum width and wrap their titles", canvas-editing "Roots are
// emphasised", ui-foundation "Semantic colour tokens serve both themes" (task 7.2, design D3/D8).
// Sizes are read unscaled (offsetWidth/offsetHeight) and positions from each node wrapper's
// translate, both in canvas pixels, so the fit zoom never enters a size assertion.

const EVIDENCE = '.run/ui-evidence';
fs.mkdirSync(EVIDENCE, { recursive: true });

const MAX_WIDTH = 280;
const GAP = 32;
// 15 seven-letter words and a full stop: 120 characters.
const LONG_TITLE = `${Array.from({ length: 15 }, () => 'mindmap').join(' ')}.`;
// CJK glyphs advance exactly 1em (14 px): 18 fit the 256 px content line.
const TWO_LINES = '思'.repeat(19);
const THREE_LINES = '维'.repeat(40);
const OVERLONG_WORD = 'x'.repeat(80);
const COLORS: readonly { token: ColorToken; label: string }[] = [
  { token: 'red', label: '红' },
  { token: 'orange', label: '橙' },
  { token: 'yellow', label: '黄' },
  { token: 'green', label: '绿' },
  { token: 'blue', label: '蓝' },
  { token: 'purple', label: '紫' },
];

const leaf = (id: string, text: string, fields: Partial<MindNode> = {}): MindNode => ({
  id,
  text,
  children: [],
  ...fields,
});
const MAP: MindMap = {
  id: 'node-style',
  title: '节点样式',
  createdAt: '2026-12-13T09:00:00.000Z',
  updatedAt: '2026-12-13T10:00:00.000Z',
  roots: [
    {
      id: 'r',
      text: '中心主题',
      children: [
        { ...leaf('long', LONG_TITLE, { note: '备注' }), children: [leaf('lc', '子节点')] },
        leaf('idea', '想法'),
        leaf('two', TWO_LINES),
        leaf('word', OVERLONG_WORD),
        { ...leaf('a', THREE_LINES), children: [leaf('c', 'C')] },
        leaf('b', 'B'),
        ...COLORS.map(({ token, label }) => leaf(token, label, { color: token })),
      ],
    },
    {
      ...leaf('f', '浮动主题', { position: { x: 900, y: -160 } }),
      children: [leaf('fc', '浮动子节点')],
    },
  ],
};

const nodeAt = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
const boxAt = (page: Page, id: string) => nodeAt(page, id).locator('.mind-node');

// Canvas-pixel geometry: the wrapper's translate and the node box's unscaled size.
async function geometry(page: Page, id: string) {
  return nodeAt(page, id).evaluate((wrapper) => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(wrapper).transform);
    const box = wrapper.querySelector<HTMLElement>('.mind-node');
    if (box === null) throw new Error('missing node box');
    return { x: matrix.e, y: matrix.f, width: box.offsetWidth, height: box.offsetHeight };
  });
}

async function weightOf(page: Page, id: string): Promise<number> {
  return Number(await boxAt(page, id).evaluate((element) => getComputedStyle(element).fontWeight));
}

async function backgroundOf(page: Page, selector: string): Promise<string> {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => getComputedStyle(element).backgroundColor);
}

// A token as the browser resolves it in the current theme (a colour property, so rgb()).
async function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);
}

// The value globals.css declares for a token under the theme's own selector, as rgb(). The probe
// resolves through the same cascade as the node, so only this anchor tells a class-driven token
// from a media-driven one.
function declaredColor(theme: 'light' | 'dark', token: string): string {
  const css = fs.readFileSync('src/app/globals.css', 'utf8');
  const selector = theme === 'dark' ? /(?:^|\n)\.dark \{([^}]*)\}/ : /(?:^|\n):root \{([^}]*)\}/;
  const block = selector.exec(css)?.[1] ?? '';
  const declared = new Map(
    Array.from(block.matchAll(/\s--([a-z0-9-]+):\s*#([0-9a-f]{6});/g), ([, name, value]) => [
      name,
      value,
    ]),
  );
  const hex = declared.get(token);
  if (hex === undefined) throw new Error(`no ${theme} value for --${token}`);
  const channels = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return `rgb(${channels.join(', ')})`;
}

async function openMap(page: Page) {
  await seedRecords(page, [envelopeOf(MAP)]);
  await page.goto(`/maps/${MAP.id}`);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  for (const id of ['r', 'long', 'lc', 'a', 'c', 'f', 'fc'])
    await expect(nodeAt(page, id)).toBeVisible();
}

let noise: string[];
test.beforeEach(({ page }) => {
  noise = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning')
      noise.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => {
    noise.push(`pageerror: ${String(error)}`);
  });
});
test.afterEach(() => {
  expect(noise).toEqual([]);
});

test.describe('node width and wrapping', () => {
  test.beforeEach(async ({ page }) => {
    await openMap(page);
  });

  test('Indicators count towards the width, and the column does not widen past it', async ({
    page,
  }) => {
    const box = boxAt(page, 'long');
    await expect(box).toContainText(LONG_TITLE);
    await expect
      .poll(async () => (await geometry(page, 'long')).width)
      .toBeLessThanOrEqual(MAX_WIDTH);
    const note = box.getByRole('img', { name: '有备注' });
    const [outer, inner] = await Promise.all([box.boundingBox(), note.boundingBox()]);
    if (outer === null || inner === null) throw new Error('missing boxes');
    expect(inner.x).toBeGreaterThanOrEqual(outer.x);
    expect(inner.y).toBeGreaterThanOrEqual(outer.y);
    expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
    expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
    await expect(async () => {
      const [long, child] = await Promise.all([geometry(page, 'long'), geometry(page, 'lc')]);
      expect(long.height).toBeGreaterThan(32);
      expect(child.x).toBeLessThanOrEqual(long.x + MAX_WIDTH + GAP);
      expect(child.x).toBeGreaterThanOrEqual(long.x + long.width);
    }).toPass();
  });

  test('Short title stays on one line', async ({ page }) => {
    await expect(async () => {
      const idea = await geometry(page, 'idea');
      expect(idea.height).toBe(32);
      expect(idea.width).toBeLessThan(MAX_WIDTH);
    }).toPass();
  });

  test('A two-line title is 52 px tall, as the estimate predicts', async ({ page }) => {
    await expect(async () => {
      const two = await geometry(page, 'two');
      expect(two.height).toBe(52);
      expect(two.width).toBeLessThanOrEqual(MAX_WIDTH);
    }).toPass();
  });

  test('Layout uses the wrapped size', async ({ page }) => {
    await expect(async () => {
      const [a, b, c] = await Promise.all([
        geometry(page, 'a'),
        geometry(page, 'b'),
        geometry(page, 'c'),
      ]);
      expect(a.height).toBe(72);
      expect(a.width).toBeLessThanOrEqual(MAX_WIDTH);
      // B is A's next sibling, in the same column below it.
      expect(b.x).toBe(a.x);
      expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
      expect(c.x).toBeGreaterThan(a.x + a.width);
      expect(c.x).toBeLessThanOrEqual(a.x + MAX_WIDTH + GAP);
    }).toPass();
  });

  test('An overlong word wraps and nothing is clipped', async ({ page }) => {
    const box = boxAt(page, 'word');
    const title = box.getByText(OVERLONG_WORD);
    await expect(async () => {
      const sizes = await box.evaluate((element) => {
        const span = element.querySelector('span');
        if (span === null) throw new Error('missing title');
        return [element, span].map((node) => ({
          scroll: node.scrollWidth,
          client: node.clientWidth,
          height: node.getBoundingClientRect().height,
        }));
      });
      for (const { scroll, client } of sizes) expect(scroll).toBeLessThanOrEqual(client);
      expect((await geometry(page, 'word')).width).toBeLessThanOrEqual(MAX_WIDTH);
      expect((await geometry(page, 'word')).height).toBeGreaterThan(52);
    }).toPass();
    await expect(title).toBeVisible();
  });

  test("Handles stay hidden and inert over React Flow's own handle styles", async ({ page }) => {
    const handles = nodeAt(page, 'r').locator('.react-flow__handle');
    await expect(handles).toHaveCount(2);
    for (const handle of await handles.all()) {
      await expect(handle).toHaveCSS('opacity', '0');
      await expect(handle).toHaveCSS('pointer-events', 'none');
    }
  });
});

test.describe('root emphasis', () => {
  test('Both kinds of root stand out', async ({ page }) => {
    await openMap(page);
    for (const id of ['r', 'f']) expect(await weightOf(page, id)).toBeGreaterThanOrEqual(600);
    for (const id of ['long', 'b', 'red', 'fc']) expect(await weightOf(page, id)).toBeLessThan(600);
  });

  test('Emphasis follows a detach', async ({ page }) => {
    await openMap(page);
    expect(await weightOf(page, 'b')).toBeLessThan(600);
    await nodeAt(page, 'b').click({ button: 'right' });
    await page.getByRole('menuitem', { name: '脱离为浮动节点', exact: true }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect.poll(() => weightOf(page, 'b')).toBeGreaterThanOrEqual(600);
    await expect(boxAt(page, 'b')).toHaveAttribute('aria-label', 'B');
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    await expect.poll(() => weightOf(page, 'b')).toBeLessThan(600);
  });
});

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      // The system prefers the other theme, so only the stored theme's class can explain a colour.
      await page.emulateMedia({ colorScheme: theme === 'dark' ? 'light' : 'dark' });
      await seedTheme(page, theme);
      await openMap(page);
      await expect.poll(() => page.locator('html').getAttribute('class')).toBe(theme);
      expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(
        theme === 'light',
      );
    });

    test(`nodes and edges take the ${theme} class's tokens, not the system's (${theme})`, async ({
      page,
    }) => {
      const colorsOf = (id: string) =>
        boxAt(page, id).evaluate((element) => {
          const style = getComputedStyle(element);
          return { background: style.backgroundColor, color: style.color };
        });
      const expected = async (background: string, color: string) => {
        const resolved = {
          background: await tokenColor(page, `--${background}`),
          color: await tokenColor(page, `--${color}`),
        };
        expect(resolved).toStrictEqual({
          background: declaredColor(theme, background),
          color: declaredColor(theme, color),
        });
        return resolved;
      };
      expect(await colorsOf('red')).toStrictEqual(
        await expected('node-red', 'node-red-foreground'),
      );
      expect(await colorsOf('b')).toStrictEqual(await expected('background', 'foreground'));

      const edges = page.locator('.react-flow__edge-path');
      await expect(edges.first()).toBeVisible();
      const stroke = await tokenColor(page, '--muted-foreground');
      expect(stroke).toBe(declaredColor(theme, 'muted-foreground'));
      for (const edge of await edges.all()) await expect(edge).toHaveCSS('stroke', stroke);
      // React Flow's own dark edge stroke, about 1.8:1 on the dark background.
      if (theme === 'dark') await expect(edges.first()).not.toHaveCSS('stroke', 'rgb(62, 62, 62)');
    });

    test(`each swatch equals its node's colour, and the canvas follows the theme (${theme})`, async ({
      page,
    }) => {
      const modes = await page
        .locator('.react-flow')
        .evaluate((element) =>
          ['dark', 'light'].filter((name) => element.classList.contains(name)),
        );
      expect(modes).toStrictEqual([theme]);
      expect(await backgroundOf(page, '.react-flow')).toBe(await backgroundOf(page, 'body'));
      await page.screenshot({ path: `${EVIDENCE}/685-nodes-${theme}.png` });
      await nodeAt(page, 'r').click({ button: 'right' });
      await page.getByRole('menuitem', { name: '设置颜色', exact: true }).click();
      for (const { token, label } of COLORS) {
        const swatch = page
          .getByRole('menuitem', { name: label, exact: true })
          .locator('[aria-hidden="true"]');
        await expect(swatch).toBeVisible();
        const node = await boxAt(page, token).evaluate(
          (element) => getComputedStyle(element).backgroundColor,
        );
        await expect(swatch).toHaveCSS('background-color', node);
      }
      await page.keyboard.press('Tab');
      await expect(page.getByRole('menu')).toHaveCount(0);
    });

    test(`the rubber band takes the primary token (${theme})`, async ({ page }) => {
      const canvas = await page.getByRole('region', { name: '思维导图画布' }).boundingBox();
      if (canvas === null) throw new Error('missing canvas');
      // Bottom of the canvas, right of Next's dev badge: empty pane under the pointer.
      const start = { x: canvas.x + 120, y: canvas.y + canvas.height - 16 };
      expect(
        await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('react-flow__pane'),
          start,
        ),
      ).toBe(true);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + 240, start.y - 160, { steps: 8 });
      const band = page.locator('[role="region"] > [aria-hidden="true"]');
      await expect(band).toBeVisible();
      // The primary token as the browser resolves it in this theme.
      const primary = await tokenColor(page, '--primary');
      await expect(band).toHaveCSS('border-top-color', primary);
      await page.screenshot({ path: `${EVIDENCE}/685-rubber-band-${theme}.png` });
      await page.mouse.up();
      await expect(band).toHaveCount(0);
    });
  });
}
