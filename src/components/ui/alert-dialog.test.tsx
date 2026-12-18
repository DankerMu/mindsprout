import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { ConfirmDialog } from './alert-dialog';

// Spec ui-foundation "The shared confirmation dialog behaves the same everywhere" (design D14).

failOnConsoleNoise();

const QUESTION = '确定清除模型配置吗？已保存的 Key 会被删除，之后使用平台默认模型';
type User = ReturnType<typeof userEvent.setup>;

function page(disabled = false) {
  const onConfirm = vi.fn();
  render(
    <>
      <button>页面</button>
      <ConfirmDialog
        triggerLabel="清除配置"
        disabled={disabled}
        question={QUESTION}
        confirmLabel="清除"
        onConfirm={onConfirm}
      />
    </>,
  );
  return { onConfirm, user: userEvent.setup() };
}

const opener = () => screen.getByRole<HTMLButtonElement>('button', { name: '清除配置' });
const dialog = () => screen.getByRole('alertdialog', { name: QUESTION });
const inDialog = (name: string) => within(dialog()).getByRole('button', { name });

// Base UI moves focus into the popup, and back from its focus guards after a Tab, a tick later.
async function expectFocusInDialog() {
  await waitFor(() => {
    expect(dialog().contains(document.activeElement)).toBe(true);
  });
}

async function expectClosed() {
  await waitFor(() => {
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
}

it('renders a native outline opener that is natively disabled when asked', async () => {
  const { user } = page(true);
  const button = opener();
  expect(`${button.tagName} ${button.type} ${button.dataset.slot ?? ''}`).toBe(
    'BUTTON button alert-dialog-trigger',
  );
  expect(button.className.split(' ')).toContain('border-border');
  expect(button.disabled).toBe(true);
  expect(button.hasAttribute('aria-disabled')).toBe(false);
  await user.click(button);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('opens modal with the question as its name, focus inside and only the two buttons', async () => {
  const { user } = page();
  await user.click(opener());
  await expectFocusInDialog();
  expect(dialog().className.split(' ')).toEqual(
    expect.arrayContaining(['bg-background', 'text-foreground']),
  );
  expect(
    within(dialog())
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual(['取消', '清除']);
  expect(inDialog('清除').className.split(' ')).toContain('bg-primary');
  expect(inDialog('取消').className.split(' ')).toContain('bg-background');
  expect(screen.queryByRole('button', { name: '页面' })).toBeNull();
  const visited = new Set<string | null | undefined>();
  for (const shift of [false, false, false, true, true, true]) {
    await user.tab({ shift });
    await expectFocusInDialog();
    visited.add(document.activeElement?.textContent);
  }
  expect([...visited].sort()).toEqual(['取消', '清除']);
});

it.each([
  ['取消', (user: User) => user.click(inDialog('取消'))],
  ['Escape', (user: User) => user.keyboard('{Escape}')],
])('%s closes without confirming and returns focus to the opener', async (_name, cancel) => {
  const { user, onConfirm } = page();
  opener().focus();
  await user.keyboard('{Enter}');
  await expectFocusInDialog();
  await cancel(user);
  await expectClosed();
  expect(document.activeElement).toBe(opener());
  expect(onConfirm).not.toHaveBeenCalled();
});

it('stays open after a press outside and confirms nothing', async () => {
  const { user, onConfirm } = page();
  await user.click(opener());
  const overlay = document.querySelector<HTMLElement>('[data-slot="alert-dialog-overlay"]');
  expect(overlay).not.toBeNull();
  await user.click(overlay ?? document.body);
  await user.click(document.body);
  expect(dialog()).toBeTruthy();
  expect(onConfirm).not.toHaveBeenCalled();
});

it('closes on the confirming button and confirms once per opening', async () => {
  const { user, onConfirm } = page();
  await user.click(opener());
  await user.dblClick(inDialog('清除'));
  await expectClosed();
  expect(onConfirm).toHaveBeenCalledOnce();

  await user.click(opener());
  const confirm = inDialog('清除');
  act(() => {
    confirm.click();
    confirm.click();
  });
  await expectClosed();
  expect(onConfirm).toHaveBeenCalledTimes(2);

  await user.click(opener());
  inDialog('清除').focus();
  await user.keyboard('{Enter}');
  await expectClosed();
  expect(onConfirm).toHaveBeenCalledTimes(3);
});

it('keeps the confirming button disabled while asked and confirms nothing', async () => {
  const onConfirm = vi.fn();
  const view = (confirmDisabled: boolean) => (
    <ConfirmDialog
      triggerLabel="清除配置"
      disabled={false}
      question={QUESTION}
      confirmLabel="清除"
      confirmDisabled={confirmDisabled}
      onConfirm={onConfirm}
    />
  );
  const { rerender } = render(view(true));
  const user = userEvent.setup();
  await user.click(opener());
  const confirm = within(dialog()).getByRole<HTMLButtonElement>('button', { name: '清除' });
  expect(confirm.disabled).toBe(true);
  expect(within(dialog()).getByRole<HTMLButtonElement>('button', { name: '取消' }).disabled).toBe(
    false,
  );
  await user.click(confirm);
  expect(dialog()).toBeTruthy();
  expect(onConfirm).not.toHaveBeenCalled();

  rerender(view(false));
  expect(confirm.disabled).toBe(false);
  await user.click(confirm);
  await expectClosed();
  expect(onConfirm).toHaveBeenCalledOnce();
});

it('gives the opener the asked accessible name, class and ref', async () => {
  const ref = createRef<HTMLButtonElement>();
  render(
    <ConfirmDialog
      triggerLabel="重置密码"
      trigger={{ 'aria-label': '重置密码 alice', className: 'ml-auto', ref }}
      disabled={false}
      question={QUESTION}
      confirmLabel="清除"
      onConfirm={vi.fn()}
    />,
  );
  const button = screen.getByRole<HTMLButtonElement>('button', { name: '重置密码 alice' });
  expect(button.textContent).toBe('重置密码');
  expect(button.className.split(' ')).toEqual(expect.arrayContaining(['ml-auto', 'border-border']));
  expect(ref.current).toBe(button);
  await userEvent.setup().click(button);
  expect(dialog()).toBeTruthy();
});
