import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../../tests/support/canvas';
import MapEditorLoading from './loading';

// Spec page-states "Map opening": while the /maps/[id] segment loads, the route shows the loading
// presentation with 正在打开…, the same markup as the editor's own loading state.

failOnConsoleNoise();

it('shows the loading presentation with 正在打开… and no link', () => {
  render(<MapEditorLoading />);

  const status = screen.getByRole('status');
  expect(screen.getByRole('main').contains(status)).toBe(true);
  expect(status.textContent).toBe('正在打开…');
  expect(status.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  expect(screen.queryByRole('link')).toBeNull();
});
