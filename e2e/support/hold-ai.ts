import type { Page } from '@playwright/test';

// Holds the AI request at `path` until the returned release runs.
export async function holdAi(page: Page, path: string): Promise<() => void> {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${path}`, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}
