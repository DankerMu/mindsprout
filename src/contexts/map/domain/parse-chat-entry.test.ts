import { describe, expect, it } from 'vitest';
import { deepFreeze, errorFrom } from '../../../../tests/support/map-domain';
import type { ChatSummaryMarker, ChatTurn } from './chat-history';
import { TreeOpError } from './errors';
import { parseChatEntry } from './parse-chat-entry';

// The turn of chat-history "Turn holds what was streamed".
function turn(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '41',
    kind: 'turn',
    userText: '列出要点',
    assistantText: '好的，已添加。',
    changes: { added: 2, updated: 0, deleted: 0, moved: 0 },
    status: 'completed',
    createdAt: '2026-12-10T08:00:00.000Z',
    ...fields,
  };
}

function summary(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: '42', kind: 'summary', createdAt: '2026-12-10T08:05:00.000Z', ...fields };
}

function without(input: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([name]) => name !== key));
}

function expectInvalidEntry(input: unknown): Error {
  const before = structuredClone(input);
  deepFreeze(input);
  const error = errorFrom(() => parseChatEntry(input));
  expect(input).toStrictEqual(before);
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(TreeOpError);
  if (!(error instanceof Error)) throw error;
  expect(error.message).toMatch(/^Invalid chat entry — /);
  return error;
}

describe('parseChatEntry', () => {
  it.each(['completed', 'stopped', 'failed'] as const)('accepts a %s turn', (status) => {
    const input = turn({ status });
    const expected: ChatTurn = {
      id: '41',
      kind: 'turn',
      userText: '列出要点',
      assistantText: '好的，已添加。',
      changes: { added: 2, updated: 0, deleted: 0, moved: 0 },
      status,
      createdAt: '2026-12-10T08:00:00.000Z',
    };
    expect(parseChatEntry(input)).toStrictEqual(expected);
  });

  it('accepts a turn with an empty reply', () => {
    expect(parseChatEntry(turn({ assistantText: '' }))).toStrictEqual(turn({ assistantText: '' }));
  });

  it('accepts a summary marker', () => {
    const expected: ChatSummaryMarker = {
      id: '42',
      kind: 'summary',
      createdAt: '2026-12-10T08:05:00.000Z',
    };
    expect(parseChatEntry(summary())).toStrictEqual(expected);
  });

  it.each(['note', 'Turn', '', undefined])('rejects the unknown kind %j', (kind) => {
    const error = expectInvalidEntry(turn({ kind }));
    expect(error.message).toContain('kind:');
  });

  it.each(['pending', 'Completed', '', null])('rejects the unknown status %j', (status) => {
    const error = expectInvalidEntry(turn({ status }));
    expect(error.message).toContain('status:');
  });

  it.each(['id', 'kind', 'userText', 'assistantText', 'changes', 'status', 'createdAt'])(
    'rejects a turn without %s',
    (key) => {
      const error = expectInvalidEntry(without(turn(), key));
      expect(error.message).toContain(`${key}:`);
    },
  );

  it.each(['id', 'kind', 'createdAt'])('rejects a summary marker without %s', (key) => {
    const error = expectInvalidEntry(without(summary(), key));
    expect(error.message).toContain(`${key}:`);
  });

  it.each(['added', 'updated', 'deleted', 'moved'])('rejects changes without %s', (key) => {
    const changes = without({ added: 2, updated: 0, deleted: 0, moved: 0 }, key);
    const error = expectInvalidEntry(turn({ changes }));
    expect(error.message).toContain(`changes.${key}:`);
  });

  it.each([
    ['a turn', turn({ inputTokens: 120 })],
    ['changes', turn({ changes: { added: 2, updated: 0, deleted: 0, moved: 0, recolored: 1 } })],
    ['a summary marker (text)', summary({ text: '摘要正文' })],
    ['a summary marker (assistantText)', summary({ assistantText: '摘要正文' })],
  ])('rejects an extra key on %s', (_name, input) => {
    const error = expectInvalidEntry(input);
    expect(error.message).not.toContain('摘要正文');
  });

  it.each([
    ['negative', -1],
    ['fractional', 1.5],
    ['string', '2'],
  ])('rejects a %s change count', (_name, added) => {
    const error = expectInvalidEntry(
      turn({ changes: { added, updated: 0, deleted: 0, moved: 0 } }),
    );
    expect(error.message).toContain('changes.added:');
  });

  it.each([
    ['numeric id', turn({ id: 41 })],
    ['numeric createdAt', summary({ createdAt: 1765353600000 })],
    ['null userText', turn({ userText: null })],
  ])('rejects a %s', (_name, input) => {
    expectInvalidEntry(input);
  });

  it.each([[null], ['turn'], [42], [[]]])('rejects the non-object %j', (input) => {
    const error = expectInvalidEntry(input);
    expect(error.message).toContain('(entry):');
  });
});
