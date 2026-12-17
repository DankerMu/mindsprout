import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'next-themes';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { systemScheme } from '../../../tests/support/system-scheme';
import { THEME_OPTIONS, ThemeSwitch } from './ThemeSwitch';

// Spec theme: "The session menu holds a three-state theme switch" (override the system, back to
// the system, the current choice is marked) and "The choice is remembered in the browser". The
// next-themes provider is configured as src/app/providers/ThemeProvider.tsx configures it; the
// app's provider sits under src/app, which nothing outside it imports. Its client-side script
// is a data block there too, so React logs nothing for it.

failOnConsoleNoise();

function renderSwitch() {
  render(
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey="theme"
      scriptProps={{ type: 'text/plain' }}
    >
      <ThemeSwitch />
    </ThemeProvider>,
  );
}

const group = () => screen.getByRole('radiogroup', { name: '主题' });
const radio = (label: string) => screen.getByRole<HTMLInputElement>('radio', { name: label });
const checkedLabels = () =>
  screen
    .getAllByRole<HTMLInputElement>('radio')
    .filter((input) => input.checked)
    .map((input) => input.labels?.[0]?.textContent);
const rootClasses = () => [...document.documentElement.classList];

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.removeAttribute('class');
  document.documentElement.removeAttribute('style');
});

describe('ThemeSwitch', () => {
  it('offers 浅色, 深色 and 跟随系统 as one radio group named 主题', () => {
    systemScheme('light');
    renderSwitch();
    expect(THEME_OPTIONS.map(({ label }) => label)).toStrictEqual(['浅色', '深色', '跟随系统']);
    const radios = Array.from(group().querySelectorAll('input'));
    expect(radios.map((input) => [input.type, input.name, input.value])).toStrictEqual([
      ['radio', 'theme', 'light'],
      ['radio', 'theme', 'dark'],
      ['radio', 'theme', 'system'],
    ]);
    expect(
      screen.getAllByRole<HTMLInputElement>('radio').map((input) => input.labels?.[0]?.textContent),
    ).toEqual(THEME_OPTIONS.map(({ label }) => label));
  });

  it('marks 跟随系统 when the browser holds no choice', () => {
    systemScheme('dark');
    renderSwitch();
    expect(checkedLabels()).toStrictEqual(['跟随系统']);
    expect(rootClasses()).toStrictEqual(['dark']);
    expect(localStorage.getItem('theme')).toBeNull();
  });

  // [choice, system setting]: each choice is made against the opposite system setting.
  it.each([
    ['浅色', 'light', 'dark'],
    ['深色', 'dark', 'light'],
  ] as const)(
    'choosing %s sets the %s class, stores it and marks it alone',
    (label, value, sys) => {
      systemScheme(sys);
      renderSwitch();
      expect(rootClasses()).toStrictEqual([sys]);
      fireEvent.click(radio(label));
      expect(rootClasses()).toStrictEqual([value]);
      expect(localStorage.getItem('theme')).toBe(value);
      expect(checkedLabels()).toStrictEqual([label]);
    },
  );

  it('back to 跟随系统 follows the system, including a change while the page is open', () => {
    localStorage.setItem('theme', 'dark');
    const system = systemScheme('light');
    renderSwitch();
    expect(checkedLabels()).toStrictEqual(['深色']);
    expect(rootClasses()).toStrictEqual(['dark']);

    fireEvent.click(radio('跟随系统'));
    expect(rootClasses()).toStrictEqual(['light']);
    expect(localStorage.getItem('theme')).toBe('system');
    expect(checkedLabels()).toStrictEqual(['跟随系统']);

    system.change('dark');
    expect(rootClasses()).toStrictEqual(['dark']);
    expect(checkedLabels()).toStrictEqual(['跟随系统']);
  });

  it('marks no state while no provider reports a theme', () => {
    render(<ThemeSwitch />);
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(checkedLabels()).toStrictEqual([]);
  });
});
