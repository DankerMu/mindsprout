import { expect, it } from 'vitest';
import { encodeXml } from './xml';

it('escapes XML exactly once and preserves legal Unicode', () => {
  expect(encodeXml(' &amp; <> " \u0000𠀀\ud800', 'text')).toBe(' &amp;amp; &lt;&gt; &quot; 𠀀');
});

it('preserves attribute whitespace as character references', () => {
  expect(encodeXml('a\tb\r\nc\rd', 'attribute')).toBe('a&#9;b&#10;c&#10;d');
  expect(encodeXml('a\tb\r\nc\rd', 'text')).toBe('a\tb\nc\nd');
});
