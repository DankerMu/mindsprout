import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ThemeProvider } from './ThemeProvider';

// Node project: no window, as in server rendering. The pre-hydration script must reach the HTML
// as an executable script carrying design D5's configuration; the browser runs it while parsing.
it('server HTML carries the library script as an executable script with the D5 configuration', () => {
  const html = renderToString(createElement(ThemeProvider, null, 'page content'));
  const script = /^<script type="text\/javascript">(.*?)<\/script>page content$/s.exec(html);
  expect(script).not.toBeNull();
  // Arguments: attribute, storage key, default theme, forced theme, themes, value map,
  // system detection, colour-scheme hint.
  expect(script?.[1]).toMatch(
    /\("class","theme","system",null,\["light","dark"\],null,true,true\)$/,
  );
});
