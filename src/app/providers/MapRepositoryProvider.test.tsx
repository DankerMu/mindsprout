import { setImmediate as drainMacrotask } from 'node:timers/promises';
import { act, render, screen } from '@testing-library/react';
import { StrictMode, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { mapOf, node } from '../../../tests/support/map-domain';
import { MapFetch } from '../../../tests/support/map-fetch';
import { heldResult } from '../../../tests/support/map-library';
import type { MapRepository } from '../../contexts/map/domain/map-repository';
import { HttpAiSource } from '../../contexts/map/infrastructure/ai/http-generate-source';
import { HttpChatHistory } from '../../contexts/map/infrastructure/persistence/http-chat-history';
import { HttpMapRepository } from '../../contexts/map/infrastructure/persistence/http-map-repository';
import { InMemoryMapRepository } from '../../../tests/support/in-memory-map-repository';
import {
  MapRepositoryProvider,
  openSessionRepository,
  useMapRepository,
  type RepositoryState,
} from './MapRepositoryProvider';

// The default session shares one HTTP server; injected opens cover failure paths.

failOnConsoleNoise();

const server = new MapFetch();
beforeEach(() => {
  vi.stubGlobal('fetch', server.fetch);
});
afterEach(() => {
  document.cookie = 'mindsprout_session_binding=; Path=/; Max-Age=0';
  vi.unstubAllGlobals();
});

interface Deferred {
  promise: Promise<MapRepository>;
  resolve(repository: MapRepository): void;
  reject(error: Error): void;
}

function deferred(): Deferred {
  let resolve: Deferred['resolve'] = () => undefined;
  let reject: Deferred['reject'] = () => undefined;
  const promise = new Promise<MapRepository>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

// Renders the provider (with the injected open, or its default) and a probe that records every
// state it is handed.
function renderProvider(
  open?: () => Promise<MapRepository>,
  wrap: (element: ReactElement) => ReactElement = (element) => element,
): RepositoryState[] {
  const seen: RepositoryState[] = [];
  function Probe() {
    const state = useMapRepository();
    seen.push(state);
    return <p data-testid="repository-state">{state.status}</p>;
  }
  const provider =
    open === undefined ? (
      <MapRepositoryProvider>
        <Probe />
      </MapRepositoryProvider>
    ) : (
      <MapRepositoryProvider open={open}>
        <Probe />
      </MapRepositoryProvider>
    );
  render(wrap(provider));
  return seen;
}

function shownState(): string | null {
  return screen.getByTestId('repository-state').textContent;
}

// The repository of the last state seen, compared by identity: two empty InMemoryMapRepository
// instances are deeply equal.
function lastRepository(seen: readonly RepositoryState[]): MapRepository | undefined {
  const last = seen.at(-1);
  return last?.status === 'ready' ? last.repository : undefined;
}

describe('MapRepositoryProvider', () => {
  it('is opening until the injected open resolves, then ready with that repository', async () => {
    const opening = deferred();
    const repository = new InMemoryMapRepository();
    const seen = renderProvider(() => opening.promise);

    expect(shownState()).toBe('opening');

    await act(async () => {
      opening.resolve(repository);
      await opening.promise;
    });

    expect(shownState()).toBe('ready');
    expect(lastRepository(seen)).toBe(repository);
    // The injected open path composes no generate source.
    expect(seen.at(-1)).toStrictEqual({ status: 'ready', repository });
  });

  it('is failed when the open rejects with a plain Error', async () => {
    const error = new Error('boom');
    const opening = deferred();
    const seen = renderProvider(() => opening.promise);

    await act(async () => {
      opening.reject(error);
      await opening.promise.catch(() => undefined);
    });

    expect(shownState()).toBe('failed');
    expect(seen.at(-1)).toStrictEqual({ status: 'failed' });
  });

  it.each([
    [
      'resolves with another repository',
      (late: Deferred) => {
        late.resolve(new InMemoryMapRepository());
      },
    ],
    [
      'rejects',
      (late: Deferred) => {
        late.reject(new Error('late failure of the discarded effect'));
      },
    ],
  ])('ignores a discarded StrictMode effect whose open %s late', async (_label, settleLate) => {
    const opens = [deferred(), deferred()];
    const live = new InMemoryMapRepository();
    let calls = 0;
    const seen = renderProvider(
      () => {
        const next = opens[calls];
        calls += 1;
        if (next === undefined) throw new Error('open was called more than twice');
        return next.promise;
      },
      (element) => <StrictMode>{element}</StrictMode>,
    );
    // StrictMode runs the open effect, cleans it up and runs it again: the first open is stale.
    expect(calls).toBe(2);
    const [stale, current] = opens as [Deferred, Deferred];

    await act(async () => {
      current.resolve(live);
      await current.promise;
    });
    await act(async () => {
      settleLate(stale);
      await stale.promise.catch(() => undefined);
    });

    expect(shownState()).toBe('ready');
    expect(lastRepository(seen)).toBe(live);
  });

  it('opens the session repository by default', async () => {
    server.authenticateAs('Alice');
    document.cookie = 'mindsprout_session_binding=QWxpY2U; Path=/';
    const seen = renderProvider();

    expect(shownState()).toBe('opening');
    // The provider subscribed to the same promise first, so its update lands inside this act.
    const session = await act(() => openSessionRepository());

    expect(shownState()).toBe('ready');
    expect(lastRepository(seen)).toBe(session.repository);
    expect(session.repository).toBeInstanceOf(HttpMapRepository);
    expect(seen.at(-1)).toStrictEqual({ status: 'ready', ...session });
    expect(session.generateSource).toBeInstanceOf(HttpAiSource);
    expect(session.chatHistory).toBeInstanceOf(HttpChatHistory);
  });

  it('throws when useMapRepository is used outside the provider', () => {
    function Orphan() {
      useMapRepository();
      return null;
    }

    expect(() => render(<Orphan />)).toThrow('useMapRepository must be used inside');
  });
});

describe('openSessionRepository', () => {
  it('returns one promise per session, resolving to a working repository', async () => {
    server.authenticateAs('Alice');
    document.cookie = 'mindsprout_session_binding=QWxpY2U; Path=/';
    const first = openSessionRepository();
    const second = openSessionRepository();
    const map = { ...mapOf(node('r', [node('a')])), id: 'session-map', title: '会话' };

    expect(second).toBe(first);
    const { repository } = await first;
    expect(repository).toBeInstanceOf(HttpMapRepository);
    expect(server.requests).toEqual([]);
    await repository.put(map);
    expect(await repository.get('session-map')).toStrictEqual(map);
    expect(server.requests.map(({ init }) => init?.method)).toEqual(['PUT', 'GET']);
  });

  it('hands out versions that wait in the repository queue with its binding', async () => {
    server.authenticateAs('Alice');
    document.cookie = 'mindsprout_session_binding=QWxpY2U; Path=/';
    const { repository, versions } = await openSessionRepository();
    if (versions === undefined) throw new Error('the session has no versions adapter');
    const map = { ...mapOf(node('r')), id: 'session-map' };
    const held = heldResult<undefined>();
    // The module-level session and server carry the requests of earlier tests.
    const earlier = server.requests.length;
    server.beforeNextMutation(() => held.promise);
    const saving = repository.put(map);
    server.respondNext(() => Response.json({ schemaVersion: 1, map }));
    const restoring = versions.restore('session-map', '7');
    await drainMacrotask();
    const beforeRelease = server.requests.length - earlier;
    held.resolve(undefined);

    expect(await Promise.all([saving, restoring])).toStrictEqual([undefined, map]);
    expect(beforeRelease).toBe(1);
    expect(
      server.requests
        .slice(earlier)
        .map(({ input, init }) => [
          input,
          init?.method,
          new Headers(init?.headers).get('x-mindsprout-session-binding'),
        ]),
    ).toStrictEqual([
      ['/api/maps/session-map', 'PUT', 'QWxpY2U'],
      ['/api/maps/session-map/versions/7/restore', 'POST', 'QWxpY2U'],
    ]);
  });
});
