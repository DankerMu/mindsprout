import { crc32, deflateRawSync } from 'node:zlib';
import { it } from 'vitest';
import { check, fixture } from './word-driver';

function inspect(bytes: Buffer, code: number) {
  check(bytes, code, 'docx');
}

it('admits DOCX bytes with generic MIME and rejects renamed DOC before Office', async () => {
  for (const name of ['03.docx', '04.docx', '16.docx', '17.docx', '01.doc']) {
    const upload = new File([new Uint8Array(fixture(name))], '会议.DOCX', {
      type: 'application/octet-stream',
    });
    inspect(Buffer.from(await upload.arrayBuffer()), name === '01.doc' ? 43 : 0);
  }
});

interface Part {
  name: string;
  content?: Buffer | string;
  mode?: number;
  flags?: number;
  stored?: boolean;
  claimed?: number;
  localName?: string;
}

function localRecord({
  name,
  content = '',
  mode = 0,
  flags = 0,
  stored = false,
  claimed,
  localName = name,
}: Part) {
  const raw = typeof content === 'string' ? Buffer.from(content) : content;
  const data = stored ? raw : deflateRawSync(raw, { level: 1 }); // Keep the 128 MiB boundary fixtures inexpensive.
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(flags, 6);
  local.writeUInt16LE(stored ? 0 : 8, 8);
  local.writeUInt32LE(crc32(raw), 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(claimed ?? raw.length, 22);
  local.writeUInt16LE(Buffer.byteLength(localName), 26);
  return { local, name, localName, data, flags, mode };
}

// Independently construct small packages, including entries whose size is deferred.
function zip(parts: Part[]) {
  const bodies: Buffer[] = [],
    headers: Buffer[] = [];
  let offset = 0;
  for (const entry of parts) {
    const { local, name, localName, data, flags, mode } = localRecord(entry);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x314, 4);
    local.copy(central, 6, 4);
    central.writeUInt16LE(Buffer.byteLength(name), 28);
    central.writeUInt16LE(mode, 40);
    central.writeUInt32LE(offset, 42);
    headers.push(central, Buffer.from(name));
    bodies.push(local, Buffer.from(localName), data);
    offset += local.length + Buffer.byteLength(localName) + data.length;
    if (flags & 8) {
      bodies.push(Buffer.from(local.subarray(14, 26)));
      local.fill(0, 14, 26);
      offset += 12;
    }
  }
  const tail = Buffer.alloc(22);
  const directory = Buffer.concat(headers);
  tail.writeUInt32LE(0x06054b50);
  tail.writeUInt16LE(parts.length, 8);
  tail.writeUInt16LE(parts.length, 10);
  tail.writeUInt32LE(directory.length, 12);
  tail.writeUInt32LE(offset, 16);
  return Buffer.concat([...bodies, directory, tail]);
}

const types = {
  name: '[Content_Types].xml',
  content:
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="bin" ContentType="application/octet-stream"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
};
const root = {
  name: '_rels/.rels',
  content:
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
};
const main = {
  name: 'word/document.xml',
  content:
    '<document xmlns="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><body><p/></body></document>',
};
const valid = [types, root, main];
it('validates ZIP records and checksums before conversion', () => {
  const good = zip([
    ...valid,
    { name: 'data.bin', content: 'private-data', stored: true },
    { name: 'part.bin', flags: 8 },
  ]);
  inspect(good, 0);
  inspect(good.subarray(0, -1), 1);
  good[good.indexOf('private-data')] = 0;
  inspect(good, 1);
  inspect(zip([...valid, { name: 'x.bin', content: 'test', claimed: 1 }]), 1);
  inspect(zip([...valid, { name: 'x.bin', localName: 'y.bin' }]), 1);
  inspect(zip([...valid, main]), 43);
});

it('rejects encryption, links and archive entries outside the package', () => {
  for (const name of [
    '../x.bin',
    '/root.bin',
    'folder/../x.bin',
    'folder\\x.bin',
    'C:/x.bin',
    '%2E%2e/x.bin',
    'bad\0name',
  ]) {
    inspect(zip([...valid, { name }]), 43);
  }
  for (const part of [
    { name: 'link', mode: 0o120777 },
    { name: 'secure', flags: 1 },
  ])
    inspect(zip([...valid, part]), 43);
});

it('accepts exactly 2048 entries and counts actual directory records', () => {
  const parts = [
    ...valid,
    ...Array.from({ length: 2045 }, (_, i) => ({ name: String(i) + '.bin', stored: true })),
  ];
  inspect(zip(parts), 0);
  const excess = zip([...parts, { name: 'last.bin' }]);
  inspect(excess, 44);
  excess.writeUInt16LE(2048, excess.length - 14);
  excess.writeUInt16LE(2048, excess.length - 12);
  inspect(excess, 44);
});

it('counts actual expanded bytes across parts, including after underreported sizes', () => {
  const remaining = 134217728 - valid.reduce((total, p) => total + Buffer.byteLength(p.content), 0);
  const block = Buffer.alloc(remaining);
  inspect(zip([...valid, { name: 'data.bin', content: block }]), 0);
  inspect(zip([...valid, { name: 'data.bin', content: block, claimed: 5 }]), 1);
  inspect(
    zip([
      ...valid,
      { name: 'a.bin', content: 'a' },
      { name: 'data.bin', content: block, claimed: 1 },
    ]),
    44,
  );
});

it('requires a single internal WordprocessingML main document, not a ZIP extension', () => {
  for (const parts of [
    [{ name: 'notes.txt' }],
    [types, root],
    [types, main],
    [root, main],
    [types, root, { ...main, content: '<document><body/></document>' }],
    [types, root, { ...main, content: main.content.replace('<body><p/></body>', '') }],
    [types, root, { ...main, content: main.content.replace('wordprocessingml', 'spreadsheetml') }],
    [
      types,
      { ...root, content: root.content.replace('Target=', 'TargetMode="External" Target=') },
      main,
    ],
    [types, { ...root, content: root.content.replace('word/document.xml', 'elsewhere.xml') }, main],
    [
      types,
      {
        ...root,
        content: root.content.replace(
          '2006/relationships/officeDocument',
          '2006/relationships/other',
        ),
      },
      main,
    ],
    [{ ...types, content: types.content.replace('document.main', 'template.main') }, root, main],
  ])
    inspect(zip(parts), 43);
  const alternate = 'content/main.xml';
  inspect(
    zip([
      { ...main, name: alternate },
      { ...root, content: root.content.replace('word/document.xml', '/' + alternate) },
      { ...types, content: types.content.replace('word/document.xml', alternate) },
    ]),
    0,
  );
});

it('rejects macro-enabled content and password-protected Word packages even with ordinary names', () => {
  const settings =
    '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:documentProtection w:enforcement="1" w:hash="marker"/></w:settings>';
  for (const parts of [
    [
      {
        ...types,
        content: types.content.replace(
          'openxmlformats-officedocument.wordprocessingml.document.main',
          'ms-word.document.macroEnabled.main',
        ),
      },
      root,
      main,
    ],
    [...valid, { name: 'word/VbaProject.bin' }],
    [
      {
        ...types,
        content: types.content.replace(
          'application/octet-stream',
          'application/vnd.ms-office.vbaProject',
        ),
      },
      root,
      main,
    ],
    [...valid, { name: 'word/settings.xml', content: settings }],
    [
      ...valid,
      {
        name: 'word/settings.xml',
        content: settings.replace('documentProtection', 'writeProtection'),
      },
    ],
    [
      ...valid,
      {
        name: 'word/_rels/document.xml.rels',
        content: root.content.replace('/officeDocument"', '/vbaProject"'),
      },
    ],
  ])
    inspect(zip(parts), 43);
  inspect(
    zip([
      ...valid,
      {
        name: 'word/settings.xml',
        content: settings.replace('enforcement="1"', 'enforcement="0"'),
      },
    ]),
    0,
  );
});

it('does not expose private XML diagnostics or process DTDs', () => {
  inspect(zip([types, root, { ...main, content: main.content + '<private-marker>' }]), 1);
  inspect(zip([...valid, { name: 'word/private-marker.xml', content: '<private-marker>' }]), 1);
  inspect(zip([types, root, { ...main, content: '<!DOCTYPE document>' + main.content }]), 43);
});

it('requires embedded targets to exist in the package and keeps external links inert', () => {
  const links = (target: string, external = '') => ({
    name: 'word/_rels/document.xml.rels',
    content: root.content
      .replace('/officeDocument"', '/image"')
      .replace('Target="word/document.xml"', external + 'Target="' + target + '"'),
  });
  inspect(zip([...valid, links('../image.bin'), { name: 'image.bin' }]), 0);
  inspect(zip([...valid, links('https://example.invalid/image', 'TargetMode="External" ')]), 0);
  inspect(zip([...valid, links('../../image.bin')]), 43);
  inspect(zip([...valid, links('media/missing.bin')]), 1);
});

it('rejects hidden active content when XML uses an alternate part extension', () => {
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml';
  const overrides = {
    ...types,
    content: types.content.replace(
      '</Types>',
      '<Override PartName="/word/alternate.bin" ContentType="' + mime + '"/></Types>',
    ),
  };
  const settings = {
    name: 'word/alternate.bin',
    content:
      '<settings xmlns="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><writeProtection/></settings>',
  };
  inspect(zip([overrides, root, main, settings]), 43);
});

it('accepts a DOCX exactly 20 MiB long and distinguishes excess bytes from damage', () => {
  const pad = { name: 'padding.bin', stored: true };
  const size = 20971520 - zip([...valid, pad]).length;
  const atLimit = zip([...valid, { ...pad, content: Buffer.alloc(size) }]);
  inspect(atLimit, 0);
  inspect(Buffer.concat([atLimit, Buffer.alloc(1)]), 44);
});

it('does not reject ordinary media named after its subject', () => {
  inspect(zip([...valid, { name: 'word/media/macroEnabledChart.bin' }]), 0);
});

const namespaces = [
  {
    word: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    drawing: 'http://schemas.openxmlformats.org/drawingml/2006/main',
    rel: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  },
  {
    word: 'http://purl.oclc.org/ooxml/wordprocessingml/main',
    drawing: 'http://purl.oclc.org/ooxml/drawingml/main',
    rel: 'http://purl.oclc.org/ooxml/officeDocument/relationships',
  },
];

it.each(namespaces)(
  'allows a read-only recommendation without password credentials in $word',
  ({ word }) => {
    const setting = (attributes: string) =>
      zip([
        ...valid,
        {
          name: 'word/settings.xml',
          content:
            '<w:settings xmlns:w="' +
            word +
            '"><w:writeProtection ' +
            attributes +
            '/></w:settings>',
        },
      ]);
    for (const flag of ['1', 'true', 'on', '0', 'false', 'off'])
      inspect(setting('w:recommended="' + flag + '"'), 0);
    for (const attributes of [
      'w:recommended="1" w:hash="marker"',
      'w:recommended="on" w:hashValue="marker"',
      'w:recommended="invalid"',
      'w:password="marker"',
      '',
    ])
      inspect(setting(attributes), 43);
  },
);

const externalLink =
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" TargetMode="External" Target="https://example.invalid"/>';
const relationships = (records: string, source = 'document') => ({
  name: 'word/_rels/' + source + '.xml.rels',
  content:
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    records +
    '</Relationships>',
});

it('requires unique relationship IDs within the package root, including external links', () => {
  const duplicate = {
    ...root,
    content: root.content.replace('</Relationships>', externalLink + '</Relationships>'),
  };
  inspect(zip([types, duplicate, main]), 1);
});
it('requires unique IDs within each relationships part independently', () => {
  inspect(zip([...valid, relationships(externalLink), relationships(externalLink, 'header')]), 0);
  inspect(zip([...valid, relationships(externalLink + externalLink)]), 1);
});

it('rejects a lost reference to the image in the Chinese DOCX corpus with valid ZIP checksums', () => {
  const doc = fixture('16.docx');
  const local = doc.indexOf(main.name) - 30;
  const central = doc.lastIndexOf(main.name) - 46;
  const start = local + 30 + main.name.length + doc.readUInt16LE(local + 28);
  const xml = doc.subarray(start, start + doc.readUInt32LE(local + 18));
  xml.write('rId0', xml.indexOf('rId9'));
  doc.writeUInt32LE(crc32(xml), local + 14);
  doc.writeUInt32LE(crc32(xml), central + 16);
  inspect(doc, 1);
});

it.each(namespaces)(
  'resolves embedded images against each source part in $word',
  ({ word, drawing, rel }) => {
    const embed = '<a:blip xmlns:a="' + drawing + '" xmlns:r="' + rel + '" r:embed="rId1"/>';
    const doc = {
      ...main,
      content: '<document xmlns="' + word + '"><body>' + embed + '</body></document>',
    };
    const header = {
      name: 'word/header.xml',
      content: '<hdr xmlns="' + word + '">' + embed + '</hdr>',
    };
    const media = { name: 'word/media/picture.png', content: 'fixture' };
    const declaration = {
      ...types,
      content: types.content.replace(
        '</Types>',
        '<Default Extension="png" ContentType="image/png"/></Types>',
      ),
    };
    const image = '<Relationship Id="rId1" Type="' + rel + '/image" Target="media/picture.png"/>';
    const records = [declaration, root, doc, header, media];
    const bodyLinks = relationships(image),
      headerLinks = relationships(image, 'header');
    inspect(zip([...records, bodyLinks, headerLinks]), 0);
    inspect(zip([...records, bodyLinks]), 1);
    inspect(zip([...records, headerLinks]), 1);
    for (const invalid of [
      image.replace('rId1', 'rId2'),
      image.replace('/image"', '/styles"'),
      image.replace('media/picture.png', 'document.xml'),
      image.replace('Target=', 'TargetMode="External" Target='),
      image + image,
    ])
      inspect(zip([...records, headerLinks, relationships(invalid)]), 1);
  },
);

it('handles many unrelated defaults while preserving per-part overrides and default uniqueness', () => {
  const defaults = Array.from(
    { length: 4096 },
    (_, i) =>
      '<Default Extension="unused' + String(i) + '" ContentType="application/octet-stream"/>',
  ).join('');
  const padding = Array.from({ length: 1024 }, (_, i) => ({
    name: 'media/' + String(i) + 'a'.repeat(160) + '.BIN',
    stored: true,
  }));
  const defaultXml = '<Default Extension="ALT" ContentType="application/xml"/>';
  const packageWith = (extra: string) =>
    zip([
      {
        ...types,
        content: types.content
          .replace(main.name, 'word/main.alt')
          .replace('</Types>', defaults + defaultXml + extra + '</Types>'),
      },
      { ...root, content: root.content.replace(main.name, 'word/main.alt') },
      { ...main, name: 'word/main.alt' },
      ...padding,
    ]);
  inspect(packageWith(''), 0);
  inspect(packageWith(defaultXml.replace('ALT', 'alt')), 43);
  inspect(
    packageWith(
      '<Default Extension="unusedActive" ContentType="application/vnd.ms-office.vbaProject"/>',
    ),
    43,
  );
});
