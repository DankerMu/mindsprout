import ReactMarkdown, { type Components, type UrlTransform } from 'react-markdown';

// Reply text is untrusted model output (spec chat-panel "Replies render as Markdown that cannot
// load or navigate"). Raw HTML stays react-markdown's default: shown as literal text, never
// interpreted. Images and links render as plain text, so no URL ever reaches a DOM attribute and
// no element can load or navigate. A link shows its text followed by its URL, whatever the
// scheme (tel:, ftp:, obsidian:, localhost:3000 …). The shown URL decodes only percent escapes
// of non-ASCII characters, so Chinese paths stay readable while ASCII escapes (%20, %25, %0A …)
// stay as the reply encoded them, and a run that decodes to a control or format character
// (C1, bidi override) stays encoded so it cannot hide or reorder the URL. Only the
// script-capable schemes javascript:, vbscript: and data: are emptied, as defense in depth
// against a URL copied out of the reply: nothing is appended after the link text (an
// autolink's text is its URL, so that text still shows).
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
// script scheme. The parser percent-encodes whitespace and controls (`java\tscript:` arrives
// as `java%09script:`), so the head is decoded and stripped of every whitespace and control
// character. That strip is deliberately broader than a browser's URL parser: it may empty a URL
// a browser would not run, and over-dropping is the safe direction.
const keepNonScriptUrl: UrlTransform = (url) => {
  const head = /^([^:]*):/.exec(url)?.[1];
  if (head === undefined) return url;
  const scheme = decodedOrRaw(head, decodeURIComponent)
    .replace(/[\p{Cc}\s]/gu, '')
    .toLowerCase();
  return SCRIPT_SCHEMES.has(scheme) ? '' : url;
};

// A run of %80-%FF escapes is UTF-8 for non-ASCII characters; a malformed run, or one that
// decodes to an invisible or reordering character, stays encoded.
function showNonAsciiEscapes(href: string): string {
  return href.replace(/(?:%[89A-F][0-9A-F])+/gi, (run) => {
    const text = decodedOrRaw(run, decodeURIComponent);
    return /[\p{Cc}\p{Cf}]/u.test(text) ? run : text;
  });
}

const plainTextComponents: Components = {
  img: ({ alt }) => alt,
  a: ({ children, href }) => (
    <>
      {children}
      {href ? ` ${showNonAsciiEscapes(href)}` : null}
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
