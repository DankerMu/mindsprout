import ReactMarkdown, { type Components, type UrlTransform } from 'react-markdown';

// Reply text is untrusted model output (spec chat-panel "Replies render as Markdown that cannot
// load or navigate"). Raw HTML stays react-markdown's default: shown as literal text, never
// interpreted. Images and links render as plain text, so no URL ever reaches a DOM attribute and
// no element can load or navigate. A link keeps its URL as text, whatever the scheme (tel:,
// ftp:, obsidian:, localhost:3000 …), decoded so non-ASCII paths stay readable. Only the
// script-capable schemes javascript:, vbscript: and data: are emptied, as defense in depth
// against a URL that is copied out of the reply; such a link shows only its text.
const SCRIPT_SCHEMES = new Set(['javascript', 'vbscript', 'data']);

function decodedOrRaw(value: string, decode: (encoded: string) => string): string {
  try {
    return decode(value);
  } catch {
    // A malformed percent sequence (URIError) is shown as the parser encoded it.
    return value;
  }
}

// The scheme is the part before the first colon, as in react-markdown's defaultUrlTransform; its
// extra rule (no '/', '?' or '#' before the colon) is implied, since such a head never names a
// script scheme. The parser percent-encodes whitespace (`java\tscript:` arrives as
// `java%09script:`), so the head is decoded and stripped of whitespace and control characters
// the way a browser's URL parser ignores them.
const keepNonScriptUrl: UrlTransform = (url) => {
  const head = /^([^:]*):/.exec(url)?.[1];
  if (head === undefined) return url;
  const scheme = decodedOrRaw(head, decodeURIComponent)
    .replace(/[\p{Cc}\s]/gu, '')
    .toLowerCase();
  return SCRIPT_SCHEMES.has(scheme) ? '' : url;
};

const plainTextComponents: Components = {
  img: ({ alt }) => alt,
  a: ({ children, href }) => (
    <>
      {children}
      {href ? ` ${decodedOrRaw(href, decodeURI)}` : null}
    </>
  ),
};

export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown components={plainTextComponents} urlTransform={keepNonScriptUrl}>
      {text}
    </ReactMarkdown>
  );
}
