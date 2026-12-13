import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { Button } from './button';

failOnConsoleNoise();

describe('Button', () => {
  it('renders the outline variant at the default size as a native type="button"', () => {
    render(<Button>撤销</Button>);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: '撤销' });
    expect(button.tagName).toBe('BUTTON');
    expect(button.type).toBe('button');
    expect(button.dataset.slot).toBe('button');
    expect(button.className.split(' ')).toEqual(
      expect.arrayContaining(['border-border', 'bg-background', 'hover:bg-muted', 'h-8', 'px-2.5']),
    );
  });

  it('renders the default variant filled with the primary token for a form submit', () => {
    render(
      <Button variant="default" type="submit">
        登录
      </Button>,
    );
    const button = screen.getByRole<HTMLButtonElement>('button', { name: '登录' });
    expect(button.type).toBe('submit');
    const classes = button.className.split(' ');
    expect(classes).toEqual(
      expect.arrayContaining(['bg-primary', 'text-primary-foreground', 'hover:bg-primary/80']),
    );
    expect(classes).not.toContain('bg-background');
  });

  it('lets a caller class win over a conflicting variant class', () => {
    render(<Button className="h-10">适应画布</Button>);
    const classes = screen.getByRole('button', { name: '适应画布' }).className.split(' ');
    expect(classes).toContain('h-10');
    expect(classes).not.toContain('h-8');
  });

  it('is natively disabled and ignores clicks and keys while disabled', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        重做
      </Button>,
    );
    const button = screen.getByRole<HTMLButtonElement>('button', { name: '重做' });
    expect(button.disabled).toBe(true);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    await user.click(button);
    await user.tab();
    expect(document.activeElement).not.toBe(button);
    await user.keyboard('{Enter} ');
    expect(onClick).not.toHaveBeenCalled();
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('activates on %s like a native button, as a click with detail 0', async (_key, keys) => {
    const user = userEvent.setup();
    const details: number[] = [];
    render(<Button onClick={(event) => details.push(event.detail)}>撤销</Button>);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '撤销' }));
    await user.keyboard(keys);
    expect(details).toEqual([0]);
  });

  it('forwards pointer handlers, which the history buttons rely on', async () => {
    const user = userEvent.setup();
    const onPointerDown = vi.fn();
    const onPointerCancel = vi.fn();
    const details: number[] = [];
    render(
      <Button
        onPointerDown={onPointerDown}
        onPointerCancel={onPointerCancel}
        onClick={(event) => details.push(event.detail)}
      >
        撤销
      </Button>,
    );
    const button = screen.getByRole('button', { name: '撤销' });
    await user.click(button);
    expect(onPointerDown).toHaveBeenCalledTimes(1);
    expect(details).toEqual([1]);
    fireEvent.pointerCancel(button);
    expect(onPointerCancel).toHaveBeenCalledTimes(1);
  });
});
