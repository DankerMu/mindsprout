import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  attempt,
  call,
  counterIds,
  framedSse,
  liveSse,
  materialRequest,
  oversizedSuccesses,
  sentAt,
  sequence,
} from '../../../../../tests/support/provider-transport';
import { generate } from '../../application/generate';
import { createOpenAICompatibleProvider } from './openai-compatible';

const MODEL = 'material-test';
const BASE_URL = 'https://material.example.test/v1';
const DONE = 'data: [DONE]\n\n';
const ROOT_WIRE = { id: 'a', name: 'add_children', args: JSON.stringify(call('root', 'n')) };
const CUT_WIRE = { ...ROOT_WIRE, args: '{' };
const outside = vi.fn(() => {
  throw Error('Unexpected request');
});
beforeEach(() => {
  vi.stubGlobal('fetch', outside);
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(outside).not.toHaveBeenCalled();
});

function turnSse(calls: readonly { id: string; name: string; args: string }[], finish: string) {
  const delta = {
    tool_calls: calls.map(({ id, name, args }, index) => ({
      index,
      id,
      type: 'function',
      function: { name, arguments: args },
    })),
  };
  const choices = [{ index: 0, delta, finish_reason: finish }];
  return 'data: ' + JSON.stringify({ choices }) + '\n\n' + DONE;
}
const visuals = [
  { id: 1, observation: 'First chart' },
  { id: 3, observation: 'Second chart' },
];
const evidence = { id: 'v', name: 'record_visuals', args: JSON.stringify({ visuals }) };

function run(
  task: ReturnType<typeof materialRequest>,
  replies: (Response | string)[],
  userEndpoint = true,
) {
  const wire = sequence(replies, (r) => (typeof r === 'string' ? framedSse(r) : r));
  const fetch = vi.fn(wire.fetch);
  const caller = new AbortController();
  const log = { info: vi.fn() };
  const options = {
    model: MODEL,
    baseURL: BASE_URL,
    idFactory: counterIds('srv'),
    fetch,
    userEndpoint,
  };
  const provider = createOpenAICompatibleProvider(options);
  const config = { providerId: 'openai-compatible', model: MODEL, log };
  const result = attempt(generate(provider, task, caller.signal, config));
  return { ...wire, fetch, caller, result, log };
}

it('resends ordered inline images with the original table and labels on continuation', async () => {
  const { sent, result } = run(materialRequest(), [
    turnSse([evidence], 'tool_calls'),
    turnSse([ROOT_WIRE], 'stop'),
  ]);
  expect(await result).toMatchObject({ error: undefined, emitted: [{ type: 'op' }] });
  expect(sent).toHaveLength(2);
  for (const { body, url, headers } of sent) {
    expect(url.href).toBe(BASE_URL + '/chat/completions');
    expect(headers.has('authorization')).toBe(false);
    expect(body.model).toBe(MODEL);
    const messages = body.messages as unknown[];
    expect(JSON.stringify(messages[0])).not.toContain('private');
    expect(messages[1]).toStrictEqual({
      role: 'user',
      content: [
        { type: 'text', text: '[part 1 page 1 image]\n' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AQI=' } },
        { type: 'text', text: '[part 2 page 2 table]\nprivate\t2\n' },
        { type: 'text', text: '[part 3 page 2 image]\n' },
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,Aw==' } },
      ],
    });
  }
  expect((sentAt(sent, 2).body.messages as unknown[])[3]).toMatchObject({
    role: 'tool',
    tool_call_id: 'v',
    content: 'ok',
  });
});

it.each([true, false])(
  'stops redirects without reading a material response body (user %s)',
  async (user) => {
    const source = liveSse();
    if (user) source.cancel.mockRejectedValueOnce(Error('private'));
    source.push('private');
    source.end();
    const redirect = new Response(source.response.body, {
      status: 307,
      headers: { location: 'https://other.invalid', 'content-length': '9999999' },
    });
    const { result, sent, fetch } = run(materialRequest('paste'), [redirect], user);
    expect(await result).toMatchObject({ error: { code: 'refused' }, emitted: [] });
    expect(fetch.mock.calls[0]?.[1]?.redirect).toBe('manual');
    expect(source.cancel).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(1);
  },
);

function rejection(status: number, error: unknown) {
  return status
    ? Response.json({ error }, { status })
    : 'data: ' + JSON.stringify({ error }) + '\n\n' + DONE;
}

const unsupported = {
  type: 'invalid_request_error',
  message: 'Image input is unsupported for this model: private',
};
const coded = { code: 'unsupported_image_input', message: 'private' };
const typed = { type: 'unsupported_image_input', message: 'Unsupported modality: private' };
it.each([
  [
    400,
    { message: "Invalid content type. 'image_url' is only supported by certain models: private" },
  ],
  [
    0,
    { message: "Invalid content type. 'image_url' is only supported by certain models: private" },
  ],
  [400, { message: 'This model does not support "image_url" input: private' }],
  [0, { message: 'This model does not support "image_url" input: private' }],
  [400, { message: 'This model does not support `image_url` input: private' }],
  [0, { message: 'This model does not support `image_url` input: private' }],
  [400, typed],
  [0, typed],
  [400, unsupported],
  [403, coded],
  [400, { message: 'image_url is only supported by certain models' }],
  [0, { message: 'The model does not support image_url input.' }],
  [415, coded],
  [422, { message: 'This model does not support images' }],
  [400, { code: 'unsupported_image_input' }],
  [0, unsupported],
  [0, coded],
  [0, { code: 'unsupported_image_input' }],
] as const)(
  'stops an explicit image rejection %i / %j after one request',
  async (status, error) => {
    const reply = rejection(status, error);
    const { result, sent, log } = run(materialRequest(), [reply]);
    const outcome = await result;
    expect(outcome).toMatchObject({ error: { code: 'vision-unavailable' }, emitted: [] });
    expect(outcome.error).not.toHaveProperty('cause');
    expect(String(outcome.error) + JSON.stringify(log.info.mock.calls)).not.toContain('private');
    expect(sent).toHaveLength(1);
  },
);
it.each([
  [materialRequest('paste'), 400, coded],
  [materialRequest('paste'), 400, typed],
  [materialRequest('paste'), 0, typed],
  [materialRequest(), 0, { ...typed, type: 'invalid_request_error' }],
  [materialRequest(), 400, { message: "Invalid 'image_url' value" }],
  [materialRequest(), 400, { message: 'preview_image_url is only supported by certain models.' }],
  [materialRequest(), 0, { message: "This model does not support 'image_url_format'." }],
  [materialRequest(), 400, { ...typed, type: 'invalid_request_error' }],
  [materialRequest(), 415, { message: 'Unsupported media type' }],
  [materialRequest(), 400, null],
  [materialRequest(), 400, { code: 'invalid_size' }],
  [materialRequest(), 500, unsupported],
] as const)('retains transport failure classification %#', async (task, status, error) => {
  const reply = () => rejection(status, error);
  const { result, sent } = run(task, [reply(), reply()]);
  expect(await result).toMatchObject({ error: { code: 'provider-error' }, emitted: [] });
  expect(sent).toHaveLength(2);
});

const note = { segment: 1, summary: 'private report', visuals };
const extract = { name: 'record_segment', id: 's', args: JSON.stringify(note) };
const title = { id: 't', name: 'set_title', args: '{}' };
const other = { id: 'x', name: 'other', args: '{}' };

it('extracts once without exposing evidence to the caller', async () => {
  const sink = vi.fn();
  const { result, sent } = run(materialRequest('segment', sink), [
    turnSse([extract], 'tool_calls'),
  ]);
  expect(await result).toEqual({ error: undefined, emitted: [] });
  expect(sink.mock.calls).toEqual([[note]]);
  expect(sent).toHaveLength(1);
});

it.each([
  ['node', [title], 'tool_calls', 'material-incomplete'],
  ['node', [{ ...title, args: '"valid string"' }], 'stop', 'material-incomplete'],
  ['node', [{ ...title, args: '{' }], 'stop', 'invalid-output'],
  ['segment', [ROOT_WIRE, other], 'stop', 'material-incomplete'],
  ['segment', [other, ROOT_WIRE], 'stop', 'invalid-output'],
  ['segment', [title], 'stop', 'material-incomplete'],
  ['segment', [title], 'content_filter', 'refused'],
  ['segment', [ROOT_WIRE, CUT_WIRE], 'stop', 'invalid-output'],
  ['segment', [CUT_WIRE], 'tool_calls', 'invalid-output'],
  ['segment', [{ ...extract, args: '' }], 'tool_calls', 'invalid-output'],
  ['segment', [{ ...extract, args: '{' }], 'tool_calls', 'invalid-output'],
  ['segment', [{ ...extract, args: '{}' }], 'stop', 'material-incomplete'],
  ['segment', [extract, { ...extract, id: 'r' }], 'stop', 'material-incomplete'],
  ['segment', [extract, ROOT_WIRE], 'tool_calls', 'invalid-output'],
  ['segment', [], 'stop', 'material-incomplete'],
] as const)(
  'judges material tools in delivery order case %#',
  async (scope, calls, finish, code) => {
    const sink = vi.fn();
    const reply = turnSse(calls, finish);
    const { result, sent } = run(materialRequest(scope, sink), [reply, reply]);
    expect(await result).toMatchObject({ error: { code }, emitted: [] });
    expect(sent).toHaveLength(code === 'invalid-output' ? 2 : 1);
    expect(sink).not.toHaveBeenCalled();
  },
);

it('cancels a segment without reporting a note and aborts the request', async () => {
  const sink = vi.fn();
  const { result, caller, sent } = run(materialRequest('segment', sink), [liveSse().response]);
  await vi.waitFor(() => {
    expect(sent).toHaveLength(1);
  });
  caller.abort();
  expect(await result).toEqual({ emitted: [], error: undefined });
  expect(sent).toHaveLength(1);
  expect(sentAt(sent, 1).signal?.aborted).toBe(true);
  expect(sink).not.toHaveBeenCalled();
});

it('cancels oversized user responses including a retry before any material output', async () => {
  const overflow = oversizedSuccesses('data: ');
  const { result, sent } = run(
    materialRequest(),
    overflow.map((item) => item.response),
  );
  expect(await result).toMatchObject({ emitted: [], error: { code: 'provider-error' } });
  expect(sent).toHaveLength(2);
  for (const item of overflow) expect(item.cancel).toHaveBeenCalled();
});
