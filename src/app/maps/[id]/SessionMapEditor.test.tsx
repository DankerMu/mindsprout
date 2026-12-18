import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { ThemeProvider } from 'next-themes';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../../tests/support/canvas';
import { InMemoryMapRepository } from '../../../../tests/support/in-memory-map-repository';
import { mapOf, node } from '../../../../tests/support/map-domain';
import { systemScheme } from '../../../../tests/support/system-scheme';
import type { MindMap } from '../../../contexts/map/domain/types';
import { MapRepositoryProvider } from '../../providers/MapRepositoryProvider';
import { SessionMapEditor } from './SessionMapEditor';

// Task 10.2 (design D13, fixture #700 Revision 1): the editor page reads the session once and
// presents it twice, inline in the header (640 px and above) and as overflow menu entries (below
// 640 px). Both presentations share one state, so a refused 退出登录 from either shows exactly one
// alert, on its own line at the end of the header, outside the inline menu and the popup.

failOnConsoleNoise();
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.removeAttribute('class');
  document.documentElement.removeAttribute('style');
});

const MAP: MindMap = { ...mapOf(node('r', [], { text: '根' })), title: '标题A' };
const SESSION_PATH = '/api/auth/session';
const LOGOUT_PATH = '/api/auth/logout';
const LOGOUT_INIT = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' };

async function setup({ isAdmin = false, logout = 204 }: { isAdmin?: boolean; logout?: number }) {
  systemScheme('light');
  const router = {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    bfcacheId: 'session-map-editor',
  };
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    if (input === SESSION_PATH)
      return Promise.resolve(Response.json({ username: 'alice', isAdmin }));
    if (input === LOGOUT_PATH) return Promise.resolve(new Response(null, { status: logout }));
    return Promise.reject(new Error('unexpected fetch'));
  });
  vi.stubGlobal('fetch', fetch);
  const repository = new InMemoryMapRepository();
  await repository.put(MAP);
  render(
    <StrictMode>
      <AppRouterContext value={router}>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          storageKey="theme"
          scriptProps={{ type: 'text/plain' }}
        >
          <MapRepositoryProvider open={() => Promise.resolve(repository)}>
            <SessionMapEditor id={MAP.id} />
          </MapRepositoryProvider>
        </ThemeProvider>
      </AppRouterContext>
    </StrictMode>,
  );
  await screen.findByTestId('session-username');
  return { fetch, router };
}

const header = () => screen.getByRole('banner');
const inlineMenu = () => within(header()).getByTestId('session-username').parentElement;

async function openOverflow(): Promise<HTMLElement> {
  fireEvent.click(within(header()).getByRole('button', { name: '更多' }));
  return screen.findByRole('menu', { name: '更多' });
}

function entriesOf(menu: HTMLElement): (string | null)[] {
  return [...menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')].map(
    (item) => item.textContent,
  );
}

describe('SessionMapEditor', () => {
  it.each([true, false])(
    'reads the session once and offers it inline and in the overflow menu (admin %s)',
    async (isAdmin) => {
      const { fetch } = await setup({ isAdmin });
      expect(within(header()).getByTestId('session-username').textContent).toBe('alice');
      expect(within(header()).getByRole('radiogroup', { name: '主题' })).toBeTruthy();
      const menu = await openOverflow();
      expect(entriesOf(menu)).toStrictEqual([
        '对话',
        '备注',
        ...(isAdmin ? ['管理后台'] : []),
        '模型设置',
        '浅色',
        '深色',
        '跟随系统',
        '退出登录',
      ]);
      expect(fetch.mock.calls).toEqual([[SESSION_PATH]]);
    },
  );

  it('signs out from the overflow menu as the inline 退出登录 does', async () => {
    const { fetch, router } = await setup({});
    fireEvent.click(within(await openOverflow()).getByRole('menuitem', { name: '退出登录' }));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledExactlyOnceWith('/login');
    });
    expect(fetch.mock.calls).toEqual([[SESSION_PATH], [LOGOUT_PATH, LOGOUT_INIT]]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['overflow', 'inline'])(
    'shows one alert at the end of the header when 退出登录 is refused (%s)',
    async (from) => {
      const { fetch, router } = await setup({ logout: 500 });
      if (from === 'overflow') {
        fireEvent.click(within(await openOverflow()).getByRole('menuitem', { name: '退出登录' }));
      } else {
        fireEvent.click(within(header()).getByRole('button', { name: '退出登录' }));
      }
      const alert = await screen.findByRole('alert');
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(alert.textContent).toBe('请求失败，请重试');
      expect(alert.parentElement?.className).toBe('basis-full');
      expect(header().lastElementChild).toBe(alert.parentElement);
      expect(inlineMenu()?.contains(alert)).toBe(false);
      await waitFor(() => {
        expect(screen.queryByRole('menu')).toBeNull();
      });
      expect(router.push).not.toHaveBeenCalled();
      expect(fetch.mock.calls).toEqual([[SESSION_PATH], [LOGOUT_PATH, LOGOUT_INIT]]);
      // The overflow menu reopens with the session's entries still offered.
      await act(async () => {
        await Promise.resolve();
      });
      expect(entriesOf(await openOverflow())).toContain('退出登录');
    },
  );
});
