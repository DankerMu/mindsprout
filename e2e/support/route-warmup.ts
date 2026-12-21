import { readdirSync } from 'node:fs';
import { basename, dirname, sep } from 'node:path';
import type { APIRequestContext } from '@playwright/test';

interface Warmup {
  readonly method: 'GET' | 'OPTIONS';
  readonly path: string;
  readonly expected: number;
}

// Matches no stored record: map ids are 21-char nanoids; native-auth modes are login/register.
const PLACEHOLDER = 'warmup';

// Static, `[param]` and `(group)` segments only. Catch-alls, slots, private folders and
// intercepting segments have no single URL, so they fail the run instead of being guessed.
function urlSegment(segment: string, file: string): string | null {
  if (/^[a-z0-9][a-z0-9-]*$/i.test(segment)) return segment;
  if (/^\[[^.[\]]+\]$/.test(segment)) return PLACEHOLDER;
  if (/^\([^.()][^()]*\)$/.test(segment)) return null;
  throw new Error(`route warm-up: cannot derive a URL for segment "${segment}" in ${file}`);
}

function routeUrl(file: string): string {
  const directory = dirname(file);
  const segments = directory === '.' ? [] : directory.split(sep);
  const kept = segments.map((segment) => urlSegment(segment, file)).filter((s) => s !== null);
  return `/${kept.join('/')}`;
}

// Every page.tsx answers GET and every route.ts answers OPTIONS, derived from the files so a new
// route is warmed without an edit here.
function deriveWarmups(appDirectory: string): Warmup[] {
  const files = readdirSync(appDirectory, { recursive: true, encoding: 'utf8' }).sort();
  return files.flatMap((file): Warmup[] => {
    const name = basename(file);
    if (name === 'page.tsx') return [{ method: 'GET', path: routeUrl(file), expected: 200 }];
    if (name === 'route.ts') return [{ method: 'OPTIONS', path: routeUrl(file), expected: 204 }];
    return [];
  });
}

// Under `next dev` the first request to a route pays its compile; paying it here keeps it out of
// every test's expect timeout (#848, #852). Pages must answer unredirected; OPTIONS is answered by
// the framework once the handler module loads, so no handler code runs.
export async function warmRoutes(context: APIRequestContext, appDirectory: string): Promise<void> {
  for (const { method, path, expected } of deriveWarmups(appDirectory)) {
    const started = performance.now();
    const response = await context.fetch(path, { method, maxRedirects: 0 });
    const elapsed = Math.round(performance.now() - started);
    const status = response.status();
    process.stdout.write(`warm-up ${method} ${path} ${String(status)} ${String(elapsed)} ms\n`);
    if (status !== expected) {
      throw new Error(
        `route warm-up: ${method} ${path} expected ${String(expected)}, received ${String(status)}`,
      );
    }
  }
}
