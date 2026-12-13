import type { ReactNode } from 'react';
import { MapRepositoryProvider } from './providers/MapRepositoryProvider';
import { ThemeProvider } from './providers/ThemeProvider';
import { THEME_NORMALISER_SCRIPT } from './providers/theme-normaliser';
import './globals.css';

export const metadata = {
  title: 'MindSprout',
  description: 'AI 驱动的思维导图生成器',
};

// The theme class and colour scheme are set on <html> before hydration (design D5), so only this
// element tolerates the difference. The normaliser in <head> runs before next-themes' script.
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_NORMALISER_SCRIPT }} />
      </head>
      <body>
        <ThemeProvider>
          <MapRepositoryProvider>{children}</MapRepositoryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
