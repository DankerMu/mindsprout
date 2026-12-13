import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../tests/support/canvas';
import NotFound from './not-found';

// Spec page-states "Unknown routes show a localized not-found page" and the 找不到页面 row of
// design D12: the status layout with its heading, sentence and the one link to the library, the
// same for every visitor.

failOnConsoleNoise();

it('shows the 找不到页面 row with one link to the library and no session menu', () => {
  render(<NotFound />);

  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('找不到页面');
  expect(screen.getByText('链接可能有误，或页面已被移除。').tagName).toBe('P');
  const links = screen.getAllByRole('link');
  expect(links).toHaveLength(1);
  expect(links[0]?.textContent).toBe('返回导图列表');
  expect(links[0]?.getAttribute('href')).toBe('/');
  expect(screen.queryByTestId('session-username')).toBeNull();
});
