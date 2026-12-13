import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../../tests/support/canvas';
import { MapStatus } from './MapStatus';

// Design "Fixture — issue #16": the one component for the route's non-editor states. Texts come
// from specs map-library "Stale link" / "Unreadable map" and map-persistence "Future version".

failOnConsoleNoise();

describe('MapStatus', () => {
  it.each([
    ['not-found', '找不到这张导图'],
    ['future-version', '此导图由更新版本创建'],
    ['error', '无法打开这张导图'],
  ] as const)('shows the %s message with a link back to the library', (kind, text) => {
    render(<MapStatus kind={kind} />);

    expect(screen.getByText(text)).toBeTruthy();
    const link = screen.getByRole('link', { name: '返回导图列表' });
    expect(link.getAttribute('href')).toBe('/');
  });

  // Design D12 rows: each map status is the status layout with its heading, sentence and link.
  it.each([
    ['not-found', '找不到这张导图', '它可能已被删除，或链接有误。'],
    ['error', '无法打开这张导图', '导图数据无法读取。'],
    ['future-version', '此导图由更新版本创建', '请刷新页面后重试。'],
  ] as const)('shows the %s row in the status layout', (kind, heading, sentence) => {
    render(<MapStatus kind={kind} />);

    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(heading);
    expect(screen.getByText(sentence).tagName).toBe('P');
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe('返回导图列表');
    expect(links[0]?.getAttribute('href')).toBe('/');
  });

  it('shows the loading message without a link', () => {
    render(<MapStatus kind="loading" />);

    expect(screen.getByText('正在打开…')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  // Spec page-states "Map opening": the loading state is the shared loading presentation.
  it('shows the loading state as the loading presentation inside main', () => {
    render(<MapStatus kind="loading" />);

    const status = screen.getByRole('status');
    expect(screen.getByRole('main').contains(status)).toBe(true);
    expect(status.textContent).toBe('正在打开…');
    expect(status.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
