import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { NoticeOverlay } from './NoticeOverlay';

// Design D11 and the notices spec: one levelled notice as an overlay on the shared alert, with at
// most one action and the 关闭提示 control, unmounted when there is none and never on a timer.

failOnConsoleNoise();
afterEach(() => {
  vi.useRealTimers();
});

const SESSION_EXPIRED = '登录已过期，请在新标签页重新登录后继续编辑';
const noop = () => undefined;

describe('NoticeOverlay', () => {
  it('renders nothing without a notice', () => {
    const { container } = render(
      <NoticeOverlay notice={null} level={null} action={null} onDismiss={noop} />,
    );
    expect(container.childElementCount).toBe(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders nothing for a text without a level, which the store never raises', () => {
    const { container } = render(
      <NoticeOverlay notice="主根不能删除" level={null} action={null} onDismiss={noop} />,
    );
    expect(container.childElementCount).toBe(0);
  });

  it.each([
    { level: 'error', token: 'destructive', notice: '生成失败：网络连接失败，请检查网络后重试' },
    { level: 'warning', token: 'warning', notice: '主根不能删除' },
    { level: 'info', token: 'info', notice: '精简完成：没有可精简的内容' },
  ] as const)(
    'shows a $level notice with its level and $token token, its text alone in one element and the shared dismiss button',
    ({ level, token, notice }) => {
      render(<NoticeOverlay notice={notice} level={level} action={null} onDismiss={noop} />);
      const alert = screen.getByRole('alert');
      expect(alert.dataset.level).toBe(level);
      expect(alert.dataset.slot).toBe('alert');
      expect(alert.className.split(' ')).toEqual(
        expect.arrayContaining([`text-${token}`, `border-${token}`, 'pointer-events-auto']),
      );
      const text = screen.getByText(notice, { exact: true });
      expect(alert.contains(text)).toBe(true);
      expect(text.textContent).toBe(notice);
      const dismiss = screen.getByRole('button', { name: '关闭提示' });
      expect(alert.contains(dismiss)).toBe(true);
      expect(dismiss.dataset.slot).toBe('button');
      expect(dismiss.textContent).toBe('关闭');
      expect(screen.queryByRole('link')).toBeNull();
    },
  );

  it('floats at the top of its positioned container above the canvas, passing pointer events through around the alert', () => {
    render(<NoticeOverlay notice="主根不能删除" level="warning" action={null} onDismiss={noop} />);
    const alert = screen.getByRole('alert');
    const wrapper = alert.parentElement;
    if (wrapper === null) throw new Error('the alert has no positioning wrapper');
    expect(wrapper.className.split(' ')).toEqual(
      expect.arrayContaining(['pointer-events-none', 'absolute', 'top-2', 'right-56', 'z-40']),
    );
    expect(wrapper.getAttribute('aria-hidden')).toBeNull();
    expect(alert.getAttribute('aria-hidden')).toBeNull();
    expect(alert.style.visibility).toBe('');
  });

  it('wraps under a readable text width and drops below the toolbar row in a narrow canvas column', () => {
    render(<NoticeOverlay notice="主根不能删除" level="warning" action={null} onDismiss={noop} />);
    const alert = screen.getByRole('alert');
    expect(alert.parentElement?.className.split(' ')).toEqual(
      expect.arrayContaining(['@max-[26.5rem]:top-14', '@max-[26.5rem]:right-4']),
    );
    expect(alert.className.split(' ')).toContain('flex-wrap');
    expect(screen.getByText('主根不能删除', { exact: true }).className.split(' ')).toEqual(
      expect.arrayContaining(['min-w-40', 'flex-1']),
    );
  });

  it('holds the 重新登录 link inside the alert for the relogin action', () => {
    render(
      <NoticeOverlay
        notice={SESSION_EXPIRED}
        level="warning"
        action={{ kind: 'relogin' }}
        onDismiss={noop}
      />,
    );
    const alert = screen.getByRole('alert');
    const relogin = screen.getByRole('link', { name: '重新登录' });
    expect(alert.contains(relogin)).toBe(true);
    expect(relogin.getAttribute('href')).toBe('/login?next=%2F');
    expect(relogin.getAttribute('target')).toBe('_blank');
    expect(relogin.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText(SESSION_EXPIRED, { exact: true }).contains(relogin)).toBe(false);
  });

  // Task 6.5 (design D9): the undo-retry action is a shared button beside the text, no link.
  it('holds a 撤销并重试 button inside the alert for the undo-retry action that calls its handler once', () => {
    const undoRetry = vi.fn();
    const dismiss = vi.fn();
    render(
      <NoticeOverlay
        notice="生成中断：AI 服务出错，请稍后重试"
        level="error"
        action={{ kind: 'undo-retry' }}
        onDismiss={dismiss}
        onUndoRetry={undoRetry}
      />,
    );
    const alert = screen.getByRole('alert');
    const button = screen.getByRole('button', { name: '撤销并重试' });
    expect(button.textContent).toBe('撤销并重试');
    expect(alert.contains(button)).toBe(true);
    expect(button.dataset.slot).toBe('button');
    expect(screen.getByText('生成中断：AI 服务出错，请稍后重试').contains(button)).toBe(false);
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.click(button);
    expect(undoRetry).toHaveBeenCalledOnce();
    expect(dismiss).not.toHaveBeenCalled();
  });

  it('renders no 撤销并重试 for the relogin action or for no action', () => {
    const view = render(
      <NoticeOverlay
        notice={SESSION_EXPIRED}
        level="warning"
        action={{ kind: 'relogin' }}
        onDismiss={noop}
        onUndoRetry={noop}
      />,
    );
    expect(screen.getByRole('link', { name: '重新登录' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '撤销并重试' })).toBeNull();
    view.rerender(
      <NoticeOverlay
        notice="生成失败：AI 服务出错，请稍后重试"
        level="error"
        action={null}
        onDismiss={noop}
        onUndoRetry={noop}
      />,
    );
    expect(screen.queryByRole('button', { name: '撤销并重试' })).toBeNull();
  });

  it('calls onDismiss once when 关闭提示 is activated', () => {
    const dismiss = vi.fn();
    render(
      <NoticeOverlay notice="主根不能删除" level="warning" action={null} onDismiss={dismiss} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it('shows only the newer notice with its level when replaced, and unmounts when cleared', () => {
    const view = render(
      <NoticeOverlay
        notice={SESSION_EXPIRED}
        level="warning"
        action={{ kind: 'relogin' }}
        onDismiss={noop}
      />,
    );
    view.rerender(
      <NoticeOverlay
        notice="生成失败：网络连接失败，请检查网络后重试"
        level="error"
        action={null}
        onDismiss={noop}
      />,
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert').dataset.level).toBe('error');
    expect(screen.getByText('生成失败：网络连接失败，请检查网络后重试')).toBeTruthy();
    expect(screen.queryByText(SESSION_EXPIRED)).toBeNull();
    expect(screen.queryByRole('link', { name: '重新登录' })).toBeNull();

    view.rerender(<NoticeOverlay notice={null} level={null} action={null} onDismiss={noop} />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(view.container.childElementCount).toBe(0);
  });

  it('stays shown after a minute passes without interaction and starts no timer', () => {
    vi.useFakeTimers();
    const timer = vi.spyOn(globalThis, 'setTimeout');
    const interval = vi.spyOn(globalThis, 'setInterval');
    render(<NoticeOverlay notice="主根不能删除" level="warning" action={null} onDismiss={noop} />);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole('alert').textContent).toContain('主根不能删除');
    expect(timer).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
  });
});
