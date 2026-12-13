import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../../tests/support/canvas';
import MapEditorError from './error';

// Spec map-library "Unreadable map" and page-states "Status pages share one layout": a
// render-time throw on /maps/[id] shows the 无法打开这张导图 row of design D12.

failOnConsoleNoise();

it('shows the unreadable-map status layout for a render-time throw', () => {
  render(<MapEditorError />);

  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('无法打开这张导图');
  expect(screen.getByText('导图数据无法读取。')).toBeTruthy();
  expect(screen.getByRole('link', { name: '返回导图列表' }).getAttribute('href')).toBe('/');
  expect(screen.getAllByRole('link')).toHaveLength(1);
});
