import { expect, type Page } from '@playwright/test';

// The editor's 更多 overflow menu below 640 px (design D13), shared by e2e/chat-drawer.spec.ts,
// e2e/note-drawer.spec.ts, e2e/editor-narrow-header.spec.ts and e2e/theme-walk.spec.ts.
export const more = (page: Page) => page.getByRole('button', { name: '更多', exact: true });
export const overflow = (page: Page) => page.getByRole('menu', { name: '更多', exact: true });
export const entry = (page: Page, name: string) =>
  overflow(page).getByRole('menuitem', { name, exact: true });

export async function chooseFromMore(page: Page, name: string): Promise<void> {
  await more(page).click();
  await entry(page, name).click();
  await expect(overflow(page)).toHaveCount(0);
}
