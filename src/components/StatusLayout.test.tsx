import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../tests/support/canvas';
import { LibraryLink, StatusLayout } from './StatusLayout';
import { Button } from './ui/button';

// Design D12 and spec page-states "Status pages share one layout": a heading, one sentence and
// one action. Texts below are the 找不到这张导图 and 无权访问 rows of the D12 table.

failOnConsoleNoise();

describe('StatusLayout', () => {
  it('shows a top-level heading, the sentence and the link back to the library', () => {
    render(
      <StatusLayout
        heading="找不到这张导图"
        sentence="它可能已被删除，或链接有误。"
        action={<LibraryLink />}
      />,
    );

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('找不到这张导图');
    expect(screen.getByText('它可能已被删除，或链接有误。').tagName).toBe('P');
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe('返回导图列表');
    expect(links[0]?.getAttribute('href')).toBe('/');
  });

  it('nests under a page heading at level 2 and leaves the action to the page', () => {
    render(<StatusLayout headingLevel={2} heading="无权访问" sentence="当前账号不是管理员。" />);

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('无权访问');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.getByText('当前账号不是管理员。').tagName).toBe('P');
    expect(screen.queryByRole('link')).toBeNull();
  });

  // The 无法读取导图列表 row: its action is a button, not a link.
  it('takes a button as its action', () => {
    const onClick = vi.fn();
    render(
      <StatusLayout
        headingLevel={2}
        heading="无法读取导图列表"
        sentence="请检查网络后重试。"
        action={<Button onClick={onClick}>重试</Button>}
      />,
    );

    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('renders the heading text in exactly one element', () => {
    const { container } = render(
      <StatusLayout heading="无权访问" sentence="当前账号不是管理员。" action={<LibraryLink />} />,
    );

    const holders = [...container.querySelectorAll('*')].filter((element) =>
      [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.includes('无权访问'),
      ),
    );
    expect(holders.map((element) => element.tagName)).toStrictEqual(['H1']);
  });
});
