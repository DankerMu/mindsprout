import { expect, type Locator, type Page } from '@playwright/test';

// map-persistence "Leaving with unsaved changes asks for confirmation": unloading the editor's
// document while the header reads 保存中… or 保存失败 raises the leave confirmation, so a spec that
// reloads or leaves after an edit waits for 已保存 first. Call it only after an assertion that the
// edit has rendered: earlier, it could read the 已保存 from before the edit.
export async function waitForSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-status')).toHaveText('已保存');
}

export const saveStatus = (page: Page) => page.getByTestId('save-status');

// The node selector is inlined: context-menu.ts's nodeAt would close an import cycle, because
// context-menu.ts imports this module.
export async function renameRoot(page: Page, text: string): Promise<void> {
  await page.locator('.react-flow__node[data-id="root"]').dblclick();
  const input = page.getByRole('textbox', { name: '节点标题' });
  await input.fill(text);
  await input.press('Enter');
}

export function returnToLibrary(page: Page): Locator {
  return page
    .getByTestId('map-editor-ready')
    .getByRole('banner')
    .getByRole('link', { name: '返回导图列表', exact: true });
}

// Task 6.3 (design D10): the map's PUTs pass through this control. A write is counted when it
// reaches the route; `hold` keeps it there, `status` answers it instead of the server.
interface WriteControl {
  writes: number;
  status: number | null;
  hold: Promise<void> | null;
}

export async function controlWrites(page: Page, id: string): Promise<WriteControl> {
  const control: WriteControl = { writes: 0, status: null, hold: null };
  await page.route(`**/api/maps/${id}`, async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.continue();
      return;
    }
    control.writes += 1;
    if (control.hold !== null) await control.hold;
    if (control.status === null) await route.continue();
    else await route.fulfill({ status: control.status, body: '' });
  });
  return control;
}

// Holds every later write at the route until the returned release runs.
export function holdWrites(control: WriteControl): () => void {
  let release!: () => void;
  control.hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  return release;
}
