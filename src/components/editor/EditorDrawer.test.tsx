import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { drawerEntry, EditorDrawer, EditorDrawerBackdrop, PanelHeader } from './EditorDrawer';

// The one editor drawer of design D13 that the chat drawer and the note drawer share: a header
// with the drawer's title and its named close control, the caller's content, focus entering the
// content's enabled text area or else the close control, and of Base UI's close requests only an
// Escape pressed inside it, outside an IME composition. Its backdrop covers one part of the canvas
// area and closes it on a press.

failOnConsoleNoise();

let host: HTMLDivElement;
afterEach(() => {
  host.remove();
});

function page(content: ReactNode) {
  host = document.createElement('div');
  document.body.append(host);
  const onClose = vi.fn();
  function Page() {
    const container = useRef<HTMLElement>(host);
    const popup = useRef<HTMLDivElement>(null);
    return (
      <>
        <button>页面</button>
        <EditorDrawer
          label="备注"
          closeLabel="关闭备注"
          container={container}
          popup={popup}
          onClose={onClose}
        >
          {content}
        </EditorDrawer>
      </>
    );
  }
  render(<Page />);
  return { onClose };
}

const drawer = () => screen.getByRole('dialog', { name: '备注' });
const close = () => within(drawer()).getByRole('button', { name: '关闭备注' });

describe('EditorDrawer', () => {
  it('shows its title and close control above the content, inside its container', async () => {
    const { onClose } = page(<textarea aria-label="节点备注" />);
    expect(host.contains(drawer())).toBe(true);
    expect(within(drawer()).getByRole('heading', { name: '备注' })).not.toBeNull();
    expect(close().textContent).toBe('关闭');
    const field = within(drawer()).getByRole('textbox', { name: '节点备注' });
    expect(close().compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
    fireEvent.click(close());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('puts focus on the close control when the content has no enabled text area', async () => {
    page(<textarea aria-label="消息" disabled />);
    await waitFor(() => {
      expect(document.activeElement).toBe(close());
    });
  });

  it('closes on an Escape inside it, and not on one that ends a composition or lands outside', async () => {
    const { onClose } = page(<textarea aria-label="节点备注" />);
    const field = within(drawer()).getByRole('textbox', { name: '节点备注' });
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
    fireEvent.keyDown(field, { key: 'Escape', keyCode: 229 });
    fireEvent.keyDown(field, { key: 'Escape', isComposing: true });
    const outside = screen.getByRole('button', { name: '页面' });
    outside.focus();
    fireEvent.keyDown(outside, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    field.focus();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('drawerEntry', () => {
  it('finds the enabled text area, else the first button, of a drawer, and nothing without one', () => {
    host = document.createElement('div');
    host.innerHTML = '<button>关闭</button><textarea disabled></textarea>';
    expect(drawerEntry(host)).toBe(host.querySelector('button'));
    host.querySelector('textarea')?.removeAttribute('disabled');
    expect(drawerEntry(host)).toBe(host.querySelector('textarea'));
    expect(drawerEntry(null)).toBeUndefined();
  });
});

describe('EditorDrawerBackdrop', () => {
  it('renders a backdrop named after the open drawer that closes it on a press', () => {
    host = document.createElement('div');
    const onClose = vi.fn();
    const { rerender } = render(<EditorDrawerBackdrop drawer="note" onClose={onClose} />);
    fireEvent.click(screen.getByTestId('note-drawer-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(<EditorDrawerBackdrop drawer="chat" onClose={onClose} />);
    expect(screen.getByTestId('chat-drawer-backdrop').className).toBe('absolute inset-0 z-20');
    rerender(<EditorDrawerBackdrop drawer={null} onClose={onClose} />);
    expect(screen.queryByTestId('chat-drawer-backdrop')).toBeNull();
  });
});

describe('PanelHeader', () => {
  it('shows a title and a close control named by the caller', () => {
    host = document.createElement('div');
    const onClose = vi.fn();
    render(<PanelHeader title="对话" closeLabel="关闭对话" onClose={onClose} />);
    expect(screen.getByRole('heading', { name: '对话' }).tagName).toBe('H2');
    fireEvent.click(screen.getByRole('button', { name: '关闭对话' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
