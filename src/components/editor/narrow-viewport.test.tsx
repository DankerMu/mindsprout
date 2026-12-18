import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { systemScheme } from '../../../tests/support/system-scheme';
import { useNarrowViewport } from './narrow-viewport';

// The one breakpoint of design D13 in JS: below 640 px (Tailwind's `sm`, 40rem) the viewport is
// narrow. The server has no viewport and renders the desktop layout.

failOnConsoleNoise();
afterEach(() => {
  vi.unstubAllGlobals();
});

function Probe() {
  return <span data-testid="layout">{useNarrowViewport() ? 'narrow' : 'wide'}</span>;
}
const layout = () => screen.getByTestId('layout').textContent;

it('reads a viewport of 640 px and wider as wide', () => {
  systemScheme('light', false);
  render(<Probe />);
  expect(layout()).toBe('wide');
});

it('reads a viewport below 640 px as narrow', () => {
  systemScheme('light', true);
  render(<Probe />);
  expect(layout()).toBe('narrow');
});

it('follows the viewport across the breakpoint in both directions', () => {
  const viewport = systemScheme('light', false);
  render(<Probe />);
  viewport.resize(true);
  expect(layout()).toBe('narrow');
  viewport.resize(false);
  expect(layout()).toBe('wide');
});

it('renders the wide layout on the server', () => {
  systemScheme('light', true);
  expect(renderToString(<Probe />)).toBe('<span data-testid="layout">wide</span>');
});

it('runs the crossing callback on each crossing, before the layout it crosses into renders', () => {
  const viewport = systemScheme('light', true);
  const seen: string[] = [];
  function Crossing() {
    const narrow = useNarrowViewport(() => {
      seen.push(`cross from ${screen.getByTestId('layout').textContent}`);
    });
    return <span data-testid="layout">{narrow ? 'narrow' : 'wide'}</span>;
  }
  render(<Crossing />);
  expect(seen).toEqual([]);
  viewport.resize(false);
  viewport.resize(true);
  expect(seen).toEqual(['cross from narrow', 'cross from wide']);
  expect(layout()).toBe('narrow');
});
