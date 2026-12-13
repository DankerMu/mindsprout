import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { Input } from './input';
import { Label } from './label';

failOnConsoleNoise();

describe('Input', () => {
  it('renders a native input with the token classes and forwards the native props', () => {
    render(
      <Input
        name="password"
        type="password"
        autoComplete="current-password"
        aria-label="密码"
        aria-describedby="hint"
      />,
    );
    const input = screen.getByLabelText<HTMLInputElement>('密码');
    expect(input.tagName).toBe('INPUT');
    expect(input.dataset.slot).toBe('input');
    expect(input.name).toBe('password');
    expect(input.type).toBe('password');
    expect(input.autocomplete).toBe('current-password');
    expect(input.getAttribute('aria-describedby')).toBe('hint');
    expect(input.disabled).toBe(false);
    expect(input.className.split(' ')).toEqual(
      expect.arrayContaining(['h-8', 'w-full', 'border-border', 'focus-visible:ring-ring/50']),
    );
  });

  it('dims and blocks the pointer while disabled', () => {
    render(<Input aria-label="Base URL" disabled />);
    const input = screen.getByLabelText<HTMLInputElement>('Base URL');
    expect(input.disabled).toBe(true);
    expect(input.className.split(' ')).toEqual(
      expect.arrayContaining(['disabled:pointer-events-none', 'disabled:opacity-50']),
    );
  });

  it('follows the value its caller controls', async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [value, setValue] = useState('');
      return (
        <Input
          aria-label="模型"
          value={value}
          onChange={(event) => {
            setValue(event.currentTarget.value.toUpperCase());
          }}
        />
      );
    }
    render(<Controlled />);
    await user.type(screen.getByLabelText('模型'), 'gpt');
    expect(screen.getByLabelText<HTMLInputElement>('模型').value).toBe('GPT');
  });

  it('lets a caller class win over a conflicting class', () => {
    render(<Input aria-label="用户名" className="h-10" />);
    const classes = screen.getByLabelText('用户名').className.split(' ');
    expect(classes).toContain('h-10');
    expect(classes).not.toContain('h-8');
  });

  it('takes focus by Tab, keeps typed text in the native value and submits its form on Enter', async () => {
    const user = userEvent.setup();
    const submitted: (FormDataEntryValue | null)[] = [];
    render(
      <form
        aria-label="登录"
        onSubmit={(event) => {
          event.preventDefault();
          submitted.push(new FormData(event.currentTarget).get('username'));
        }}
      >
        <Input name="username" aria-label="用户名" />
        <button type="submit">登录</button>
      </form>,
    );
    await user.tab();
    const input = screen.getByLabelText<HTMLInputElement>('用户名');
    expect(document.activeElement).toBe(input);
    await user.keyboard(' Alice ');
    expect(input.value).toBe(' Alice ');
    await user.keyboard('{Enter}');
    expect(submitted).toEqual([' Alice ']);
  });

  it('stays uncontrolled: a value typed before hydration survives it', () => {
    const tree = (
      <Label>
        用户名
        <Input name="username" autoComplete="username" />
      </Label>
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(tree);
    const served = within(container).getByLabelText<HTMLInputElement>('用户名');
    expect(served.hasAttribute('value')).toBe(false);
    expect(served.hasAttribute('aria-labelledby')).toBe(false);
    document.body.append(container);
    served.value = ' Alice ';
    render(tree, { container, hydrate: true });
    const hydrated = within(container).getByLabelText<HTMLInputElement>('用户名');
    expect(hydrated).toBe(served);
    expect(hydrated.value).toBe(' Alice ');
    expect(hydrated.hasAttribute('aria-labelledby')).toBe(false);
  });
});
