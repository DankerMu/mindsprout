import * as fs from 'node:fs';
import type { Page } from '@playwright/test';

// The theme the page should open in: stored before any page script runs, where the theme
// provider reads it.
export async function seedTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    localStorage.setItem('theme', value);
  }, theme);
}

// The value globals.css declares for a token under the theme's own selector, as rgb(). The probe
// resolves through the same cascade as the node, so only this anchor tells a class-driven token
// from a media-driven one.
export function declaredColor(theme: 'light' | 'dark', token: string): string {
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
