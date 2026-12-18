import type { Page, Route } from '@playwright/test';

// Only the GET of the exact pathname is answered by `handle`; anything else goes on. The returned
// function removes this route again.
export async function routeGet(
  page: Page,
  path: string,
  handle: (route: Route) => Promise<void>,
): Promise<() => Promise<void>> {
  const matches = (url: URL) => url.pathname === path;
  const answer = (route: Route) =>
    route.request().method() === 'GET' ? handle(route) : route.fallback();
  await page.route(matches, answer);
  return () => page.unroute(matches, answer);
}

// Every GET of the pathname answers HTTP 500 until the returned function removes the route.
export function fail(page: Page, path: string): Promise<() => Promise<void>> {
  return routeGet(page, path, (route) => route.fulfill({ status: 500, body: '' }));
}
