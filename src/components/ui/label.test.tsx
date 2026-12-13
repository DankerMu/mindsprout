import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { Label } from './label';

failOnConsoleNoise();

describe('Label', () => {
  it('renders a native label with the shared classes that names the control it wraps', () => {
    render(
      <Label>
        用户名
        <input name="username" />
      </Label>,
    );
    const input = screen.getByLabelText('用户名', { exact: true });
    expect(input.getAttribute('name')).toBe('username');
    const label = input.closest('label');
    expect(label?.dataset.slot).toBe('label');
    expect(label?.className.split(' ')).toEqual(
      expect.arrayContaining(['flex', 'items-center', 'gap-2', 'text-sm', 'font-medium']),
    );
  });

  it('lets a caller class win over a conflicting class', () => {
    render(
      <Label className="items-start">
        密码
        <input name="password" />
      </Label>,
    );
    const classes = screen.getByLabelText('密码').closest('label')?.className.split(' ');
    expect(classes).toContain('items-start');
    expect(classes).not.toContain('items-center');
  });

  it('names a control by htmlFor, and a click on its text moves typing into that control', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Label htmlFor="login-password">密码</Label>
        <input id="login-password" name="password" />
      </>,
    );
    const input = screen.getByLabelText<HTMLInputElement>('密码');
    await user.click(screen.getByText('密码'));
    expect(document.activeElement).toBe(input);
    await user.keyboard('pw');
    expect(input.value).toBe('pw');
  });
});
