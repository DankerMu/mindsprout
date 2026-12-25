import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { createMindMap } from '../src/contexts/map/domain/create-mind-map';
import { submitCredentials } from './support/credential-hydration';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, seedRecords } from './support/seed';
import { test } from './support/session';

// Spec page-states "Signed-in visitor on a public form" (design D12, fixture #668 Revision 1):
// a signed-in visitor keeps the form and sees `已登录为 <username>` and 进入导图库 above it; a
// signed-out visitor sends no session read; an ended session reads once, gets 401, shows nothing.

const SESSION_PATH = '/api/auth/session';
const LIBRARY_LINK = '进入导图库';

function sessionReads(page: Page): string[] {
  const reads: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === SESSION_PATH) reads.push(request.method());
  });
  return reads;
}

function credentialsForm(page: Page, action: '登录' | '注册') {
  return page.getByRole('form', { name: action, exact: true });
}

async function expectAboveForm(page: Page, line: string, action: '登录' | '注册') {
  const notice = page.getByText(line, { exact: true });
  await expect(notice).toBeVisible();
  const precedes = await notice.evaluate(
    (element, name) =>
      Boolean(
        element.compareDocumentPosition(
          document.querySelector(`form[aria-label="${name}"]`) ?? element,
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    action,
  );
  expect(precedes).toBe(true);
  const noticeBox = await notice.boundingBox();
  const formBox = await credentialsForm(page, action).boundingBox();
  if (!noticeBox || !formBox) throw new Error('The line or the form has no layout box');
  expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(formBox.y);
}

async function expectNoNotice(page: Page) {
  await expect(page.getByText('已登录为')).toHaveCount(0);
  await expect(page.getByRole('link', { name: LIBRARY_LINK })).toHaveCount(0);
}

test('public-form: A signed-in visit to /login shows the line and the link opens the library', async ({
  page,
  session,
}) => {
  const expected = collectExpectedResponses(page, []);
  const map = createMindMap({
    id: `signed-in-${randomUUID()}`,
    rootId: 'r',
    title: '已登录的导图',
    rootText: 'Root',
  });
  await seedRecords(page, [envelopeOf(map)]);

  await page.goto('/login');
  await expectAboveForm(page, `已登录为 ${session.username}`, '登录');
  await expect(page).toHaveURL('/login');
  const library = page.getByRole('link', { name: LIBRARY_LINK, exact: true });
  await expect(library).toHaveAttribute('href', '/');
  await page.screenshot({
    path: '.run/ui-evidence/668-login-signed-in.png',
    fullPage: true,
    caret: 'initial',
  });

  await library.click();
  await expect(page).toHaveURL('/');
  await expect(page.getByTestId('app-ready')).toBeVisible();
  await expect(page.getByRole('link', { name: map.title, exact: true })).toHaveAttribute(
    'href',
    `/maps/${map.id}`,
  );
  expect(await expected.noise()).toEqual([]);
});

test('public-form: A signed-in visit to /register keeps its address and shows the line', async ({
  page,
  session,
}) => {
  const expected = collectExpectedResponses(page, []);
  await page.goto('/register?next=%2Fsettings');
  await expectAboveForm(page, `已登录为 ${session.username}`, '注册');
  await expect(page.getByRole('link', { name: LIBRARY_LINK, exact: true })).toHaveAttribute(
    'href',
    '/',
  );
  await expect(page).toHaveURL('/register?next=%2Fsettings');
  await page.screenshot({
    path: '.run/ui-evidence/668-register-signed-in.png',
    fullPage: true,
    caret: 'initial',
  });
  expect(await expected.noise()).toEqual([]);
});

test('public-form: Signing in as bob over alice lands on the library as bob', async ({
  page,
  session,
  request,
}) => {
  const expected = collectExpectedResponses(page, []);
  const bob = `bob-${randomUUID()}`;
  // The isolated request context keeps alice's browser cookies untouched.
  const registration = await request.post('/api/auth/register', {
    data: { username: bob, password: 'pw-test' },
  });
  expect(registration.status()).toBe(201);

  await page.goto('/login');
  await expect(page.getByText(`已登录为 ${session.username}`, { exact: true })).toBeVisible();
  await submitCredentials(page, { action: '登录', username: bob, password: 'pw-test' });
  await expect(page).toHaveURL('/');
  await expect(page.getByTestId('app-ready')).toBeVisible();
  await expect(page.getByTestId('session-username')).toHaveText(bob);
  expect(await expected.noise()).toEqual([]);
});

for (const [path, action] of [
  ['/login', '登录'],
  ['/register', '注册'],
] as const) {
  test(`public-form: A signed-out visit to ${path} sends no session read and shows no line`, async ({
    page,
  }) => {
    await page.context().clearCookies();
    const expected = collectExpectedResponses(page, []);
    const reads = sessionReads(page);

    await page.goto(path);
    // The notice's mount effect runs in the same commit that marks the form hydrated.
    await expect(credentialsForm(page, action)).toHaveAttribute('data-hydrated', 'true');
    await expectNoNotice(page);
    expect(reads).toEqual([]);
    expect(await expected.noise()).toEqual([]);
  });
}

test('public-form: An ended session reads once and shows no line', async ({ page }) => {
  const saved = await page.context().cookies();
  expect((await page.request.post('/api/auth/logout', { data: {} })).status()).toBe(204);
  await page.context().addCookies(saved);
  const expected = collectExpectedResponses(page, [{ url: SESSION_PATH, status: 401 }]);
  const reads = sessionReads(page);
  const denied = page.waitForResponse(
    (response) => new URL(response.url()).pathname === SESSION_PATH,
  );

  await page.goto('/login?next=%2F');
  expect((await denied).status()).toBe(401);
  await expect(credentialsForm(page, '登录')).toHaveAttribute('data-hydrated', 'true');
  await expectNoNotice(page);
  await expect(page).toHaveURL('/login?next=%2F');
  expect(reads).toEqual(['GET']);
  expect(await expected.noise()).toEqual([]);
});
