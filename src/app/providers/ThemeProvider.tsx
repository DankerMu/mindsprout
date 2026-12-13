'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';
import type { ReactNode } from 'react';
import { THEME_STORAGE_KEY } from './theme-normaliser';

// The library's inline script must execute from the server HTML only. A client-created
// <script> never runs, and React 19 logs "Encountered a script tag while rendering React
// component" for one unless its type marks a data block; the library marks its script
// suppressHydrationWarning, so the type differing between server and client is accepted
// (node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md).
const SCRIPT_PROPS = { type: typeof window === 'undefined' ? 'text/javascript' : 'text/plain' };

// Design D5: the class strategy, default 跟随系统, system detection on. The library's inline
// script sets the class before hydration; the root layout runs the normaliser before it.
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey={THEME_STORAGE_KEY}
      scriptProps={SCRIPT_PROPS}
    >
      {children}
    </NextThemesProvider>
  );
}
