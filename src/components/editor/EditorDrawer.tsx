import type { ReactNode, RefObject } from 'react';
import { isCompositionKey } from '../canvas/selection-input';
import { Button } from '../ui/button';
import { Drawer, DrawerContent } from '../ui/drawer';

// The editor's one drawer below 640 px (design D13), shared by the chat drawer and the note
// drawer, and the pieces around it.

// A panel's header row: its title and its close control, whose visible text is 关闭 and whose
// accessible name the caller gives (关闭对话, 关闭备注). Shared by the docked chat panel and every
// drawer. A div, as the editor's header is the page's one banner.
export function PanelHeader({
  title,
  closeLabel,
  onClose,
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
}) {
  return (
    <div className="flex flex-none items-center justify-between border-b border-border px-3 py-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <Button
        aria-label={closeLabel}
        onClick={() => {
          onClose();
        }}
      >
        关闭
      </Button>
    </div>
  );
}

// The open drawer's transparent backdrop over one part of the canvas area outside the drawer (the
// canvas column, or the topic form above it), rendered while a drawer is open and named after it:
// a press on it closes the drawer and reaches nothing else. z-20 sits above the inert canvas and
// below the drawer's z-30 and the notice's z-40. A span, absolutely positioned and so a block,
// fits inside the topic bar's paragraph as well as a div.
export function EditorDrawerBackdrop({
  drawer,
  onClose,
}: {
  drawer: 'chat' | 'note' | null;
  onClose: () => void;
}) {
  if (drawer === null) return null;
  return (
    <span
      data-testid={`${drawer}-drawer-backdrop`}
      className="absolute inset-0 z-20"
      onClick={() => {
        onClose();
      }}
    />
  );
}

// Where focus enters a drawer (`popup`): its enabled text area (the chat composer, the note
// field), or else its first button, the header's close control, as while a session disables the
// composer.
export function drawerEntry(popup: HTMLElement | null): HTMLElement | null | undefined {
  return (
    popup?.querySelector<HTMLElement>('textarea:enabled') ??
    popup?.querySelector<HTMLElement>('button')
  );
}

// A drawer named `label` over the canvas area, which `container` names, with the header row and
// then `children`; the caller mounts it only while it is open. It is not modal: the caller makes
// the rest of the canvas area inert and covers it with EditorDrawerBackdrop; the header row and
// the notice stay operable. Of Base UI's close requests only an Escape pressed inside the drawer
// closes it, and not one that ends an IME composition; an Escape elsewhere (the header row, the
// overflow menu, a confirmation dialog), a swipe, a focus move or a press outside is refused, so
// the key keeps its meaning where it was pressed. Focus enters at drawerEntry and is returned
// nowhere on close: `onClose` moves it.
export function EditorDrawer({
  label,
  closeLabel,
  container,
  popup,
  onClose,
  children,
}: {
  label: string;
  closeLabel: string;
  container: RefObject<HTMLElement | null>;
  // The drawer element, for the caller to move focus into it (drawerEntry).
  popup: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Drawer
      open
      modal={false}
      disablePointerDismissal
      onOpenChange={(_open, details) => {
        if (
          details.reason === 'escape-key' &&
          !isCompositionKey(details.event) &&
          details.event.target instanceof Node &&
          popup.current?.contains(details.event.target) === true
        ) {
          onClose();
          return;
        }
        details.cancel();
      }}
    >
      <DrawerContent
        ref={popup}
        container={container}
        aria-label={label}
        className="h-[70%]"
        initialFocus={() => drawerEntry(popup.current)}
        finalFocus={false}
      >
        <PanelHeader title={label} closeLabel={closeLabel} onClose={onClose} />
        {children}
      </DrawerContent>
    </Drawer>
  );
}
