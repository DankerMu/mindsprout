import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { ListFailure } from './ListFailure';

// Design D12 and spec page-states "Status pages share one layout": the 无法读取导图列表 row.

failOnConsoleNoise();

describe('ListFailure', () => {
  it('shows the list failure under the page heading with one 重试 button', () => {
    const onRetry = vi.fn();
    render(<ListFailure onRetry={onRetry} />);

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('无法读取导图列表');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.getByText('请检查网络后重试。').tagName).toBe('P');
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['重试']);
    expect(buttons[0]?.dataset.slot).toBe('button');
    expect(screen.queryByRole('link')).toBeNull();
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('asks for the list again on 重试', () => {
    const onRetry = vi.fn();
    render(<ListFailure onRetry={onRetry} />);

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
