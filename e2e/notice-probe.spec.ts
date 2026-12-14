import { expect, type Page } from '@playwright/test';
import { NOTICE_LEVELS, openNoticeMap, raiseNotice } from './fixtures/notice-levels';
import { NOTICE_PROBE, readyOrNotice } from './support/notice-probe';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';

// CI never collects the live specs (decision 0039), so this mock scenario proves the notice probe
// their timed() imports: against a rendered notice, and against synthetic markup where it must agree
// with their notice(page) locator.

let noise: string[];
test.beforeEach(({ page }) => {
  noise = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning')
      noise.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => {
    noise.push(`pageerror: ${String(error)}`);
  });
});
test.afterEach(() => {
  expect(noise).toEqual([]);
});

// The live specs' locator, copied verbatim: the probe must match exactly when it does.
const notice = (page: Page) =>
  page.getByRole('alert').filter({ has: page.getByRole('button', { name: '关闭提示' }) });

const probe = (page: Page) => page.evaluate<boolean>(NOTICE_PROBE);
// The exact string timed() waits for, with a step that is never ready.
const waitCondition = (page: Page) => page.evaluate<boolean>(readyOrNotice('false'));

const MAP = {
  id: 'notice-probe',
  title: '提示探针',
  createdAt: '2026-11-05T09:00:00.000Z',
  updatedAt: '2026-11-05T10:00:00.000Z',
  roots: [{ id: 'r', text: '中心主题', children: [] }],
};

test.describe('notice-probe', () => {
  test('matches a shown notice, and nothing before it or after 关闭提示', async ({ page }) => {
    await seedRecords(page, [envelopeOf(MAP)]);
    await page.goto(`/maps/${MAP.id}`);
    const root = page.locator('.react-flow__node[data-id="r"]');
    await expect(root).toBeVisible();
    expect(await probe(page)).toBe(false);
    expect(await waitCondition(page)).toBe(false);

    await root.click();
    await page.keyboard.press('Delete');
    await expect(notice(page)).toHaveText(/主根不能删除/);
    expect(await probe(page)).toBe(true);
    expect(await waitCondition(page)).toBe(true);

    await page.getByRole('button', { name: '关闭提示' }).click();
    await expect(notice(page)).toHaveCount(0);
    expect(await probe(page)).toBe(false);
    expect(await waitCondition(page)).toBe(false);
  });

  // The overlay of #680 at each level: the probe and the locator agree before, during and after it.
  for (const level of NOTICE_LEVELS) {
    test(`matches the ${level} overlay, and nothing before it or after 关闭提示`, async ({
      page,
    }) => {
      await openNoticeMap(page, level);
      expect(await probe(page)).toBe(false);
      expect(await waitCondition(page)).toBe(false);
      await expect(notice(page)).toHaveCount(0);

      await raiseNotice(page, level);
      await expect(notice(page)).toHaveAttribute('data-level', level);
      expect(await probe(page)).toBe(true);
      expect(await waitCondition(page)).toBe(true);

      await notice(page).getByRole('button', { name: '关闭提示' }).click();
      await expect(notice(page)).toHaveCount(0);
      expect(await probe(page)).toBe(false);
      expect(await waitCondition(page)).toBe(false);
    });
  }

  for (const { name, html, expected } of [
    {
      name: 'a nested button named by its text',
      html: '<div role="alert"><span><button>关闭提示</button></span></div>',
      expected: true,
    },
    {
      name: 'a role=button named by aria-labelledby',
      html: '<div role="alert"><span id="dismiss-name">关闭提示</span><div role="button" tabindex="0" aria-labelledby="dismiss-name">×</div></div>',
      expected: true,
    },
    {
      name: 'a blank aria-label falls through to the text',
      html: '<div role="alert"><button aria-label="  ">关闭提示</button></div>',
      expected: true,
    },
    {
      name: 'an alert whose button has another name',
      html: '<div role="alert">关闭提示<button>知道了</button></div>',
      expected: false,
    },
    {
      name: 'a 关闭提示 button outside any alert',
      html: '<div role="alert">提示</div><button>关闭提示</button>',
      expected: false,
    },
    {
      name: 'a hidden alert holding 关闭提示',
      html: '<div role="alert" style="display: none"><button>关闭提示</button></div>',
      expected: false,
    },
  ]) {
    test(`follows the accessible name: ${name}`, async ({ page }) => {
      await page.setContent(html);
      expect(await probe(page)).toBe(expected);
      expect((await notice(page).count()) > 0).toBe(expected);
      expect(await waitCondition(page)).toBe(expected);
    });
  }
});
