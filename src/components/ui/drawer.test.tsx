import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { Button } from './button';
import { Drawer, DrawerContent } from './drawer';

// The vendored base-nova drawer (design D2, D13): a non-modal bottom sheet portalled into the
// caller's positioned container rather than the body, with no overlay, swipe handle, title or
// close part of its own. Focus enters it on open; it never traps Tab and never closes on a press
// outside, so its caller owns both.

failOnConsoleNoise();

let host: HTMLDivElement;
afterEach(() => {
  host.remove();
});

function page() {
  host = document.createElement('div');
  document.body.append(host);
  const onOpenChange = vi.fn();
  function Page() {
    const field = useRef<HTMLTextAreaElement>(null);
    return (
      <>
        <button>页面之前</button>
        <Drawer open modal={false} disablePointerDismissal onOpenChange={onOpenChange}>
          <DrawerContent container={host} aria-label="对话" initialFocus={field} finalFocus={false}>
            <Button>关闭</Button>
            <textarea ref={field} aria-label="消息" />
          </DrawerContent>
        </Drawer>
        <button>页面之后</button>
      </>
    );
  }
  render(<Page />);
  return { onOpenChange, user: userEvent.setup() };
}

const drawer = () => screen.getByRole('dialog', { name: '对话' });
const classes = (element: Element | null) => element?.className.split(' ') ?? [];

it('renders a bottom sheet inside its container, named by the caller, in tokens', async () => {
  page();
  const popup = drawer();
  expect(host.contains(popup)).toBe(true);
  expect(popup.dataset.slot).toBe('drawer-popup');
  expect(classes(popup)).toEqual(
    expect.arrayContaining([
      'absolute',
      'inset-x-0',
      'bottom-0',
      'bg-background',
      'text-foreground',
      'border-t',
      'border-border',
    ]),
  );
  const viewport = popup.parentElement;
  expect(viewport?.dataset.slot).toBe('drawer-viewport');
  expect(classes(viewport)).toEqual(
    expect.arrayContaining(['pointer-events-none', 'absolute', 'inset-0']),
  );
  const content = popup.querySelector('[data-slot="drawer-content"]');
  expect(content?.contains(within(popup).getByRole('textbox', { name: '消息' }))).toBe(true);
  expect(document.querySelector('[data-slot="drawer-overlay"]')).toBeNull();
  await waitFor(() => {
    expect(document.activeElement).toBe(within(popup).getByRole('textbox', { name: '消息' }));
  });
});

it('moves focus into the drawer on open and lets Tab leave it for the page', async () => {
  const { user } = page();
  const field = within(drawer()).getByRole('textbox', { name: '消息' });
  await waitFor(() => {
    expect(document.activeElement).toBe(field);
  });
  await user.tab();
  expect(drawer().contains(document.activeElement)).toBe(false);
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(field);
});

it('reports an Escape pressed inside it and ignores a press outside it', async () => {
  const { onOpenChange, user } = page();
  await waitFor(() => {
    expect(drawer().contains(document.activeElement)).toBe(true);
  });
  await user.click(screen.getByRole('button', { name: '页面之前' }));
  expect(onOpenChange).not.toHaveBeenCalled();
  within(drawer()).getByRole('textbox', { name: '消息' }).focus();
  await user.keyboard('{Escape}');
  expect(onOpenChange).toHaveBeenCalledTimes(1);
  expect(onOpenChange).toHaveBeenCalledWith(
    false,
    expect.objectContaining({ reason: 'escape-key' }),
  );
});
