import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { Button } from './button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from './dialog';

// The vendored base-nova dialog (design D2, D7): every remaining part, with no close control of
// its own.

failOnConsoleNoise();

function page() {
  const onOpenChange = vi.fn();
  render(
    <>
      <button>页面</button>
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogTitle className="truncate">设置标题</DialogTitle>
          <input aria-label="字段" />
          <DialogFooter>
            <DialogClose render={<Button />}>取消</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>,
  );
  return { onOpenChange, user: userEvent.setup() };
}

const dialog = () => screen.getByRole('dialog', { name: '设置标题' });
const classes = (element: Element | null) => element?.className.split(' ') ?? [];

it('renders a modal popup named by its title, in tokens, with only the caller controls', () => {
  page();
  const popup = dialog();
  expect(popup.dataset.slot).toBe('dialog-content');
  expect(classes(popup)).toEqual(
    expect.arrayContaining(['bg-background', 'text-foreground', 'sm:max-w-lg']),
  );
  const title = within(popup).getByText('设置标题');
  expect(title.dataset.slot).toBe('dialog-title');
  expect(classes(title)).toEqual(expect.arrayContaining(['font-medium', 'truncate']));
  const overlay = document.querySelector('[data-slot="dialog-overlay"]');
  expect(classes(overlay)).toContain('bg-foreground/20');
  const footer = popup.querySelector('[data-slot="dialog-footer"]');
  expect(classes(footer)).toEqual(expect.arrayContaining(['border-t', 'border-border']));
  expect(
    within(popup)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual(['取消']);
  expect(within(popup).getAllByRole('textbox')).toHaveLength(1);
  expect(screen.queryByRole('button', { name: '页面' })).toBeNull();
});

it('keeps Tab inside the popup', async () => {
  const { user } = page();
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '字段' }));
  });
  const visited = new Set<string | null | undefined>();
  for (const shift of [false, false, false, true, true, true]) {
    await user.tab({ shift });
    await waitFor(() => {
      expect(dialog().contains(document.activeElement)).toBe(true);
    });
    visited.add(
      document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent,
    );
  }
  expect([...visited].sort()).toEqual(['取消', '字段']);
});

it.each([
  [
    'the close part',
    'close-press',
    (user: ReturnType<typeof userEvent.setup>) =>
      user.click(screen.getByRole('button', { name: '取消' })),
  ],
  ['Escape', 'escape-key', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
])('asks the owner to close on %s', async (_name, reason, close) => {
  const { user, onOpenChange } = page();
  await close(user);
  expect(onOpenChange).toHaveBeenCalledOnce();
  expect(onOpenChange.mock.calls[0]?.[0]).toBe(false);
  expect(onOpenChange.mock.calls[0]?.[1]).toMatchObject({ reason });
});
