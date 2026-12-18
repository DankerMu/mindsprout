import { expect, type Page } from '@playwright/test';

// map-persistence "Leaving with unsaved changes asks for confirmation": unloading the editor's
// document while the header reads 保存中… or 保存失败 raises the leave confirmation, so a spec that
// reloads or leaves after an edit waits for 已保存 first. Call it only after an assertion that the
// edit has rendered: earlier, it could read the 已保存 from before the edit.
export async function waitForSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-status')).toHaveText('已保存');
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
