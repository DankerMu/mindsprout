import { expect, type Page } from '@playwright/test';

// map-persistence "Leaving with unsaved changes asks for confirmation": unloading the editor's
// document while the header reads 保存中… or 保存失败 raises the leave confirmation, so a spec that
// reloads or leaves after an edit waits for 已保存 first. Call it only after an assertion that the
// edit has rendered: earlier, it could read the 已保存 from before the edit.
export async function waitForSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-status')).toHaveText('已保存');
}
