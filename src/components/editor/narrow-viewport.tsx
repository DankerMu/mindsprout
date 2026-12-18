import { useSyncExternalStore } from 'react';

// The one breakpoint of design D13, Tailwind's `sm` (40rem, 640 px), for the layout choices CSS
// cannot make: below it the chat panel is a drawer and the canvas is inert while it is open. The
// server has no viewport and renders the desktop layout; the client corrects it after hydration.
const NARROW_QUERY = '(width < 40rem)';

function subscribe(onChange: () => void): () => void {
  const list = matchMedia(NARROW_QUERY);
  list.addEventListener('change', onChange);
  return () => {
    list.removeEventListener('change', onChange);
  };
}

const narrowNow = (): boolean => matchMedia(NARROW_QUERY).matches;
const onServer = (): boolean => false;

export function useNarrowViewport(): boolean {
  return useSyncExternalStore(subscribe, narrowNow, onServer);
}
