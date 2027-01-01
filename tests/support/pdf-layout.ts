import { crc32, deflateSync } from 'node:zlib';
export const report = (count: number, rotation = 0) => `Pages:           ${String(count)}
Encrypted:       no
${Array.from({ length: count }, (_, i) => 'Page    ' + String(i + 1) + ' rot:   ' + String(rotation)).join('\n')}
PDF version:     1.3
`;
export const page = (lines = '') =>
  '<page width="595.275600" height="841.889800">\n' + lines + '</page>\n';
export const documentText = (pages: string) =>
  Buffer.from(
    '<html>\n<head>\n<title>private</title>\n</head>\n<body>\n<doc>\n' +
      pages +
      '</doc>\n</body>\n</html>\n',
  );
// Reading-oriented boxes from the bilingual frozen corpus, tests/support/intake/18–19.pdf.
export function line(x: number, y: number, words: string[]) {
  const box = (left: number) =>
    `xMin="${String(left)}" yMin="${String(y)}" xMax="${String(left + 30)}" yMax="${String(y + 14)}"`;
  const body = words
    .map((word, i) => `          <word ${box(x + 34 * i)}>${word}</word>\n`)
    .join('');
  return `    <flow>\n      <block ${box(x)}>\n        <line ${box(x)}>\n${body}        </line>\n      </block>\n    </flow>\n`;
}

export function chunk(type: string, bytes: Buffer) {
  const buffer = Buffer.alloc(12 + bytes.length);
  buffer.writeUInt32BE(bytes.length);
  buffer.write(type, 4);
  bytes.copy(buffer, 8);
  buffer.writeUInt32BE(crc32(buffer.subarray(4, -4)), buffer.length - 4);
  return buffer;
}
export function png(width = 1132, height = 1600, pixels = Buffer.alloc((width * 3 + 1) * height)) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
