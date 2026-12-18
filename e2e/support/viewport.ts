import type { Page } from '@playwright/test';

// The canvas viewport's pan and zoom, read from the rendered transform of `.react-flow__viewport`.
export function viewportOf(page: Page) {
  return page.locator('.react-flow__viewport').evaluate((element) => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
    return { x: matrix.e, y: matrix.f, zoom: matrix.a };
  });
}
