import { expect, type Page } from '@playwright/test';

// The Tab walk of the editor drawers (design D13 "Drawer focus and closing"), shared by
// e2e/chat-drawer.spec.ts and e2e/note-drawer.spec.ts. `drawer` selects the open drawer.

// Where focus rests: the drawer, the header row, the notice, a part of the canvas area outside the
// drawer (the topic form, the note card, or anything else inert or in the canvas region: a node,
// the pane, a toolbar control; the first match wins, so the inert controls of the topic form and
// the note card keep their part's name) or one of the places past the end of the page's tab
// order: body (the browser's own controls), the invisible focus guard Base UI puts after a
// non-modal popup, and the Next.js development overlay of the e2e server. Anything else is
// reported by its markup.
function places(drawer: string): readonly (readonly [string, string])[] {
  return [
    ['drawer', drawer],
    ['header', 'header'],
    ['notice', '[role="alert"]'],
    ['topic form', 'form[aria-label="生成导图"]'],
    ['note card', 'aside[aria-label="备注"]'],
    ['canvas', '[inert], [role="region"][aria-label="思维导图画布"]'],
    ['guard', '[data-base-ui-focus-guard][aria-hidden="true"]'],
    ['dev-overlay', 'nextjs-portal'],
  ];
}

async function focusPlace(page: Page, drawer: string): Promise<string> {
  return page.evaluate((list) => {
    const active = document.activeElement;
    if (active === null || active === document.body) return 'body';
    const place = list.find(([, selector]) => active.closest(selector) !== null);
    return place?.[0] ?? `elsewhere: ${active.outerHTML.slice(0, 120)}`;
  }, places(drawer));
}

// One pass of `key` through the page's tab order, from the focused element until focus is back on
// it: the place of every stop on the way, in order.
async function tabCycle(page: Page, key: string, drawer: string): Promise<string[]> {
  await page.evaluate(() => document.activeElement?.setAttribute('data-cycle-start', ''));
  const visits: string[] = [];
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press(key);
    const back = await page.evaluate(
      () => document.activeElement?.hasAttribute('data-cycle-start') === true,
    );
    if (back) {
      await page.evaluate(() =>
        document.querySelector('[data-cycle-start]')?.removeAttribute('data-cycle-start'),
      );
      return visits;
    }
    visits.push(await focusPlace(page, drawer));
  }
  throw new Error(`focus did not come back within 40 presses: ${visits.join(', ')}`);
}

// Both directions stop in the drawer and the header row, never in the canvas area, and on Base
// UI's invisible guard at most once.
export async function expectContainedTab(page: Page, drawer: string): Promise<void> {
  for (const key of ['Tab', 'Shift+Tab']) {
    const visits = await tabCycle(page, key, drawer);
    expect(
      visits.filter(
        (place) =>
          ['canvas', 'topic form', 'note card'].includes(place) || place.startsWith('elsewhere'),
      ),
    ).toEqual([]);
    expect(visits).toContain('drawer');
    expect(visits).toContain('header');
    expect(visits.filter((place) => place === 'guard').length).toBeLessThanOrEqual(1);
  }
}
