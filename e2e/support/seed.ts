import { request, test, type APIRequestContext, type Page } from '@playwright/test';
import type { MindMap, MindNode } from '../../src/contexts/map/domain/types';

// Requests share the signed-in page's cookies without navigating or emitting page console noise.
export interface RawRecord {
  key: string;
  value: unknown;
}

export function envelopeOf(map: { id: string }, schemaVersion = 1): RawRecord {
  return { key: map.id, value: { schemaVersion, map } };
}

// A request context with the page's session, opened for one call and disposed after it. Reusing
// page.request's keep-alive socket after it idled to the server's 6 s close resets (#892, #896).
// Only the cookies are copied: storageState() also scripts every open page of the origin.
export async function withFreshRequest<T>(
  page: Page,
  run: (context: APIRequestContext) => Promise<T>,
): Promise<T> {
  const { baseURL } = test.info().project.use;
  if (baseURL === undefined) throw new Error('Missing Playwright baseURL');
  const context = await request.newContext({
    baseURL,
    storageState: { cookies: await page.context().cookies(), origins: [] },
  });
  try {
    return await run(context);
  } finally {
    await context.dispose();
  }
}

export async function seedRecords(page: Page, records: readonly RawRecord[]): Promise<void> {
  await withFreshRequest(page, async (context) => {
    for (const { key, value } of records) {
      const response = await context.put(`/api/maps/${encodeURIComponent(key)}`, { data: value });
      if (response.status() !== 204) {
        throw new Error(`seed: status ${String(response.status())} for key ${key}`);
      }
    }
  });
}

export async function readRecord(page: Page, key: string): Promise<unknown> {
  return withFreshRequest(page, async (context) => {
    const response = await context.get(`/api/maps/${encodeURIComponent(key)}`);
    if (response.status() === 404) return undefined;
    if (response.status() !== 200) {
      throw new Error(`read: status ${String(response.status())} for key ${key}`);
    }
    return (await response.json()) as unknown;
  });
}

export async function readRoots(page: Page, mapId: string): Promise<MindNode[]> {
  const record = (await readRecord(page, mapId)) as { map: MindMap } | undefined;
  if (record === undefined) throw new Error(`Missing map ${mapId}`);
  return record.map.roots;
}
