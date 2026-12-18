import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

// The one breakpoint of design D13, Tailwind's `sm` (40rem, 640 px), for the layout choices CSS
// cannot make: below it the chat panel and the note panel are drawers and the canvas is inert
// while one is open. The server has no viewport and renders the desktop layout; the client
// corrects it after hydration.
const NARROW_QUERY = '(width < 40rem)';

const narrowNow = (): boolean => matchMedia(NARROW_QUERY).matches;
const onServer = (): boolean => false;

// `onCross` runs on every crossing of the breakpoint, in either direction, from the same change
// listener and before React learns of the change, so it still sees the layout being left: the
// note field it blurs is still mounted, and its commit lands before the other layout renders.
export function useNarrowViewport(onCross?: () => void): boolean {
  const crossing = useRef(onCross);
  useLayoutEffect(() => {
    crossing.current = onCross;
  });
  const subscribe = useCallback((onChange: () => void): (() => void) => {
    const list = matchMedia(NARROW_QUERY);
    const listener = () => {
      crossing.current?.();
      onChange();
    };
    list.addEventListener('change', listener);
    return () => {
      list.removeEventListener('change', listener);
    };
  }, []);
  return useSyncExternalStore(subscribe, narrowNow, onServer);
}
