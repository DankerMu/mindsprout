import ReactMarkdown, { type Components } from 'react-markdown';

// Reply text is untrusted model output (spec chat-panel "Replies render as Markdown that cannot
// load or navigate"). Raw HTML stays react-markdown's default: shown as literal text, never
// interpreted. Images and links render as plain text so no element can load or navigate; the
// default URL transform still empties unsafe protocols (javascript:, data:), which then show
// only the link text.
const plainTextComponents: Components = {
  img: ({ alt }) => alt,
  a: ({ children, href }) => (
    <>
      {children}
      {href ? ` ${href}` : null}
    </>
  ),
};

export function Markdown({ text }: { text: string }) {
  return <ReactMarkdown components={plainTextComponents}>{text}</ReactMarkdown>;
}
