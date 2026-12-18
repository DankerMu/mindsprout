import { act, fireEvent, render, screen } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../tests/support/canvas';
import { heldResult } from '../../tests/support/map-library';
import type { MapRepository, MapSummary } from '../contexts/map/domain/map-repository';
import { InMemoryMapRepository } from '../../tests/support/in-memory-map-repository';
import HomePage from './page';
import { MapRepositoryProvider } from './providers/MapRepositoryProvider';

failOnConsoleNoise();
afterEach(() => vi.unstubAllGlobals());

function renderHome(open: () => Promise<MapRepository>) {
  vi.stubGlobal('fetch', vi.fn().mockReturnValue(heldResult<Response>().promise));
  const router = {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    bfcacheId: 'home',
  };
  render(
    <AppRouterContext value={router}>
      <MapRepositoryProvider open={open}>
        <HomePage />
      </MapRepositoryProvider>
    </AppRouterContext>,
  );
  return router;
}

describe('MapLibraryClient composition', () => {
  it('preserves app-ready while opening and reports provider failure rather than empty', async () => {
    const opening = heldResult<MapRepository>();
    renderHome(() => opening.promise);
    expect(screen.getByTestId('app-ready')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('正在加载导图…');
    expect(screen.queryByText('还没有导图')).toBeNull();
    await act(async () => {
      opening.reject(new Error('open failed'));
      await Promise.resolve();
    });
    expect(screen.getByTestId('app-ready')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('无法读取导图列表');
    expect(screen.getByText('请检查网络后重试。')).toBeTruthy();
    expect(screen.queryByText('还没有导图')).toBeNull();
  });

  // The rejected open stays cached for the document, so 重试 asks for a fresh document.
  it('reloads the document when 重试 follows a failed open', async () => {
    const opening = heldResult<MapRepository>();
    renderHome(() => opening.promise);
    await act(async () => {
      opening.reject(new Error('open failed'));
      await Promise.resolve();
    });
    const reload = vi.fn();
    vi.stubGlobal('location', { pathname: '/', reload });
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('preserves app-ready while list is pending and when list fails', async () => {
    const pending = heldResult<MapSummary[]>();
    class UnreadableRepository extends InMemoryMapRepository {
      override list() {
        return pending.promise;
      }
    }
    renderHome(() => Promise.resolve(new UnreadableRepository()));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('app-ready')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('正在加载导图…');
    await act(async () => {
      pending.reject(new Error('list failed'));
      await Promise.resolve();
    });
    expect(screen.getByTestId('app-ready')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('无法读取导图列表');
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
  });

  it('opens the saved map through the app router without replacing the session repository', async () => {
    const repository = new InMemoryMapRepository();
    const router = renderHome(() => Promise.resolve(repository));
    await screen.findByText('还没有导图');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '新建导图' }));
      await Promise.resolve();
    });
    expect(router.push).toHaveBeenCalledTimes(1);
    const [summary] = await repository.list();
    expect(router.push).toHaveBeenCalledWith(`/maps/${summary?.id ?? ''}`);
    expect((await repository.get(summary?.id ?? ''))?.title).toBe('新导图');
  });

  // Spec page-states "Lists loading": the opening state is the shared loading presentation.
  it('shows the loading presentation while the repository opens', () => {
    renderHome(() => heldResult<MapRepository>().promise);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('正在加载导图…');
    expect(status.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
