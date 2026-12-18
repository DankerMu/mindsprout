import { fireEvent, render, screen, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { ThemeProvider } from 'next-themes';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { systemScheme } from '../../../tests/support/system-scheme';
import { DropdownMenu, DropdownMenuContent } from '../ui/dropdown-menu';
import type { SessionInfo } from './session-read';
import { SessionMenuItems } from './SessionMenuItems';

// Spec responsive-viewing "Overflow menu contents" and "Theme switch in the overflow menu" (design
// D5, D13): the session menu's entries as overflow menu items, in the inline menu's order. The
// next-themes provider is configured as src/app/providers/ThemeProvider.tsx configures it.

failOnConsoleNoise();

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.removeAttribute('class');
  document.documentElement.removeAttribute('style');
});

const router = {
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  bfcacheId: 'session-menu-items',
};

function renderItems(session: SessionInfo | undefined, { themed = true } = {}) {
  const signOut = vi.fn(() => Promise.resolve());
  const menu = (
    <DropdownMenu open modal={false}>
      <DropdownMenuContent aria-label="更多">
        <SessionMenuItems session={session} signOut={signOut} failed={false} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
  render(
    <AppRouterContext value={router}>
      {themed ? (
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          storageKey="theme"
          scriptProps={{ type: 'text/plain' }}
        >
          {menu}
        </ThemeProvider>
      ) : (
        menu
      )}
    </AppRouterContext>,
  );
  return { signOut };
}

const menu = () => screen.getByRole('menu', { name: '更多' });
const radio = (name: string) => screen.getByRole('menuitemradio', { name });
const checked = () =>
  screen
    .getAllByRole('menuitemradio')
    .filter((item) => item.getAttribute('aria-checked') === 'true')
    .map((item) => item.textContent);

describe('SessionMenuItems', () => {
  it('offers nothing while no session is known', () => {
    renderItems(undefined);
    expect(menu().childElementCount).toBe(0);
  });

  it.each([true, false])('lists the entries, 管理后台 for an administrator only: %s', (isAdmin) => {
    systemScheme('light');
    renderItems({ username: 'alice', isAdmin });
    const entries = [...menu().children].map((item) =>
      item.getAttribute('role') === 'group'
        ? `${String(item.getAttribute('aria-label'))}: ${within(item as HTMLElement)
            .getAllByRole('menuitemradio')
            .map((choice) => choice.textContent)
            .join(' ')}`
        : item.textContent,
    );
    expect(entries).toStrictEqual([
      ...(isAdmin ? ['管理后台'] : []),
      '模型设置',
      '主题: 浅色 深色 跟随系统',
      '退出登录',
    ]);
    const admin = screen.queryByRole('menuitem', { name: '管理后台' });
    expect(admin?.getAttribute('href') ?? null).toBe(isAdmin ? '/admin' : null);
    expect(screen.getByRole('menuitem', { name: '模型设置' }).getAttribute('href')).toBe(
      '/settings',
    );
    expect(screen.queryByText('alice')).toBeNull();
  });

  it('sets, stores and marks each theme choice, starting from 跟随系统', () => {
    systemScheme('light');
    renderItems({ username: 'alice', isAdmin: false });
    expect(checked()).toStrictEqual(['跟随系统']);
    expect(document.documentElement.className).toBe('light');
    for (const [label, value, rootClass] of [
      ['深色', 'dark', 'dark'],
      ['浅色', 'light', 'light'],
      ['跟随系统', 'system', 'light'],
    ] as const) {
      fireEvent.click(radio(label));
      expect(checked()).toStrictEqual([label]);
      expect(localStorage.getItem('theme')).toBe(value);
      expect(document.documentElement.className).toBe(rootClass);
    }
  });

  it('marks no theme until a provider reports one', () => {
    renderItems({ username: 'alice', isAdmin: false }, { themed: false });
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(3);
    expect(checked()).toStrictEqual([]);
  });

  it('runs the shared sign-out from 退出登录', () => {
    const { signOut } = renderItems({ username: 'alice', isAdmin: false });
    fireEvent.click(screen.getByRole('menuitem', { name: '退出登录' }));
    expect(signOut).toHaveBeenCalledExactlyOnceWith();
  });
});
