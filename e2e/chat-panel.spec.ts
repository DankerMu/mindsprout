import { expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import type { ChatChanges, ChatEntry } from '../src/contexts/map/domain/chat-history';
import type { MindMap, MindNode } from '../src/contexts/map/domain/types';
import { readRelay, relayChat } from './support/chat-relay';
import { nodeAt, redo, undo } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { returnToLibrary, waitForSaved } from './support/save-status';
import { envelopeOf, readRoots, seedRecords, withFreshRequest } from './support/seed';
import { storageNames, test } from './support/session';
import { seedTheme } from './support/theme';

// The docked chat panel ("#583 triage" Revision 1 item 10) and the mock chat walks ("#584 triage"
// Revision 1). scripts/e2e-server.mjs forces the mock: 150 ms before each text delta and op, so a
// `mock:edit-all` turn lands its reply, add, update, delete and move at about 150 to 750 ms. Role
// names are exact: 对话 is part of 清空对话 and 停止 of 停止生成. Every test rejects any console
// error, warning or uncaught page error.

const EVIDENCE = '.run/ui-evidence';
mkdirSync(EVIDENCE, { recursive: true });
// Layout boxes are fractional; one pixel absorbs sub-pixel rounding.
const TOLERANCE = 1;
const REPLY = '好的，已按你的要求调整导图。';
const TEXT_ONLY_REPLY = '这是一条只用文字的回答。';
const NEW_IDEA = '新想法';
const NONE: ChatChanges = { added: 0, updated: 0, deleted: 0, moved: 0 };

const MAP = {
  id: 'chat-panel',
  title: '对话布局',
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  roots: [
    {
      id: 'r',
      text: '中心主题',
      children: [
        { id: 'a', text: '分支一', note: '分支一的备注', children: [] },
        { id: 'b', text: '分支二', children: [] },
      ],
    },
  ],
};

// edit-all adds under the first first-level node, rewrites the second, deletes the third and
// moves the second to the front; the floating root is outside the primary tree it reads.
const FIRST: MindNode = {
  id: 'a',
  text: '分支一',
  children: [{ id: 'aa', text: '叶一', children: [] }],
};
const SECOND: MindNode = { id: 'b', text: '分支二', children: [] };
const THIRD: MindNode = {
  id: 'c',
  text: '分支三',
  children: [{ id: 'ca', text: '叶三', children: [] }],
};
const ROOT: MindNode = { id: 'r', text: '中心主题', children: [FIRST, SECOND, THIRD] };
const FLOATING: MindNode = {
  id: 'f',
  text: '浮动主题',
  position: { x: 640, y: 360 },
  children: [],
};
const COLLAPSED: MindNode = {
  id: 'a',
  text: '分支一',
  collapsed: true,
  children: [
    { id: 'aa', text: '叶一', children: [] },
    { id: 'ab', text: '叶二', children: [] },
  ],
};
const COLLAPSED_ROOT: MindNode = { id: 'r', text: '中心主题', children: [COLLAPSED, SECOND] };
// The mock's new node; its id is server-generated.
const ADDED = { id: expect.any(String) as unknown as string, text: NEW_IDEA, children: [] };

function mapOf(id: string, roots: MindNode[]): MindMap {
  return {
    id,
    title: '对话',
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    roots,
  };
}

const toggle = (page: Page) => page.getByRole('button', { name: '对话', exact: true });
const canvas = (page: Page) => page.getByRole('region', { name: '思维导图画布', exact: true });
const panel = (page: Page) => page.getByRole('complementary', { name: '对话', exact: true });
const noteCard = (page: Page) => page.getByRole('complementary', { name: '备注', exact: true });
const messageInput = (page: Page) =>
  panel(page).getByRole('textbox', { name: '对话消息', exact: true });
const turns = (page: Page) =>
  panel(page).getByRole('list', { name: '对话记录', exact: true }).getByRole('listitem');
const nodeNamed = (page: Page, text: string) =>
  page.locator('.react-flow__node').getByRole('button', { name: text, exact: true });
const exactText = (scope: Locator, text: string) => scope.getByText(text, { exact: true });
const CLEAR_QUESTION = '确定清空这张导图的全部对话记录吗？';
const clearDialog = (page: Page) =>
  page.getByRole('alertdialog', { name: CLEAR_QUESTION, exact: true });
const clearButton = (page: Page) =>
  panel(page).getByRole('button', { name: '清空对话', exact: true });
const closeButton = (page: Page) =>
  panel(page).getByRole('button', { name: '关闭对话', exact: true });
const headerStop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });

// The panel's count line, written from the spec ("Change-count line", "Zero-change line").
function countLine({ added, updated, deleted, moved }: ChatChanges): string {
  if (added + updated + deleted + moved === 0) return '未改动导图';
  return `改动：新增 ${String(added)}，修改 ${String(updated)}，删除 ${String(deleted)}，移动 ${String(moved)}`;
}

async function box(locator: Locator) {
  const measured = await locator.boundingBox();
  if (measured === null) throw new Error('expected a rendered element');
  return measured;
}

async function capture(page: Page, name: string) {
  await page.screenshot({ path: `${EVIDENCE}/chat-panel-${name}.png`, fullPage: true });
}

function historyRead(page: Page, mapId: string) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/maps/${mapId}/chat` &&
      response.request().method() === 'GET',
  );
}

async function storedEntries(page: Page, mapId: string): Promise<ChatEntry[]> {
  return withFreshRequest(page, async (reader) => {
    const response = await reader.get(`/api/maps/${mapId}/chat`);
    expect(response.status()).toBe(200);
    return ((await response.json()) as { entries: ChatEntry[] }).entries;
  });
}

async function openEditor(page: Page, map: MindMap) {
  await seedRecords(page, [envelopeOf(map)]);
  await page.goto(`/maps/${map.id}`);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
}

// The first opening of the panel for a map reads the stored history.
async function openPanel(page: Page, mapId: string) {
  const read = historyRead(page, mapId);
  await toggle(page).click();
  const response = await read;
  expect(response.status()).toBe(200);
  await expect(panel(page)).toBeVisible();
  return response;
}

async function send(page: Page, message: string) {
  await messageInput(page).fill(message);
  await panel(page).getByRole('button', { name: '发送', exact: true }).click();
}

// Resolves in the first animation frame that renders the mock's new node. Arm it before 发送.
function firstOp(page: Page) {
  return page.waitForFunction(
    (text) => document.querySelector(`.react-flow__node [aria-label="${text}"]`) !== null,
    NEW_IDEA,
    { polling: 'raf' },
  );
}

async function expectTurn(item: Locator, message: string, reply: string, ...lines: string[]) {
  await expect(exactText(item, message)).toBeVisible();
  await expect(exactText(item, reply)).toBeVisible();
  for (const line of lines) await expect(exactText(item, line)).toBeVisible();
}

// The child texts of the primary root's first-level node `id`, as saved.
async function savedChildTexts(page: Page, mapId: string, id: string) {
  const [root] = await readRoots(page, mapId);
  return root?.children.find((child) => child.id === id)?.children.map((child) => child.text);
}

async function undoTurn(page: Page, map: MindMap) {
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect(undo(page)).toBeDisabled();
  await expect.poll(() => readRoots(page, map.id)).toEqual(map.roots);
}

const entryList = (page: Page) => panel(page).getByRole('list', { name: '对话记录', exact: true });

// At its end within the sub-pixel rounding of a layout box.
function atEnd(list: Locator): Promise<boolean> {
  return list.evaluate(
    (element, slack) => element.scrollTop + element.clientHeight >= element.scrollHeight - slack,
    TOLERANCE,
  );
}

test.describe('chat-panel', () => {
  let noise: () => Promise<string[]>;
  test.beforeEach(({ page }) => {
    const collector = collectExpectedResponses(page, []);
    noise = () => collector.noise();
  });
  test.afterEach(async () => {
    expect(await noise()).toEqual([]);
  });

  test('chat-panel docked beside a note card', async ({ page }) => {
    await seedRecords(page, [envelopeOf(MAP)]);
    await page.goto(`/maps/${MAP.id}`);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
    const fullWidth = (await box(canvas(page))).width;

    await page.locator('.react-flow__node[data-id="a"]').click();
    await expect(noteCard(page)).toBeVisible();
    await openPanel(page, MAP.id);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(messageInput(page)).toBeVisible();

    const narrowed = await box(canvas(page));
    const docked = await box(panel(page));
    const note = await box(noteCard(page));
    expect(Math.abs(narrowed.width + docked.width - fullWidth)).toBeLessThanOrEqual(TOLERANCE);
    expect(narrowed.x + narrowed.width).toBeLessThanOrEqual(docked.x + TOLERANCE);
    expect(note.x).toBeGreaterThanOrEqual(narrowed.x - TOLERANCE);
    expect(note.x + note.width).toBeLessThanOrEqual(narrowed.x + narrowed.width + TOLERANCE);
    expect(note.x + note.width).toBeLessThanOrEqual(docked.x + TOLERANCE);
    await page.screenshot({ path: `${EVIDENCE}/chat-panel.png`, fullPage: true });

    await toggle(page).click();
    await expect(panel(page)).toHaveCount(0);
    await expect
      .poll(async () => Math.abs((await box(canvas(page))).width - fullWidth))
      .toBeLessThanOrEqual(TOLERANCE);

    await toggle(page).click();
    await expect(panel(page)).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  });

  test('chat-panel reply streams in and one undo removes the turn', async ({ page }) => {
    const map = mapOf('chat-reply', [ROOT]);
    await openEditor(page, map);
    // Not the first first-level node: the mock adds there, or under the root, without a selection.
    await nodeAt(page, 'b').click();
    await openPanel(page, map.id);
    const request = page.waitForRequest(
      (sent) => new URL(sent.url()).pathname === '/api/ai/chat' && sent.method() === 'POST',
    );
    // The first frame that shows the reply also counts the new node: text arrives before the op.
    const replyFirst = page.waitForFunction(
      ({ reply, text }) =>
        document.querySelector('ol[aria-label="对话记录"]')?.textContent.includes(reply) ===
          true && {
          nodes: document.querySelectorAll(`.react-flow__node [aria-label="${text}"]`).length,
        },
      { reply: REPLY, text: NEW_IDEA },
      { polling: 'raf' },
    );
    await send(page, '你好');
    expect(((await request).postDataJSON() as { selectedIds: string[] }).selectedIds).toEqual([
      'b',
    ]);
    await expect(messageInput(page)).toHaveValue('');
    await expect(exactText(turns(page).last(), '你好')).toBeVisible();
    expect(((await (await replyFirst).jsonValue()) as { nodes: number }).nodes).toBe(0);

    await expect(nodeNamed(page, NEW_IDEA)).toBeVisible();
    await expect(turns(page)).toHaveCount(1);
    await expectTurn(turns(page).first(), '你好', REPLY, countLine({ ...NONE, added: 1 }));
    await expect
      .poll(() => readRoots(page, map.id))
      .toEqual([{ ...ROOT, children: [FIRST, { ...SECOND, children: [ADDED] }, THIRD] }]);
    await capture(page, 'reply');

    await undoTurn(page, map);
    await expect(nodeNamed(page, NEW_IDEA)).toHaveCount(0);
    await expect(turns(page)).toHaveCount(1);
  });

  // A completed turn leaves focus in the input, so the canvas keys there edit no node.
  test('chat-panel focuses the message input after a turn', async ({ page }) => {
    const map = mapOf('chat-focus', [ROOT]);
    const aiRequests: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/ai/')) aiRequests.push(path);
    });
    await openEditor(page, map);
    await nodeAt(page, 'b').click();
    await openPanel(page, map.id);
    await send(page, '你好');
    await expectTurn(turns(page).first(), '你好', REPLY, countLine({ ...NONE, added: 1 }));
    await expect(messageInput(page)).toBeFocused();
    const nodes = page.locator('.react-flow__node');
    const count = await nodes.count();
    for (const key of ['Backspace', 'Enter', 'ControlOrMeta+Enter', 'Tab'])
      await page.keyboard.press(key);
    await expect(messageInput(page)).not.toBeFocused();
    await capture(page, 'focus-keys');
    await expect(nodes).toHaveCount(count);
    expect(aiRequests).toEqual(['/api/ai/status', '/api/ai/chat']);

    await undoTurn(page, map);
    expect(aiRequests).toEqual(['/api/ai/status', '/api/ai/chat']);
  });

  test('chat-panel adds under a collapsed node and one undo collapses it again', async ({
    page,
  }) => {
    const map = mapOf('chat-collapsed', [COLLAPSED_ROOT]);
    await openEditor(page, map);
    await expect(nodeAt(page, 'aa')).toHaveCount(0);
    await nodeAt(page, 'a').click();
    await openPanel(page, map.id);
    await send(page, '你好');
    await expectTurn(turns(page).first(), '你好', REPLY, countLine({ ...NONE, added: 1 }));
    await expect(nodeAt(page, 'aa')).toBeVisible();
    await expect(nodeAt(page, 'ab')).toBeVisible();
    await expect(nodeNamed(page, NEW_IDEA)).toBeVisible();
    await expect
      .poll(async () => (await readRoots(page, map.id))[0]?.children[0])
      .toEqual({ id: 'a', text: '分支一', children: [...COLLAPSED.children, ADDED] });
    expect((await readRoots(page, map.id))[0]?.children[0]?.collapsed).toBeUndefined();
    await capture(page, 'collapsed-expanded');

    await undoTurn(page, map);
    await expect(nodeAt(page, 'aa')).toHaveCount(0);
    await expect(nodeAt(page, 'ab')).toHaveCount(0);
    await expect(nodeNamed(page, NEW_IDEA)).toHaveCount(0);
    await capture(page, 'collapsed-undone');
  });

  test('chat-panel mock:text-only leaves the map and the undo stack unchanged', async ({
    page,
  }) => {
    const map = mapOf('chat-text-only', [COLLAPSED_ROOT]);
    await openEditor(page, map);
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();
    await nodeAt(page, 'a').click();
    await openPanel(page, map.id);
    await send(page, 'mock:text-only');
    await expectTurn(turns(page).first(), 'mock:text-only', TEXT_ONLY_REPLY, '未改动导图');
    await expect(messageInput(page)).toBeEnabled();
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();
    await expect(nodeAt(page, 'aa')).toHaveCount(0);
    await expect(nodeNamed(page, NEW_IDEA)).toHaveCount(0);
    expect(await readRoots(page, map.id)).toEqual(map.roots);
    await capture(page, 'text-only');
  });

  test('chat-panel mock:edit-all applies one op of each kind and saves the map', async ({
    page,
  }) => {
    const map = mapOf('chat-edit-all', [ROOT, FLOATING]);
    await openEditor(page, map);
    await openPanel(page, map.id);
    await send(page, 'mock:edit-all');
    const line = countLine({ added: 1, updated: 1, deleted: 1, moved: 1 });
    await expectTurn(turns(page).first(), 'mock:edit-all', REPLY, line);
    const edited = [
      {
        ...ROOT,
        children: [
          { ...SECOND, text: '改写的想法' },
          { ...FIRST, children: [...FIRST.children, ADDED] },
        ],
      },
      FLOATING,
    ];
    await expect.poll(() => readRoots(page, map.id)).toEqual(edited);
    await expect(nodeNamed(page, '改写的想法')).toBeVisible();
    await expect(nodeAt(page, 'c')).toHaveCount(0);
    await page.getByRole('button', { name: '适应画布', exact: true }).click();
    await expect(nodeAt(page, 'f')).toBeInViewport();
    await capture(page, 'edit-all');

    await undoTurn(page, map);
    await expect(nodeAt(page, 'c')).toBeVisible();
    await expect(nodeNamed(page, NEW_IDEA)).toHaveCount(0);
    await expect(turns(page)).toHaveCount(1);
    await expect(exactText(turns(page).first(), line)).toBeVisible();
  });

  test('chat-panel reload lists the stored turns and 清空对话 empties them', async ({ page }) => {
    const map = mapOf('chat-reload', [ROOT]);
    await openEditor(page, map);
    await openPanel(page, map.id);
    const added = countLine({ ...NONE, added: 1 });
    await send(page, '你好');
    await expectTurn(turns(page).nth(0), '你好', REPLY, added);
    await send(page, 'mock:text-only');
    await expectTurn(turns(page).nth(1), 'mock:text-only', TEXT_ONLY_REPLY, '未改动导图');
    await expect
      .poll(async () => (await readRoots(page, map.id))[0]?.children.map((child) => child.text))
      .toEqual(['分支一', '分支二', '分支三', NEW_IDEA]);

    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(nodeNamed(page, NEW_IDEA)).toBeVisible();
    await openPanel(page, map.id);
    await expect(turns(page)).toHaveCount(2);
    await expectTurn(turns(page).nth(0), '你好', REPLY, added);
    await expectTurn(turns(page).nth(1), 'mock:text-only', TEXT_ONLY_REPLY, '未改动导图');
    await capture(page, 'history-reloaded');

    await panel(page).getByRole('button', { name: '清空对话', exact: true }).click();
    const cleared = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/maps/${map.id}/chat` &&
        response.request().method() === 'DELETE',
    );
    await clearDialog(page).getByRole('button', { name: '清空', exact: true }).click();
    expect((await cleared).status()).toBe(204);
    await expect(turns(page)).toHaveCount(0);
    await expect(nodeNamed(page, NEW_IDEA)).toBeVisible();
    await capture(page, 'cleared');

    await page.reload();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    expect(await (await openPanel(page, map.id)).json()).toEqual({ entries: [], hasMore: false });
    await expect(turns(page)).toHaveCount(0);
  });

  test('chat-panel stop mid-turn shows the turn as stopped after reload', async ({ page }) => {
    const map = mapOf('chat-stop', [ROOT]);
    await openEditor(page, map);
    await openPanel(page, map.id);
    const applied = firstOp(page);
    await send(page, 'mock:wait-after-1');
    await applied;
    await panel(page).getByRole('button', { name: '停止', exact: true }).click();

    await expect(exactText(turns(page).first(), '已停止')).toBeVisible();
    await expect(
      turns(page)
        .first()
        .getByText(/^(改动：|未改动导图)/),
    ).toHaveCount(0);
    await expect(nodeNamed(page, NEW_IDEA)).toBeVisible();
    await expect(page.getByRole('button', { name: '关闭提示', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
    await expect(messageInput(page)).toBeEnabled();
    await expect.poll(() => savedChildTexts(page, map.id, 'a')).toEqual(['叶一', NEW_IDEA]);
    // Storing runs after the server sees the abort; the ops it had sent are the counts.
    await expect.poll(async () => (await storedEntries(page, map.id)).length).toBe(1);
    const [stored] = await storedEntries(page, map.id);
    if (stored?.kind !== 'turn') throw new Error('expected one stored turn');
    expect(stored.status).toBe('stopped');
    expect(stored.changes.added).toBe(1);

    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(nodeNamed(page, NEW_IDEA)).toBeVisible();
    await openPanel(page, map.id);
    await expect(turns(page)).toHaveCount(1);
    await expect(exactText(turns(page).first(), '已停止')).toBeVisible();
    await expect(exactText(turns(page).first(), countLine(stored.changes))).toBeVisible();
    await capture(page, 'stopped-reloaded');
  });

  test('chat-panel leaving during chat keeps the applied edit', async ({ page }) => {
    const map = mapOf('chat-leave', [ROOT]);
    await page.addInitScript(relayChat);
    await seedRecords(page, [envelopeOf(map)]);
    // Enter through the library, so going back to it needs no first compile of the route.
    await page.goto('/');
    await expect(page.getByTestId('app-ready')).toBeVisible();
    await page.getByRole('link', { name: map.title, exact: true }).click();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await openPanel(page, map.id);
    const applied = firstOp(page);
    await send(page, 'mock:edit-all');
    await applied;
    // The server has sent the whole turn; the relay holds everything after the first op.
    await expect.poll(() => readRelay(page)).toEqual(['done']);
    await page.getByRole('link', { name: '返回导图列表', exact: true }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByTestId('app-ready')).toBeVisible();
    await expect
      .poll(() => readRoots(page, map.id))
      .toEqual([
        { ...ROOT, children: [{ ...FIRST, children: [...FIRST.children, ADDED] }, SECOND, THIRD] },
      ]);
    // Unmount stops the turn before it flushes the map.
    expect(await readRelay(page)).toEqual(['done', 'abort', 'put']);

    await page.getByRole('link', { name: map.title, exact: true }).click();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await expect(nodeNamed(page, NEW_IDEA)).toBeVisible();
    await expect(nodeNamed(page, '分支三')).toBeVisible();
  });

  test('chat-panel list follows the newest turn', async ({ page }) => {
    const map = mapOf('chat-scroll', [ROOT]);
    await openEditor(page, map);
    await openPanel(page, map.id);
    const lines = Array.from({ length: 10 }, (_, line) => `第 ${String(line + 1)} 行`);
    for (const turn of [0, 1, 2]) {
      await send(page, [`第 ${String(turn + 1)} 轮`, ...lines].join('\n'));
      await expect(
        exactText(turns(page).nth(turn), countLine({ ...NONE, added: 1 })),
      ).toBeVisible();
    }

    // The relay holds the next turn after its first op, so the session stays open.
    await page.addInitScript(relayChat);
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    await openPanel(page, map.id);
    await expect(turns(page)).toHaveCount(3);
    const list = entryList(page);
    expect(
      await list.evaluate((element) => element.scrollHeight > element.clientHeight * 1.5),
    ).toBe(true);
    await expect.poll(() => atEnd(list)).toBe(true);
    await capture(page, 'scroll-opened');

    await list.evaluate((element) => {
      element.scrollTop = 0;
    });
    expect(await atEnd(list)).toBe(false);
    const applied = firstOp(page);
    await send(page, ['第 4 轮', ...lines].join('\n'));
    await applied;
    await expect.poll(() => readRelay(page)).toEqual(['done']);
    await expect(exactText(turns(page).last(), REPLY)).toBeInViewport();
    expect(await atEnd(list)).toBe(true);

    await toggle(page).click();
    await expect(panel(page)).toHaveCount(0);
    await toggle(page).click();
    const pending = turns(page).last();
    await expect(exactText(pending, REPLY)).toBeInViewport();
    await expect(pending.getByText('第 4 轮', { exact: false })).toBeInViewport();
    await expect.poll(() => atEnd(entryList(page))).toBe(true);
    await capture(page, 'scroll-reopened');
  });

  // Task 8.2: the panel header (design D7). Every map here is titled 对话, so the heading is
  // looked up inside the panel.
  test('chat-panel header shows 对话 and 关闭对话, which closes it onto the canvas', async ({
    page,
  }) => {
    const map = mapOf('chat-header', [ROOT]);
    await openEditor(page, map);
    await openPanel(page, map.id);
    const heading = panel(page).getByRole('heading', { name: '对话', exact: true, level: 2 });
    await expect(heading).toBeVisible();
    await expect(closeButton(page)).toBeVisible();
    expect((await box(heading)).y).toBeLessThan((await box(entryList(page))).y);

    await closeButton(page).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(canvas(page)).toBeFocused();
    await toggle(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  });

  // The relay holds the turn after its first op, so the session is still running when it closes.
  test('chat-panel 关闭对话 during a chat session keeps it running with 停止生成', async ({
    page,
  }) => {
    const map = mapOf('chat-close-running', [ROOT]);
    await page.addInitScript(relayChat);
    await openEditor(page, map);
    await openPanel(page, map.id);
    const applied = firstOp(page);
    await send(page, 'mock:edit-all');
    await applied;
    await expect.poll(() => readRelay(page)).toEqual(['done']);

    await closeButton(page).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(canvas(page)).toBeFocused();
    await expect(headerStop(page)).toBeVisible();
    await expect(nodeNamed(page, NEW_IDEA)).toBeVisible();
    expect(await readRelay(page)).toEqual(['done']);

    await toggle(page).click();
    await expect(exactText(turns(page).last(), REPLY)).toBeVisible();
    await expect(panel(page).getByRole('button', { name: '停止', exact: true })).toBeVisible();
    await expect(headerStop(page)).toBeVisible();
    await headerStop(page).click();
    await expect(headerStop(page)).toHaveCount(0);
    await expect(exactText(turns(page).last(), '已停止')).toBeVisible();
    await expect.poll(() => readRelay(page)).toContain('abort');
  });

  // Design D14: modal over the whole page, so the outside presses hit the backdrop at the
  // controls' places; the panel stays open behind it.
  test('chat-panel 清空对话 confirms through the shared dialog', async ({ page }) => {
    const map = mapOf('chat-clear-dialog', [ROOT]);
    const sent: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      const history = path === `/api/maps/${map.id}/chat` && request.method() === 'DELETE';
      if (history || path.startsWith('/api/ai/')) sent.push(`${request.method()} ${path}`);
    });
    await openEditor(page, map);
    await openPanel(page, map.id);
    for (const turn of [0, 1]) {
      await send(page, 'mock:text-only');
      await expect(exactText(turns(page).nth(turn), '未改动导图')).toBeVisible();
    }
    await messageInput(page).fill('不会发送');
    const toggleBox = await box(toggle(page));
    const sendBox = await box(panel(page).getByRole('button', { name: '发送', exact: true }));
    sent.length = 0;

    await clearButton(page).click();
    const dialog = clearDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button')).toHaveText(['取消', '清空']);
    await expect
      .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);
    const topmost = await dialog.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const hit = document.elementFromPoint(left + width / 2, top + height / 2);
      return hit !== null && element.contains(hit);
    });
    expect(topmost).toBe(true);
    for (const target of [toggleBox, sendBox])
      await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
    await expect(dialog).toBeVisible();
    await expect(page.locator('aside[aria-label="对话"]')).toBeVisible();
    await expect(page.locator('header button[aria-pressed="true"]')).toHaveText('对话');
    expect(sent).toEqual([]);

    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(clearButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(clearButton(page)).toBeFocused();
    await expect(turns(page)).toHaveCount(2);
    await expect(messageInput(page)).toHaveValue('不会发送');
    expect(sent).toEqual([]);

    await clearButton(page).click();
    const cleared = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/maps/${map.id}/chat` &&
        response.request().method() === 'DELETE',
    );
    await dialog.getByRole('button', { name: '清空', exact: true }).click();
    expect((await cleared).status()).toBe(204);
    await expect(dialog).toHaveCount(0);
    await expect(turns(page)).toHaveCount(0);
    expect(sent).toEqual([`DELETE /api/maps/${map.id}/chat`]);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`Empty chat guide on a new account (${theme})`, async ({ page }) => {
      await seedTheme(page, theme);
      let requests = 0;
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/api/ai/chat') requests++;
      });
      const noTour = async (target: Locator) => {
        await expect(
          page.locator(
            'dialog[open], [role="dialog"], [role="alertdialog"], [data-slot$="-overlay"], [role="tooltip"], mark, [data-highlighted]',
          ),
        ).toHaveCount(0);
        // No extra layer intercepts a press on the guide.
        await target.click({ trial: true });
      };
      await page.goto('/');
      const library = page.getByRole('heading', { name: '还没有导图' });
      await expect(library).toBeVisible();
      await noTour(library);
      const before = await storageNames(page);
      const create = page.getByRole('button', { name: '新建导图', exact: true });
      await create.click();
      await expect(page.getByTestId('map-editor-ready')).toBeVisible();
      const first = page.url();
      const canvasGuide = page.getByRole('heading', { name: '开始方式' });
      await expect(canvasGuide).toBeVisible();
      await noTour(canvasGuide);
      await toggle(page).click();
      const guide = page.getByRole('group', { name: '可以这样问：' });
      const text = '这张导图还缺哪些方面？';
      const example = guide.getByRole('button', { name: text });
      await expect(guide).toBeVisible();
      await noTour(example);
      await expect(page.locator('html')).toHaveClass(theme);
      await capture(page, '746-guide-' + theme);
      await example.click();
      await expect(messageInput(page)).toHaveValue(text);
      await expect(messageInput(page)).toBeFocused();
      await expect(guide).toBeVisible();
      await expect(turns(page)).toHaveCount(0);
      expect(requests).toBe(0);
      expect(await storageNames(page)).toEqual(before);
      await panel(page).getByRole('button', { name: '发送' }).click();
      await expectTurn(turns(page).first(), text, REPLY, countLine({ ...NONE, added: 1 }));
      await expect(guide).toHaveCount(0);
      expect(requests).toBe(1);
      await waitForSaved(page);
      await returnToLibrary(page).click();
      await create.click();
      await expect(page.getByTestId('map-editor-ready')).toBeVisible();
      expect(page.url()).not.toBe(first);
      await toggle(page).click();
      await expect(guide).toBeVisible();
      expect(await storageNames(page)).toEqual(before);
      await page.reload();
      await expect(page.getByTestId('map-editor-ready')).toBeVisible();
      await toggle(page).click();
      await expect(guide).toBeVisible();
      expect(await storageNames(page)).toEqual(before);

      await page.setViewportSize({ width: 390, height: 844 });
      const drawer = page.getByRole('dialog', { name: '对话', exact: true });
      await expect(drawer).toBeVisible();
      await expect(drawer.getByRole('textbox', { name: '对话消息' })).toBeFocused();
      await expect(example).toBeInViewport();
      await capture(page, '746-guide-narrow-' + theme);
      await example.press('Enter');
      const input = drawer.getByRole('textbox', { name: '对话消息' });
      await expect(input).toHaveValue(text);
      await expect(input).toBeFocused();
      expect(requests).toBe(1);
    });

    test(`chat-panel header and clear dialog on the tokens (${theme})`, async ({ page }) => {
      await seedTheme(page, theme);
      const map = mapOf(`chat-theme-${theme}`, [ROOT]);
      await openEditor(page, map);
      await expect(page.locator('html')).toHaveClass(theme);
      await openPanel(page, map.id);
      await send(page, 'mock:text-only');
      await expectTurn(turns(page).first(), 'mock:text-only', TEXT_ONLY_REPLY, '未改动导图');
      // The tokens resolve through a probe, so both sides share one serialisation.
      const colours = await panel(page).evaluate((element) => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'var(--background)';
        probe.style.color = 'var(--border)';
        document.body.append(probe);
        const token = getComputedStyle(probe);
        const style = getComputedStyle(element);
        const result = {
          background: style.backgroundColor === token.backgroundColor,
          border: style.borderLeftColor === token.color && style.borderLeftWidth === '1px',
        };
        probe.remove();
        return result;
      });
      expect(colours).toEqual({ background: true, border: true });
      await page.screenshot({ path: `${EVIDENCE}/695-chat-panel-${theme}.png`, fullPage: true });

      await clearButton(page).click();
      await expect(clearDialog(page)).toBeVisible();
      await page.screenshot({
        path: `${EVIDENCE}/695-chat-clear-dialog-${theme}.png`,
        fullPage: true,
      });
      await page.keyboard.press('Escape');
      await expect(clearDialog(page)).toHaveCount(0);
    });
  }
});
