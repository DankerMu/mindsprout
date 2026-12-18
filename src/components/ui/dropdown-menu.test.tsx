import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './dropdown-menu';

// The vendored base-nova menu (design D2, D6): every remaining part and its keyboard.

failOnConsoleNoise();

const POINT = { getBoundingClientRect: () => new DOMRect(40, 60, 0, 0) };

function page() {
  const onOpenChange = vi.fn();
  const onCut = vi.fn();
  const onPaste = vi.fn();
  const onRed = vi.fn();
  render(
    <DropdownMenu open modal={false} onOpenChange={onOpenChange}>
      <DropdownMenuContent
        aria-label="编辑"
        anchor={POINT}
        side="inline-end"
        align="start"
        collisionAvoidance={{ align: 'shift' }}
        className="w-48"
      >
        <DropdownMenuItem onClick={onCut} className="font-medium">
          剪切
          <DropdownMenuShortcut aria-hidden="true" className="opacity-80">
            Ctrl+X
          </DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem disabled onClick={onPaste}>
          粘贴
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>颜色</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem onClick={onRed}>红</DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  return { onOpenChange, onCut, onPaste, onRed };
}

const menu = (name: string) => screen.getByRole('menu', { name });
const menuItem = (name: string) => screen.getByRole('menuitem', { name });

it('renders the popup at its anchor with token classes and a merged class name', async () => {
  page();
  const popup = menu('编辑');
  expect(popup.dataset.slot).toBe('dropdown-menu-content');
  expect(popup.className.split(' ')).toEqual(
    expect.arrayContaining(['bg-background', 'text-foreground', 'max-h-(--available-height)']),
  );
  expect(popup.className.split(' ')).toContain('w-48');
  expect(popup.className).not.toContain('--anchor-width');
  expect(popup.parentElement?.className).toBe('isolate z-50 outline-none');
  await waitFor(() => {
    expect(popup.parentElement?.style.transform).toBe('translate(40px, 60px)');
  });
});

it('renders items, a disabled item, a decorative shortcut and an arrowed submenu parent', () => {
  page();
  const cut = menuItem('剪切');
  expect(cut.dataset.slot).toBe('dropdown-menu-item');
  expect(cut.className.split(' ')).toEqual(expect.arrayContaining(['font-medium', 'text-sm']));
  const shortcut = within(cut).getByText('Ctrl+X');
  expect(shortcut.dataset.slot).toBe('dropdown-menu-shortcut');
  expect(shortcut.getAttribute('aria-hidden')).toBe('true');
  expect(shortcut.className.split(' ')).toEqual(expect.arrayContaining(['ml-auto', 'opacity-80']));
  const paste = menuItem('粘贴');
  expect(paste.getAttribute('aria-disabled')).toBe('true');
  expect(paste.className).toContain('data-disabled:opacity-50');
  const parent = menuItem('颜色');
  expect(parent.dataset.slot).toBe('dropdown-menu-sub-trigger');
  expect(parent.getAttribute('aria-haspopup')).toBe('menu');
  const arrow = parent.querySelector('svg');
  expect(arrow?.getAttribute('aria-hidden')).toBe('true');
  expect(arrow?.querySelector('path')?.getAttribute('d')).toBe('m9 18 6-6-6-6');
});

it('activates an enabled item by pointer and Enter, and ignores a disabled one', () => {
  const { onCut, onPaste, onOpenChange } = page();
  fireEvent.click(menuItem('粘贴'));
  expect(onPaste).not.toHaveBeenCalled();
  fireEvent.click(menuItem('剪切'));
  expect(onCut).toHaveBeenCalledTimes(1);
  expect(onOpenChange).toHaveBeenLastCalledWith(
    false,
    expect.objectContaining({ reason: 'item-press' }),
  );
  fireEvent.keyDown(menuItem('剪切'), { key: 'Enter' });
  expect(onCut).toHaveBeenCalledTimes(2);
});

it('moves focus with the arrow keys and reports Escape as the closing reason', () => {
  const { onOpenChange } = page();
  const cut = menuItem('剪切');
  act(() => {
    cut.focus();
  });
  fireEvent.keyDown(cut, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(menuItem('粘贴'));
  fireEvent.keyDown(menuItem('粘贴'), { key: 'ArrowUp' });
  expect(document.activeElement).toBe(cut);
  fireEvent.keyDown(cut, { key: 'Escape' });
  expect(onOpenChange).toHaveBeenLastCalledWith(
    false,
    expect.objectContaining({ reason: 'escape-key' }),
  );
});

it('opens the submenu as its own popup with ArrowRight and closes it with ArrowLeft', async () => {
  const { onRed } = page();
  const parent = menuItem('颜色');
  act(() => {
    parent.focus();
  });
  fireEvent.keyDown(parent, { key: 'ArrowRight' });
  const submenu = await screen.findByRole('menu', { name: '颜色' });
  expect(submenu.dataset.slot).toBe('dropdown-menu-sub-content');
  expect(submenu.className.split(' ')).toEqual(
    expect.arrayContaining(['w-auto', 'min-w-[96px]', 'shadow-lg', 'bg-background']),
  );
  expect(menu('编辑').contains(submenu)).toBe(false);
  expect(parent.getAttribute('aria-expanded')).toBe('true');
  const red = within(submenu).getByRole('menuitem', { name: '红' });
  act(() => {
    red.focus();
  });
  fireEvent.keyDown(red, { key: 'ArrowLeft' });
  await waitFor(() => {
    expect(screen.queryByRole('menu', { name: '颜色' })).toBeNull();
  });
  expect(parent.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(parent);
  fireEvent.click(await screen.findByRole('menuitem', { name: '红' }));
  expect(onRed).toHaveBeenCalledTimes(1);
  await waitFor(() => {
    expect(screen.queryByRole('menu', { name: '颜色' })).toBeNull();
  });
});

// The parts the narrow editor header's overflow menu adds (design D13): a trigger that owns the
// popup, a link item, and a named radio group whose checked item carries a check mark.
function OverflowMenu({ onValueChange }: { onValueChange: (value: string) => void }) {
  const [value, setValue] = useState('dark');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="sm:hidden">更多</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLinkItem href="/settings" className="font-medium">
          模型设置
        </DropdownMenuLinkItem>
        <DropdownMenuRadioGroup
          aria-label="主题"
          value={value}
          onValueChange={(next: string) => {
            setValue(next);
            onValueChange(next);
          }}
        >
          <DropdownMenuRadioItem value="light">浅色</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark" className="font-medium">
            深色
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const trigger = () => screen.getByRole('button', { name: '更多' });
const radio = (name: string) => screen.getByRole('menuitemradio', { name });

it('opens the popup from its trigger, named by the trigger, and closes it with Escape', async () => {
  render(<OverflowMenu onValueChange={vi.fn()} />);
  expect(trigger().dataset.slot).toBe('dropdown-menu-trigger');
  expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
  expect(trigger().getAttribute('aria-expanded')).toBe('false');
  expect(trigger().className).toBe('sm:hidden');
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(trigger());
  const popup = await screen.findByRole('menu', { name: '更多' });
  expect(trigger().getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(popup, { key: 'Escape' });
  await waitFor(() => {
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

it('renders a link item as a menu item that is a link with its target', async () => {
  render(<OverflowMenu onValueChange={vi.fn()} />);
  fireEvent.click(trigger());
  const link = await screen.findByRole('menuitem', { name: '模型设置' });
  expect(link.tagName).toBe('A');
  expect(link.getAttribute('href')).toBe('/settings');
  expect(link.dataset.slot).toBe('dropdown-menu-link-item');
  expect(link.className.split(' ')).toEqual(expect.arrayContaining(['font-medium', 'text-sm']));
});

it('marks the checked radio item with a decorative check and moves it on a choice', async () => {
  const onValueChange = vi.fn();
  render(<OverflowMenu onValueChange={onValueChange} />);
  fireEvent.click(trigger());
  const group = await screen.findByRole('group', { name: '主题' });
  expect(group.dataset.slot).toBe('dropdown-menu-radio-group');
  expect(
    within(group)
      .getAllByRole('menuitemradio')
      .map((item) => item.textContent),
  ).toEqual(['浅色', '深色']);
  const dark = radio('深色');
  expect(dark.dataset.slot).toBe('dropdown-menu-radio-item');
  expect(dark.className.split(' ')).toEqual(expect.arrayContaining(['font-medium', 'text-sm']));
  expect(dark.getAttribute('aria-checked')).toBe('true');
  expect(radio('浅色').getAttribute('aria-checked')).toBe('false');
  const check = dark.querySelector('svg');
  expect(check?.getAttribute('aria-hidden')).toBe('true');
  expect(check?.querySelector('path')?.getAttribute('d')).toBe('M20 6 9 17l-5-5');
  expect(radio('浅色').querySelector('svg')).toBeNull();

  fireEvent.click(radio('浅色'));
  expect(onValueChange).toHaveBeenCalledExactlyOnceWith('light');
  expect(radio('浅色').getAttribute('aria-checked')).toBe('true');
  expect(radio('深色').getAttribute('aria-checked')).toBe('false');
  await waitFor(() => {
    expect(radio('深色').querySelector('svg')).toBeNull();
  });
  expect(radio('浅色').querySelector('svg')).not.toBeNull();
  // A choice leaves the menu open, so the marked state can be read where it was made.
  expect(screen.getByRole('menu', { name: '更多' })).toBeTruthy();
});
