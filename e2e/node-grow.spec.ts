import { mkdirSync } from 'node:fs';
import { expect, type Page, type Request } from '@playwright/test';
import type { MindMap, MindNode } from '../src/contexts/map/domain/types';
import { item, nodeAt, open, openFitted, redo, undo } from './support/context-menu';
import { collectExpectedResponses } from './support/expected-responses';
import { envelopeOf, readRecord, seedRecords } from './support/seed';
import { test } from './support/session';

const EVIDENCE = '.run/ui-evidence';
const EXPAND_TEXTS = ['展开 1', '展开 2', '展开 3'];
const REFRAME_TEXTS = ['角度 1', '角度 2', '角度 3'];
const DENSE_TARGET_ID = 'C88rm41cQi6gX7x_073nt';
const DENSE_BRANCHES = [
  { textLength: 7, childTextLengths: [26, 10, 21, 9, 10, 9] },
  { textLength: 6, childTextLengths: [18, 7, 9, 9, 11, 12, 18] },
  { textLength: 4, childTextLengths: [7, 8, 9, 7, 13, 9] },
  { textLength: 6, childTextLengths: [12, 18, 13, 12, 9, 9] },
  { textLength: 6, childTextLengths: [24, 20, 10, 9, 10] },
  { textLength: 6, childTextLengths: [18, 16, 14, 9, 8, 8] },
  { textLength: 7, childTextLengths: [12, 9, 9, 10, 8, 10] },
] as const;
mkdirSync(EVIDENCE, { recursive: true });

type GrowMode = 'append' | 'replace';
interface LeavingPut {
  schemaVersion: number;
  map: MindMap;
}
interface LeavingProbe {
  events: string[];
  puts: LeavingPut[];
}
declare global {
  interface Window {
    nodeGrowLeaving?: LeavingProbe;
  }
}

const stop = (page: Page) => page.getByRole('button', { name: '停止生成', exact: true });
const node = (page: Page, text: string) =>
  page.locator('.react-flow__node').getByRole('button', { name: text, exact: true });

function mapOf(id: string, roots: MindNode[]): MindMap {
  return {
    id,
    title: `节点生长 ${id}`,
    createdAt: '2026-12-08T00:00:00.000Z',
    updatedAt: '2026-12-08T00:00:00.000Z',
    roots,
  };
}

function denseMap(): MindMap {
  return mapOf('dense-menu', [
    {
      id: 'dense-root',
      text: '根'.repeat(13),
      children: DENSE_BRANCHES.map((branch, branchIndex) => ({
        id: branchIndex === 0 ? DENSE_TARGET_ID : `dense-branch-${String(branchIndex)}`,
        text: '枝'.repeat(branch.textLength),
        children: branch.childTextLengths.map((textLength, childIndex) => ({
          id: `dense-leaf-${String(branchIndex)}-${String(childIndex)}`,
          text: '叶'.repeat(textLength),
          children: [],
        })),
      })),
    },
  ]);
}

function expandableMap(id: string): MindMap {
  return mapOf(id, [
    {
      id: 'root',
      text: 'Root',
      children: [
        {
          id: 'a',
          text: 'A',
          children: [{ id: 'aa', text: 'AA', children: [] }],
        },
        { id: 'b', text: 'B', children: [] },
      ],
    },
    {
      id: 'floating',
      text: 'Floating',
      position: { x: 700, y: 160 },
      children: [
        {
          id: 'float-child',
          text: 'Float child',
          children: [{ id: 'float-grandchild', text: 'Float grandchild', children: [] }],
        },
      ],
    },
  ]);
}

function findNode(roots: readonly MindNode[], id: string): MindNode | undefined {
  const stack = [...roots];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) continue;
    if (current.id === id) return current;
    stack.push(...current.children);
  }
  return undefined;
}

function requireNode(roots: readonly MindNode[], id: string): MindNode {
  const result = findNode(roots, id);
  if (result === undefined) throw new Error(`Missing node ${id}`);
  return result;
}

function idsOf(roots: readonly MindNode[]): string[] {
  const ids: string[] = [];
  const stack = [...roots];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) continue;
    ids.push(current.id);
    stack.push(...current.children);
  }
  return ids;
}

function replacingChildren(
  roots: readonly MindNode[],
  targetId: string,
  children: MindNode[],
): MindNode[] {
  const replace = (current: MindNode): MindNode =>
    current.id === targetId
      ? { ...current, children }
      : { ...current, children: current.children.map(replace) };
  return roots.map(replace);
}

function expectGrownForest(
  actual: readonly MindNode[],
  before: readonly MindNode[],
  targetId: string,
  texts: readonly string[],
  mode: GrowMode,
): MindNode[] {
  const oldTarget = requireNode(before, targetId);
  const target = requireNode(actual, targetId);
  const retained = mode === 'append' ? oldTarget.children : [];
  expect(target.children.slice(0, retained.length)).toEqual(retained);
  expect(target.children).toHaveLength(retained.length + texts.length);
  const fresh = target.children.slice(retained.length);
  const freshChildren = texts.map((text, index) => {
    const child = fresh[index];
    if (child === undefined) throw new Error(`Missing fresh child ${text}`);
    expect(child).toEqual({ id: expect.any(String), text, children: [] });
    expect(child.id).not.toBe('');
    return { id: child.id, text, children: [] };
  });

  const oldIds = idsOf(before);
  const freshIds = freshChildren.map((child) => child.id);
  expect(new Set(freshIds).size).toBe(texts.length);
  for (const id of freshIds) expect(oldIds).not.toContain(id);
  const actualIds = idsOf(actual);
  expect(new Set(actualIds).size).toBe(actualIds.length);
  if (mode === 'replace') {
    for (const child of oldTarget.children) {
      for (const id of idsOf([child])) expect(actualIds).not.toContain(id);
    }
  }

  const expected = replacingChildren(before, targetId, [...retained, ...freshChildren]);
  expect(actual).toEqual(expected);
  return expected;
}

async function readRoots(page: Page, mapId: string): Promise<MindNode[]> {
  const record = (await readRecord(page, mapId)) as { map: MindMap } | undefined;
  if (record === undefined) throw new Error(`Missing map ${mapId}`);
  return record.map.roots;
}

async function loadMap(page: Page, map: MindMap): Promise<void> {
  await seedRecords(page, [envelopeOf(map)]);
  await page.goto(`/maps/${map.id}`);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await page.getByRole('button', { name: '适应画布', exact: true }).click();
  await expect(nodeAt(page, map.roots[0]?.id ?? '')).toBeVisible();
}

function growResponse(page: Page) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/ai/grow' && response.request().method() === 'POST',
  );
}

async function chooseGrow(page: Page, targetId: string, label: string): Promise<void> {
  const response = growResponse(page);
  await open(page, targetId);
  await item(page, 'AI 生长').click();
  await item(page, label).click();
  expect((await response).status()).toBe(200);
}

async function expectSettledGrow(
  page: Page,
  map: MindMap,
  targetId: string,
  texts: readonly string[],
  mode: GrowMode = 'append',
): Promise<MindNode[]> {
  for (const text of texts) await expect(node(page, text)).toBeVisible();
  await expect(stop(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '关闭提示', exact: true })).toHaveCount(0);
  const oldTarget = requireNode(map.roots, targetId);
  const expectedTexts = [
    ...(mode === 'append' ? oldTarget.children.map((child) => child.text) : []),
    ...texts,
  ];
  await expect
    .poll(async () => {
      const roots = await readRoots(page, map.id);
      return findNode(roots, targetId)?.children.map((child) => child.text) ?? [];
    })
    .toEqual(expectedTexts);
  return expectGrownForest(await readRoots(page, map.id), map.roots, targetId, texts, mode);
}

async function capture(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${EVIDENCE}/node-grow-${name}.png`, fullPage: true });
}

async function readLeavingProbe(page: Page): Promise<LeavingProbe> {
  const probe = await page.evaluate(() => window.nodeGrowLeaving);
  if (probe === undefined) throw new Error('Missing leaving probe');
  return probe;
}

test.describe('node-grow', () => {
  let noise: () => Promise<string[]>;
  test.beforeEach(({ page }) => {
    const collector = collectExpectedResponses(page, []);
    noise = () => collector.noise();
  });
  test.afterEach(async () => {
    expect(await noise()).toEqual([]);
  });

  test('Dense target menu opens without starting Grow', async ({ page }) => {
    const map = denseMap();
    const targetId = DENSE_TARGET_ID;
    expect(map.roots).toHaveLength(1);
    expect(map.roots[0]?.children).toHaveLength(7);
    expect(idsOf(map.roots)).toHaveLength(50);
    expect(map.roots[0]?.children.map((child) => child.children.length)).toEqual([
      6, 7, 6, 6, 5, 6, 6,
    ]);

    const growRequests: Request[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/ai/grow' && request.method() === 'POST')
        growRequests.push(request);
    });
    await seedRecords(page, [envelopeOf(map)]);
    await page.goto(`/maps/${map.id}`);
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();

    const viewport = page.locator('.react-flow__viewport');
    await expect
      .poll(() =>
        viewport.evaluate(
          (element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a,
        ),
      )
      .toBe(0.25);
    const canvas = await page.locator('.react-flow').boundingBox();
    if (canvas === null) throw new Error('Missing dense-map canvas');
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
    await page.mouse.wheel(0, -1000);
    await expect
      .poll(() =>
        viewport.evaluate(
          (element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a,
        ),
      )
      .toBe(1);
    await expect(nodeAt(page, targetId)).not.toBeInViewport();

    page.setDefaultTimeout(5000);
    try {
      await openFitted(page, targetId);
    } catch (error) {
      expect(growRequests).toHaveLength(0);
      throw error;
    }
    expect(growRequests).toHaveLength(0);
    await capture(page, 'dense-menu');
  });

  test('Expand appends', async ({ page }) => {
    const map = expandableMap('expand');
    await loadMap(page, map);
    await expect(undo(page)).toBeDisabled();
    await chooseGrow(page, 'root', '展开');
    await expectSettledGrow(page, map, 'root', EXPAND_TEXTS);
    await capture(page, 'expand-appends');

    await expect(undo(page)).toBeEnabled();
    await undo(page).click();
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeEnabled();
    await expect.poll(() => readRoots(page, map.id)).toEqual(map.roots);
    await expect(node(page, EXPAND_TEXTS[0] ?? '')).toHaveCount(0);
    await capture(page, 'expand-undo');
  });

  test('Expand on collapsed target distinguishes Grow from expanding children', async ({
    page,
  }) => {
    const map = expandableMap('expand-collapsed-disambiguation');
    const growRequests: Request[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/ai/grow' && request.method() === 'POST')
        growRequests.push(request);
    });
    await loadMap(page, map);

    await open(page, 'a');
    await item(page, '折叠子节点').click();
    await expect(nodeAt(page, 'aa')).toHaveCount(0);

    await open(page, 'a');
    await item(page, 'AI 生长').click();
    const expandChildren = item(page, '展开子节点');
    const growExpand = item(page, '展开');
    await expect(expandChildren).toHaveCount(1);
    await expect(expandChildren).toBeVisible();
    await expect(growExpand).toHaveCount(1);
    await expect(growExpand).toBeVisible();
    await expandChildren.click();
    await expect(nodeAt(page, 'aa')).toBeVisible();
    await expect
      .poll(async () => findNode(await readRoots(page, map.id), 'a')?.collapsed)
      .toBeUndefined();
    expect(growRequests).toHaveLength(0);

    await open(page, 'a');
    await item(page, '折叠子节点').click();
    await expect(nodeAt(page, 'aa')).toHaveCount(0);
    await expect
      .poll(async () => findNode(await readRoots(page, map.id), 'a')?.collapsed)
      .toBe(true);
    await chooseGrow(page, 'a', '展开');
    await expectSettledGrow(page, map, 'a', EXPAND_TEXTS);
    expect(growRequests).toHaveLength(1);
    await capture(page, 'expand-collapsed-disambiguation');
  });

  test('Shortcut on one node', async ({ page }) => {
    const map = expandableMap('shortcut');
    await loadMap(page, map);
    const response = growResponse(page);
    await nodeAt(page, 'root').click();
    await page.keyboard.press('ControlOrMeta+Enter');
    expect((await response).status()).toBe(200);
    await expectSettledGrow(page, map, 'root', EXPAND_TEXTS);
    await capture(page, 'shortcut');
  });

  test('Reframe replaces', async ({ page }) => {
    const map = mapOf('reframe', [
      {
        id: 'root',
        text: 'Reframe root',
        children: [
          {
            id: 'old-a',
            text: 'Old A',
            children: [{ id: 'old-aa', text: 'Old AA', children: [] }],
          },
          {
            id: 'old-b',
            text: 'Old B',
            children: [{ id: 'old-ba', text: 'Old BA', children: [] }],
          },
          {
            id: 'old-c',
            text: 'Old C',
            children: [{ id: 'old-ca', text: 'Old CA', children: [] }],
          },
        ],
      },
      {
        id: 'floating',
        text: 'Floating',
        position: { x: 700, y: 160 },
        children: [{ id: 'float-child', text: 'Float child', children: [] }],
      },
    ]);
    await loadMap(page, map);
    await chooseGrow(page, 'root', '换个角度');
    await expectSettledGrow(page, map, 'root', REFRAME_TEXTS, 'replace');
    await expect(node(page, 'Old AA')).toHaveCount(0);
    await expect(node(page, 'Float child')).toBeVisible();
    await capture(page, 'reframe');
  });

  test('Keep-all', async ({ page }) => {
    const map = mapOf('keep-all', [
      {
        id: 'root',
        text: 'mock:keep-all',
        children: [
          {
            id: 'a',
            text: 'A',
            children: [{ id: 'aa', text: 'AA', children: [] }],
          },
          { id: 'b', text: 'B', children: [] },
        ],
      },
    ]);
    await loadMap(page, map);
    const writes = new Map<Request, 'started' | 'finished' | 'failed'>();
    const failures: string[] = [];
    const isMapWrite = (request: Request) =>
      new URL(request.url()).pathname === `/api/maps/${map.id}` && request.method() === 'PUT';
    page.on('request', (request) => {
      if (isMapWrite(request)) writes.set(request, 'started');
    });
    page.on('requestfinished', (request) => {
      if (isMapWrite(request)) writes.set(request, 'finished');
    });
    page.on('requestfailed', (request) => {
      if (!isMapWrite(request)) return;
      writes.set(request, 'failed');
      failures.push(request.failure()?.errorText ?? 'unknown map PUT failure');
    });
    await chooseGrow(page, 'root', '精简');
    await expect(
      page.getByRole('alert').getByText('精简完成：没有可精简的内容', { exact: true }),
    ).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();
    await capture(page, 'keep-all');

    await page.getByRole('link', { name: '返回导图列表', exact: true }).click();
    await expect(page.getByTestId('app-ready')).toBeVisible();
    await expect
      .poll(() => [...writes.values()].filter((status) => status === 'started').length)
      .toBe(0);
    expect(failures).toEqual([]);
    expect(await readRecord(page, map.id)).toEqual(envelopeOf(map).value);
  });

  test('Floating root', async ({ page }) => {
    const map = expandableMap('floating-root');
    await loadMap(page, map);
    await chooseGrow(page, 'floating', '展开');
    await expectSettledGrow(page, map, 'floating', EXPAND_TEXTS);
    await expect(node(page, 'Float grandchild')).toBeVisible();
    await capture(page, 'floating-root');
  });

  test('Leaving during Grow', async ({ page }) => {
    const map = expandableMap('leaving');
    await page.addInitScript(() => {
      const nativeFetch = window.fetch.bind(window);
      const events: string[] = [];
      const puts: LeavingPut[] = [];
      Object.assign(window, { nodeGrowLeaving: { events, puts } });
      const decoder = new TextDecoder();
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      let output: ReadableStreamDefaultController<Uint8Array> | undefined;
      let doneTimer: number | undefined;
      let stopped = false;
      let finished = false;
      let abortRecorded = false;

      const clearDone = () => {
        if (doneTimer !== undefined) window.clearTimeout(doneTimer);
        doneTimer = undefined;
      };
      const cancelNative = () => {
        if (reader !== undefined) void reader.cancel().catch(() => undefined);
      };
      const recordMapPut = (path: string, method: string, init?: RequestInit) => {
        if (!path.startsWith('/api/maps/') || method !== 'PUT') return;
        events.push('put');
        if (typeof init?.body !== 'string') throw new Error('Expected a serialized map PUT');
        puts.push(JSON.parse(init.body) as LeavingPut);
      };
      const relayGrow = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const requestSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        const abort = () => {
          if (!abortRecorded) {
            abortRecorded = true;
            events.push('abort');
          }
          stopped = true;
          clearDone();
          if (output !== undefined && !finished) {
            finished = true;
            output.close();
          }
          cancelNative();
        };
        if (requestSignal?.aborted) abort();
        else requestSignal?.addEventListener('abort', abort, { once: true });

        const response = await nativeFetch(input, init);
        if (!response.ok || response.body === null) {
          requestSignal?.removeEventListener('abort', abort);
          return response;
        }
        const nativeReader = response.body.getReader();
        reader = nativeReader;
        let buffered = new Uint8Array();
        let heldDone = false;
        const nextFrame = (): Uint8Array | undefined => {
          for (let index = 0; index + 1 < buffered.length; index += 1) {
            if (buffered[index] !== 10 || buffered[index + 1] !== 10) continue;
            const frame = buffered.slice(0, index + 2);
            buffered = buffered.slice(index + 2);
            return frame;
          }
          return undefined;
        };
        const forward = (
          frame: Uint8Array,
          controller: ReadableStreamDefaultController<Uint8Array>,
        ) => {
          if (decoder.decode(frame).startsWith('event: done\n')) {
            heldDone = true;
            doneTimer = window.setTimeout(() => {
              doneTimer = undefined;
              if (stopped || finished) return;
              finished = true;
              controller.enqueue(frame);
              controller.close();
            }, 60_000);
          } else if (!stopped) {
            controller.enqueue(frame);
          }
        };
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            output = controller;
            try {
              while (!stopped) {
                const result = await nativeReader.read();
                if (result.done) {
                  if (buffered.length > 0) throw new Error('Incomplete Grow SSE frame');
                  if (!heldDone && !finished) {
                    finished = true;
                    controller.close();
                  }
                  return;
                }
                const combined = new Uint8Array(buffered.length + result.value.length);
                combined.set(buffered);
                combined.set(result.value, buffered.length);
                buffered = combined;
                for (let frame = nextFrame(); frame !== undefined; frame = nextFrame()) {
                  forward(frame, controller);
                }
              }
            } catch (error) {
              clearDone();
              if (!stopped && !finished) {
                finished = true;
                controller.error(error);
              }
            }
          },
          async cancel(reason) {
            stopped = true;
            clearDone();
            finished = true;
            requestSignal?.removeEventListener('abort', abort);
            await nativeReader.cancel(reason);
          },
        });
        return new Response(stream, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      };

      window.fetch = (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const path = new URL(url, window.location.href).pathname;
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
        recordMapPut(path, method, init);
        if (path === '/api/ai/grow' && method === 'POST') return relayGrow(input, init);
        return nativeFetch(input, init);
      };
    });
    await loadMap(page, map);
    await chooseGrow(page, 'root', '展开');
    for (const text of EXPAND_TEXTS) await expect(node(page, text)).toBeVisible();
    await expect(stop(page)).toBeVisible();
    expect(await readLeavingProbe(page)).toEqual({ events: [], puts: [] });
    await capture(page, 'leaving-mid-stream');

    await page.getByRole('link', { name: '返回导图列表', exact: true }).click();
    await expect(page.getByTestId('app-ready')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.nodeGrowLeaving?.puts.length ?? 0))
      .toBeGreaterThan(0);
    const probe = await readLeavingProbe(page);
    const abortIndex = probe.events.indexOf('abort');
    const firstPutIndex = probe.events.indexOf('put');
    expect(abortIndex).toBeGreaterThanOrEqual(0);
    expect(firstPutIndex).toBeGreaterThan(abortIndex);
    const put = probe.puts[0];
    if (put === undefined) throw new Error('Missing partial map PUT');
    expect(put.schemaVersion).toBe(1);
    expect(put.map.id).toBe(map.id);
    const expected = expectGrownForest(put.map.roots, map.roots, 'root', EXPAND_TEXTS, 'append');
    await expect.poll(() => readRoots(page, map.id)).toEqual(expected);

    await page.getByRole('link', { name: map.title, exact: true }).click();
    await expect(page.getByTestId('map-editor-ready')).toBeVisible();
    for (const text of ['A', 'AA', 'B', ...EXPAND_TEXTS])
      await expect(node(page, text)).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '关闭提示', exact: true })).toHaveCount(0);
    await capture(page, 'leaving-reopened');
  });
});
