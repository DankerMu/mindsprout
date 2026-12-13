import type { Page } from '@playwright/test';

// The theme the page should open in: stored before any page script runs, where the theme
// provider reads it.
export async function seedTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    localStorage.setItem('theme', value);
  }, theme);
}
