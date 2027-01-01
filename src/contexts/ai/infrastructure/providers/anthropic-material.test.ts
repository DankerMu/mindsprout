import { expect, expectTypeOf, it, vi } from 'vitest';
import { rawToolUse, toolUse } from '../../../../../tests/support/anthropic-sse';
import {
  attempt,
  call,
  counterIds,
  sequence,
  materialRequest,
  liveSse,
  oversizedSuccesses,
} from '../../../../../tests/support/provider-transport';
import { generate } from '../../application/generate';
import type { MaterialTask } from '../../application/import-prompt';
import type { Provider } from '../../application/provider';
import { createAnthropicProvider } from './anthropic';

const visuals = [
  { id: 1, observation: 'Chapter one' },
  { id: 3, observation: 'Chapter two' },
];

function frames(events: { type: string }[]) {
  return events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join('');
}

function turn(blocks: { type: string }[], stopReason = 'end_turn') {
  const delta = { type: 'message_delta', delta: { stop_reason: stopReason } };
  const events = [...blocks, delta, { type: 'message_stop' }];
  return new Response(frames(events), { headers: { 'content-type': 'text/event-stream' } });
}
const record = rawToolUse(0, 'v', JSON.stringify({ visuals }), 'record_visuals');
const add = toolUse(0, 'c', call('root', 'n'));

function start(task: MaterialTask, replies: Response[], userEndpoint = false) {
  const wire = sequence(replies, (response) => response);
  const fetch = vi.fn(wire.fetch);
  const model = 'claude-fixture';
  const options = { model, apiKey: 'fixture-only', idFactory: counterIds('srv') };
  const provider = createAnthropicProvider({ ...options, userEndpoint, fetch });
  const log = { info: vi.fn() };
  const caller = new AbortController();
  const events = generate(provider, task, caller.signal, { providerId: 'anthropic', model, log });
  return { events, caller, log, fetch, sent: wire.sent };
}

function run(...args: Parameters<typeof start>) {
  const job = start(...args);
  return { ...job, result: attempt(job.events) };
}

it('caches the last ordered block and preserves the same inline evidence across turns', async () => {
  expectTypeOf<Provider>().not.toExtend<Provider<MaterialTask>>();
  const { result, sent } = run(materialRequest(), [turn(record, 'tool_use'), turn(add)]);
  expect(await result).toMatchObject({ error: undefined, emitted: [{ type: 'op' }] });
  expect(sent).toHaveLength(2);
  for (const { body, headers } of sent) {
    const output = { effort: 'medium' };
    expect(body).toMatchObject({
      model: 'claude-fixture',
      max_tokens: 8000,
      output_config: output,
    });
    expect(body).not.toHaveProperty('fallbacks');
    expect(headers.get('anthropic-beta') ?? '').not.toContain('fallback');
    expect(JSON.stringify(body.system)).not.toContain('private');
    expect((body.messages as unknown[])[0]).toStrictEqual({
      role: 'user',
      content: [
        { type: 'text', text: '[part 1 page 1 image]\n' },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQI=' } },
        { type: 'text', text: '[part 2 page 2 table]\nprivate\t2\n' },
        { type: 'text', text: '[part 3 page 2 image]\n' },
        {
          type: 'image',
          source: { type: 'base64', media_type: 'image/jpeg', data: 'Aw==' },
          cache_control: { type: 'ephemeral' },
        },
      ],
    });
  }
  expect((sent[1]?.body.messages as unknown[])[2]).toEqual({
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: 'v', content: 'ok' }],
  });
});

const note = { segment: 1, summary: 'private summary', visuals };
const extract = rawToolUse(0, 's', JSON.stringify(note), 'record_segment');

it('releases the note once without a continuation or wire evidence event', async () => {
  const accept = vi.fn();
  const { result, sent } = run(materialRequest('segment', accept), [turn(extract, 'tool_use')]);
  expect(await result).toStrictEqual({ error: undefined, emitted: [] });
  expect(accept.mock.calls).toEqual([[note]]);
  expect(sent).toHaveLength(1);
});

it.each([
  ['node title', materialRequest('node'), 'set_title', '{}', 'material-incomplete'],
  ['segment tree', materialRequest('segment'), 'add_children', '{}', 'material-incomplete'],
  ['segment title', materialRequest('segment'), 'set_title', '{}', 'material-incomplete'],
  ['malformed wire', materialRequest('segment'), 'add_children', '{', 'invalid-output'],
  ['unrelated', materialRequest('segment'), 'other', '{}', 'invalid-output'],
  ['malformed evidence', materialRequest('segment'), 'record_segment', '{}', 'material-incomplete'],
] as const)('%s respects error precedence', async (_, task, name, json, code) => {
  const reply = () => turn(rawToolUse(0, 'x', json, name));
  const { result, sent } = run(task, [reply(), reply()]);
  expect(await result).toMatchObject({ error: { code }, emitted: [] });
  expect(sent).toHaveLength(code === 'invalid-output' ? 2 : 1);
});

it.each([[], [...extract, ...rawToolUse(1, 's2', JSON.stringify(note), 'record_segment')]])(
  'rejects absent or duplicate evidence %#',
  async (...events) => {
    const onSegment = vi.fn();
    const { result, sent } = run(materialRequest('segment', onSegment), [turn(events)]);
    expect(await result).toMatchObject({ error: { code: 'material-incomplete' }, emitted: [] });
    expect(onSegment).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
  },
);

const paste = materialRequest('paste');
const visual = materialRequest();
const structured = { error: { details: { error_code: 'unsupported_image_input' } } };
const unsupported = 'vision-unavailable';
const fallback = { type: 'content_block_start', index: 0, content_block: { type: 'fallback' } };
const iterations = [{ type: 'fallback_message' }];
const usage = { type: 'message_start', message: { usage: { iterations } } };
const message = 'This model does not support image input: private';
const rejection = { type: 'error', error: { type: 'invalid_request_error', message } };
it.each([
  ['visual fallback', visual, turn([fallback]), unsupported],
  ['fallback usage', visual, turn([usage]), unsupported],
  ['text fallback', paste, turn([fallback]), 'refused'],
  ['image rejection', visual, Response.json(rejection, { status: 400 }), unsupported],
  ['stream rejection', visual, turn([rejection]), unsupported],
  ['structured refusal', visual, Response.json(structured, { status: 422 }), unsupported],
] as const)('does not replay %s or disclose the response', async (_, task, response, code) => {
  const { result, sent, log } = run(task, [response], true);
  const outcome = await result;
  expect(sent[0]?.body).not.toHaveProperty('fallbacks');
  expect(outcome).toMatchObject({ error: { code }, emitted: [] });
  expect(outcome.error).not.toHaveProperty('cause');
  expect(String(outcome.error) + JSON.stringify(log.info.mock.calls)).not.toContain('private');
  expect(sent).toHaveLength(1);
});

it('rejects a fallback after a successful visual turn without replay', async () => {
  const { result, sent } = run(visual, [turn(record, 'tool_use'), turn([fallback])]);
  expect(await result).toMatchObject({ error: { code: 'vision-unavailable' }, emitted: [] });
  expect(sent).toHaveLength(2);
});

it.each([true, false])(
  'never follows a material redirect or waits for its body (user: %s)',
  async (user) => {
    const stream = liveSse();
    stream.push('private');
    stream.end();
    const redirect = new Response(stream.response.body, {
      status: 307,
      headers: { location: 'https://other.invalid', 'content-length': '9999999' },
    });
    const { result, sent, fetch } = run(materialRequest(), [redirect], user);
    expect(await result).toMatchObject({ error: { code: 'refused' }, emitted: [] });
    expect(fetch.mock.calls[0]?.[1]?.redirect).toBe('manual');
    expect(sent).toHaveLength(1);
    expect(stream.cancel).toHaveBeenCalledTimes(1);
  },
);

it('bounds user streams and retries an unrelated wire failure only once', async () => {
  const bodies = oversizedSuccesses('data: ');
  const responses = bodies.map((b) => b.response);
  const { result, sent } = run(visual, responses, true);
  expect(await result).toMatchObject({ error: { code: 'provider-error' }, emitted: [] });
  expect(sent).toHaveLength(2);
  for (const body of bodies) expect(body.cancel).toHaveBeenCalled();
});

it('forwards cancellation to the live material wire without publishing a note', async () => {
  const stream = liveSse();
  const accept = vi.fn();
  const task = materialRequest('segment', accept);
  const { result, caller, sent } = run(task, [stream.response], true);
  await vi.waitFor(() => {
    expect(sent).toHaveLength(1);
  });
  caller.abort();
  expect(await result).toEqual({ emitted: [], error: undefined });
  expect(sent[0]?.signal?.aborted).toBe(true);
  expect(accept).not.toHaveBeenCalled();
});

it.each([
  'Image input is unsupported for this model',
  'Unsupported image input',
  "This model doesn't support images",
])('stops both HTTP and streamed image rejection: %s', async (detail) => {
  const event = { ...rejection, error: { ...rejection.error, message: detail + ': private' } };
  for (const response of [Response.json(event, { status: 400 }), turn([event])]) {
    const { result, sent, log } = run(visual, [response], true);
    const outcome = await result;
    expect(outcome).toMatchObject({ error: { code: unsupported }, emitted: [] });
    expect(String(outcome.error) + JSON.stringify(log.info.mock.calls)).not.toContain('private');
    expect(sent).toHaveLength(1);
  }
});

it.each([
  [visual, 415, structured, unsupported, 1],
  [paste, 415, structured, 'provider-error', 2],
  [visual, 415, { error: { message: 'wrong content type' } }, 'provider-error', 2],
  [visual, 500, rejection, 'provider-error', 2],
] as const)(
  'distinguishes capability signals from HTTP failures %#',
  async (task, status, body, code, count) => {
    const response = () => Response.json(body, { status });
    const { result, sent } = run(task, [response(), response()]);
    expect(await result).toMatchObject({ error: { code }, emitted: [] });
    expect(sent).toHaveLength(count);
  },
);

it.each([
  [materialRequest('segment'), rawToolUse(0, 'other', '{}', 'other')],
  [materialRequest('node'), [...record, ...rawToolUse(1, 'title', '{}', 'set_title')]],
] as const)(
  'waits for refusal after an unoffered call and suppresses later output %#',
  async (task, blocks) => {
    const response = (end: string) =>
      turn([...blocks, ...toolUse(2, 'late', call('root', 'n'))], end);
    for (const [end, code, count] of [
      ['refusal', 'refused', 1],
      ['end_turn', 'invalid-output', 2],
    ] as const) {
      const { result, sent } = run(task, [response(end), response(end)]);
      expect(await result).toMatchObject({ error: { code }, emitted: [] });
      expect(sent).toHaveLength(count);
    }
  },
);

const badTree = rawToolUse(1, 'bad', '{}');
const badEvidence = rawToolUse(0, 'bad', '{}', 'record_visuals');
it.each([
  ['bad tree after evidence', visual, [...record, ...badTree], 'invalid-output'],
  [
    'malformed JSON',
    visual,
    rawToolUse(0, 'v', '{"private":truX}', 'record_visuals'),
    'invalid-output',
  ],
  ['truncated JSON', paste, rawToolUse(0, 'c', '{'), 'invalid-output'],
  ['bad paste call', paste, badTree, 'invalid-output'],
  ['bad visual record', visual, badEvidence, 'material-incomplete'],
  ['premature tree', visual, badTree, 'material-incomplete'],
] as const)(
  'prioritises refusal over %s and keeps the first error on normal end',
  async (_, task, blocks, normal) => {
    const reply = (reason: string) =>
      turn([...blocks, ...toolUse(2, 'later', call('root', 'n'))], reason);
    for (const [reason, code] of [
      ['refusal', 'refused'],
      ['end_turn', normal],
    ] as const) {
      const { result, sent } = run(task, [reply(reason), reply(reason)]);
      expect(await result).toMatchObject({ emitted: [], error: { code } });
      expect(sent).toHaveLength(code === 'invalid-output' ? 2 : 1);
    }
  },
);

it('lets a transport failure override bad evidence without publishing a segment note', async () => {
  const accept = vi.fn();
  const task = materialRequest('segment', accept);
  const reply = () =>
    turn([...extract, ...rawToolUse(1, 'dup', '{}', 'record_segment')], 'unexpected');
  const { result, sent } = run(task, [reply(), reply()]);
  expect(await result).toMatchObject({ emitted: [], error: { code: 'provider-error' } });
  expect(sent).toHaveLength(2);
  expect(accept).not.toHaveBeenCalled();
});

it('keeps reading after a bad call until an explicit vision rejection', async () => {
  const { result, sent } = run(visual, [turn([...badEvidence, rejection])]);
  expect(await result).toMatchObject({ emitted: [], error: { code: 'vision-unavailable' } });
  expect(sent).toHaveLength(1);
});

it('forwards valid paste ops before the verdict and never replays a later refusal', async () => {
  const stream = liveSse();
  const { events, sent } = start(paste, [stream.response]);
  stream.push(frames([...add, ...badTree]));
  expect(await events.next()).toMatchObject({ done: false, value: { type: 'op' } });
  stream.push(await turn([], 'refusal').text());
  stream.end();
  expect(await attempt(events)).toMatchObject({ emitted: [], error: { code: 'refused' } });
  expect(sent).toHaveLength(1);
});

it('accepts an abort while awaiting a verdict after an invalid material call', async () => {
  const stream = liveSse();
  const marker = { type: 'message_start', message: { usage: { input_tokens: 17 } } };
  stream.push(frames([...badEvidence, marker]));
  const { events, caller, sent } = start(visual, [stream.response], true);
  expect(await events.next()).toMatchObject({
    done: false,
    value: { type: 'usage', inputTokens: 17 },
  });
  caller.abort();
  expect(await attempt(events)).toEqual({ emitted: [], error: undefined });
  expect(sent).toHaveLength(1);
  expect(sent[0]?.signal?.aborted).toBe(true);
});
