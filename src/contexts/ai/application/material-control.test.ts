import { expect, it } from 'vitest';
import {
  encodeMaterialControl,
  materialControlSchema,
  projectMaterialRun,
} from './material-control';

const root = { id: 'r', text: '根', children: [] };
const control = {
  title: 'A"\n',
  targetId: 'r',
  roots: [root],
  scope: 'map',
  phase: 'plan',
} as const;

it('validates a detached childless root and canonically encodes control without a BOM', () => {
  const value = materialControlSchema.parse(control);
  expect(value).toStrictEqual(control);
  expect(Buffer.from(encodeMaterialControl(value)).toString()).toBe(
    '{"phase":"plan","roots":[{"children":[],"id":"r","text":"根"}],"scope":"map","targetId":"r","title":"A\\"\\n"}',
  );
});

const plan = {
  destination: { kind: 'user', model: '🦋', origin: 'https://example.org:443' },
  source: { format: 'md', bytes: 4, pages: 0, visuals: 0, textBytes: 1 },
  strategy: 'segmented',
  segments: 1,
  maxCalls: 18,
  contextTokens: 24000,
  binding: 'issued',
  targetId: 'r',
  scope: 'map',
} as const;

const run = { ...control, phase: 'run', plan } as const;

it('requires the complete public echo only on run and sorts all nested objects', () => {
  const value = materialControlSchema.parse(run);
  expect(value).toStrictEqual(run);
  const expected =
    '{"phase":"run","plan":{"binding":"issued","contextTokens":24000,"destination":{"kind":"user","model":"🦋","origin":"https://example.org:443"},"maxCalls":18,"scope":"map","segments":1,"source":{"bytes":4,"format":"md","pages":0,"textBytes":1,"visuals":0},"strategy":"segmented","targetId":"r"},"roots":[{"children":[],"id":"r","text":"根"}],"scope":"map","targetId":"r","title":"A\\"\\n"}';
  expect(Buffer.from(encodeMaterialControl(value))).toStrictEqual(Buffer.from(expected));
});

it.each([
  { ...control, plan },
  { ...control, phase: 'run' },
  { ...run, plan: { ...plan, binding: '' } },
  { ...run, plan: { ...plan, source: { ...plan.source, filename: 'private' } } },
  { ...run, plan: { ...plan, destination: { ...plan.destination, key: 'private' } } },
  ...[
    'private',
    'ftp://host',
    'https://host/private',
    'https://host?query',
    'http://u@host',
    'https://host#private',
  ].map((origin) => ({ ...run, plan: { ...plan, destination: { ...plan.destination, origin } } })),
  { ...run, plan: { ...plan, destination: { ...plan.destination, kind: 'mock' } } },
  { ...run, plan: { ...plan, maxCalls: 0 } },
  { ...run, plan: { ...plan, segments: 1.25 } },
  { ...run, plan: { ...plan, source: { ...plan.source, visuals: -1 } } },
  { ...control, phase: 'other' },
  { ...control, outline: [] },
  { ...control, scope: 'node', targetId: 'missing' },
  { ...control, roots: [root, { ...root, id: 's' }] },
  { ...control, roots: [{ ...root, children: [{ ...root, id: 's' }] }] },
  { ...control, scope: 'node', roots: [root, { ...root, id: 's', children: [root] }] },
])('rejects invalid control and echo %#', (value) => {
  expect(materialControlSchema.safeParse(value).success).toBe(false);
});

it('projects the complete run against the actual control and framing lengths', () => {
  const value = materialControlSchema.parse(control);
  const exact = 1_048_576;
  const body = 23_068_672;
  const overhead = Buffer.byteLength(JSON.stringify({ ...run, title: '' }));
  const sized = { ...value, title: 'x'.repeat(exact - overhead) };
  const observed = { control: sized, controlBytes: exact - 20, bodyBytes: body - 20 };
  expect(projectMaterialRun(observed, plan)).toEqual({ controlBytes: exact, bodyBytes: body });
  expect(() => projectMaterialRun({ ...observed, bodyBytes: body - 19 }, plan)).toThrow(
    expect.objectContaining({ status: 413, code: 'material-too-large' }),
  );
  expect(() => projectMaterialRun(observed, { ...plan, binding: 'issued+' })).toThrow(
    expect.objectContaining({ status: 413, code: 'material-too-large', limit: 'control' }),
  );
});

it('keeps array order and a deep node target without changing the outline', () => {
  const chain = Array.from({ length: 20_000 }, () => '{"children":[').join('');
  const suffix = Array.from(
    { length: 20_000 },
    (_, i) => '],"id":"' + String(19_999 - i) + '","text":""}',
  ).join('');
  const raw =
    '{"phase":"plan","roots":[{"children":[],"id":"r","text":"根"},' +
    chain +
    suffix +
    '],"scope":"node","targetId":"19999","title":""}';
  const parsed = materialControlSchema.parse(JSON.parse(raw));
  expect(Buffer.from(encodeMaterialControl(parsed)).toString()).toBe(raw);
  expect(
    materialControlSchema.safeParse(JSON.parse(raw.replace('"id":"19999"', '"id":"r"'))).success,
  ).toBe(false);
});
