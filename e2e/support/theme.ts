import * as fs from 'node:fs';
import type { Page } from '@playwright/test';
import postcss from 'postcss';

// The theme the page should open in: stored before any page script runs, where the theme
// provider reads it.
export async function seedTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    localStorage.setItem('theme', value);
  }, theme);
}

// Next's dev indicator loads its Latin face only when it first shows “Compiling”.
// fonts.ready alone can resolve earlier. Load that face before counting every request.
export async function prepareDevIndicatorFont(page: Page): Promise<void> {
  await page.waitForFunction(async () => {
    const faces = await document.fonts.load('500 13px "__nextjs-Geist"', 'Compiling');
    if (!faces.length) return false; // The overlay has not registered its @font-face yet.
    await document.fonts.ready;
    return true;
  });
}

// Every external script is refused, so React never hydrates and only the inline scripts of the
// server HTML run: what the browser shows at first paint (fixture #663 Revision 2).
export async function blockAppScripts(page: Page): Promise<() => number> {
  let refused = 0;
  await page.route('**/*', (route) => {
    if (route.request().resourceType() !== 'script') return route.continue();
    refused += 1;
    return route.abort();
  });
  return () => refused;
}

// The value globals.css declares for a token under the theme's own selector, as rgb(). The probe
// resolves through the same cascade as the node, so only this anchor tells a class-driven token
// from a media-driven one.
export function declaredColor(theme: 'light' | 'dark', token: string): string {
  const selector = theme === 'dark' ? '.dark' : ':root';
  const declared = new Map<string, string>();
  // The fixed export palette and light theme occupy separate top-level :root rules.
  postcss.parse(fs.readFileSync('src/app/globals.css', 'utf8')).each((rule) => {
    if (rule.type !== 'rule' || rule.selector !== selector) return;
    rule.each((node) => {
      if (node.type === 'decl') declared.set(node.prop, node.value.trim());
    });
  });
  const value = declared.get(`--${token}`);
  const palette = `--export-${token}`;
  const color =
    theme === 'light' && token.startsWith('node-') && value === `var(${palette})`
      ? declared.get(palette)
      : value;
  const hex = /^#([0-9a-f]{6})$/i.exec(color ?? '')?.[1];
  if (hex === undefined) throw new Error(`no ${theme} value for --${token}`);
  const channels = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return `rgb(${channels.join(', ')})`;
}
