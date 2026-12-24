const XML_ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

// Consume CR LF together and match Unicode code points so only isolated
// surrogates are dropped. A parser normalizes literal attribute whitespace.
export function encodeXml(value: string, context: 'text' | 'attribute'): string {
  return value.replace(
    /\r\n|[&<>"]|[^\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,
    (char) => {
      if (char === '\t') return context === 'attribute' ? '&#9;' : '\t';
      if (char === '\n' || char.startsWith('\r')) return context === 'attribute' ? '&#10;' : '\n';
      // Remaining matches outside the entity table are forbidden by XML 1.0.
      return XML_ENTITIES[char] ?? '';
    },
  );
}
