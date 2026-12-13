import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';

// Spec theme: "The theme follows the system by default", "The choice is remembered in the
// browser", "No page paints in the wrong theme first", "An unknown stored choice follows the
// system". The choice lives under next-themes' default storage key.
const EVIDENCE = '.run/ui-evidence';
const STORAGE_KEY = 'theme';
const FORBIDDEN = /hydrat|Encountered a script tag/i;
type Scheme = 'light' | 'dark';

fs.mkdirSync(EVIDENCE, { recursive: true });

async function seedChoice(page: Page, stored: string | null) {
  if (stored === null) return;
  await page.addInitScript(
    ([key, value]) => {
      localStorage.setItem(key, value);
    },
    [STORAGE_KEY, stored] as const,
  );
}

// Every external script is refused, so React never hydrates and only the inline scripts of the
// server HTML run: what the browser shows at first paint (fixture #663 Revision 2).
async function blockAppScripts(page: Page): Promise<() => number> {
  let refused = 0;
  await page.route('**/*', (route) => {
    if (route.request().resourceType() !== 'script') return route.continue();
    refused += 1;
    return route.abort();
  });
  return () => refused;
}

// Every console message of every type, so a warning-level hydration report is caught too.
function watchConsole(page: Page) {
  const messages: string[] = [];
  page.on('console', (message) => messages.push(`${message.type()}: ${message.text()}`));
  page.on('pageerror', (error) => messages.push(`pageerror: ${String(error)}`));
  return {
    errors: () => messages.filter((text) => /^(error|pageerror): /.test(text)),
    forbidden: () => messages.filter((text) => FORBIDDEN.test(text)),
  };
}

// Document requests: one means every later route change was a client navigation.
function watchDocuments(page: Page): string[] {
  const documents: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'document') documents.push(request.url());
  });
  return documents;
}

// The library with its list read, so evidence shows the loaded page.
async function openLibrary(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '新建导图', exact: true })).toBeVisible();
}

const html = (page: Page) => page.locator('html');

test.describe('theme provider', () => {
  // [case, stored choice, system setting, class at first paint, stored choice afterwards]
  const firstPaint: [string, string | null, Scheme, Scheme, string | null][] = [
    ['no choice, dark system', null, 'dark', 'dark', null],
    ['no choice, light system', null, 'light', 'light', null],
    ['stored dark, light system', 'dark', 'light', 'dark', 'dark'],
    ['stored light, dark system', 'light', 'dark', 'light', 'light'],
    ['stored system, dark system', 'system', 'dark', 'dark', 'system'],
    ['unknown purple, dark system', 'purple', 'dark', 'dark', null],
    ['unknown with spaces, dark system', 'not a theme', 'dark', 'dark', null],
    ['empty value, dark system', '', 'dark', 'dark', null],
  ];

  for (const [name, stored, system, expected, kept] of firstPaint) {
    test(`first paint: ${name}`, async ({ page }) => {
      const refused = await blockAppScripts(page);
      await seedChoice(page, stored);
      await page.emulateMedia({ colorScheme: system });
      await page.goto('/');

      expect(refused(), 'script chunks refused').toBeGreaterThan(0);
      expect(await page.evaluate(() => document.documentElement.className)).toBe(expected);
      expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(kept);
    });
  }

  test('a dark system shows the library dark after hydration, with a clean console', async ({
    page,
  }) => {
    const log = watchConsole(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await openLibrary(page);
    await expect(html(page)).toHaveClass('dark');
    await page.screenshot({ path: `${EVIDENCE}/663-library-system-dark.png`, fullPage: true });
    expect(log.forbidden()).toStrictEqual([]);
    expect(log.errors()).toStrictEqual([]);
  });

  test('a stored light choice wins over a dark system after hydration', async ({ page }) => {
    const log = watchConsole(page);
    await seedChoice(page, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await openLibrary(page);
    await expect(html(page)).toHaveClass('light');
    await page.screenshot({ path: `${EVIDENCE}/663-library-light.png`, fullPage: true });
    expect(log.forbidden()).toStrictEqual([]);
    expect(log.errors()).toStrictEqual([]);
  });

  test('a system change applies to the open library without a reload', async ({ page }) => {
    const log = watchConsole(page);
    const documents = watchDocuments(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await openLibrary(page);
    await expect(html(page)).toHaveClass('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html(page)).toHaveClass('dark');
    expect(documents).toHaveLength(1);
    expect(log.forbidden()).toStrictEqual([]);
    expect(log.errors()).toStrictEqual([]);
  });

  test('client navigation keeps a stored dark choice on a light system', async ({ page }) => {
    const log = watchConsole(page);
    const documents = watchDocuments(page);
    const map = {
      id: randomUUID(),
      title: 'Theme map',
      roots: [{ id: 'theme-root', text: 'Theme root', children: [] }],
      createdAt: '2026-12-13T09:00:00.000Z',
      updatedAt: '2026-12-13T10:00:00.000Z',
    };
    await seedRecords(page, [envelopeOf(map)]);
    await seedChoice(page, 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await openLibrary(page);

    await page.getByRole('link', { name: 'Theme map' }).click();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(page.locator('.react-flow__node[data-id="theme-root"]')).toHaveText('Theme root');
    await expect(html(page)).toHaveClass('dark');

    await page.getByRole('link', { name: '返回导图列表' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('button', { name: '新建导图', exact: true })).toBeVisible();
    await expect(html(page)).toHaveClass('dark');
    expect(documents, 'one hard load, then client navigation only').toHaveLength(1);
    expect(log.forbidden()).toStrictEqual([]);
    expect(log.errors()).toStrictEqual([]);
  });

  test('the not-found map status page follows a dark system with a clean console', async ({
    page,
  }) => {
    const log = watchConsole(page);
    const expected = collectExpectedResponses(page, [
      { url: '/api/maps/theme-missing', status: 404 },
    ]);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/maps/theme-missing');
    await expect(page.getByText('找不到这张导图', { exact: true })).toBeVisible();
    await expect(html(page)).toHaveClass('dark');
    expect(log.forbidden()).toStrictEqual([]);
    expect(await expected.noise()).toStrictEqual([]);
  });
});
