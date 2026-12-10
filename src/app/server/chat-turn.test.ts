import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TreeOp } from '@/contexts/ai/acl/map';
import { summaryTask } from '@/contexts/ai/application/summary-prompt';
import type { StreamEnd } from './ai-route';

const mocks = vi.hoisted(() => ({ append: vi.fn(), warnLog: vi.fn(), errorLog: vi.fn() }));
vi.mock('@/shared/logger', () => ({ logger: { warn: mocks.warnLog, error: mocks.errorLog } }));

import { storeTurnAtEnd } from './chat-turn';

const MESSAGE = '私密问题';
const REPLY = '私密回答';
// The task the stream sent, carried by its end; only its text counts. 'abcdef' is 6 ASCII units
// (2 tokens) and '你好' 2 non-ASCII units (3 tokens): estimate 5.
const TASK = {
  ...summaryTask(null, []),
  system: 'abc',
  messages: [{ role: 'user' as const, text: 'def' }],
  user: '你好',
};
const ESTIMATE = 5;
const NO_CHANGES = { added: 0, updated: 0, deleted: 0, moved: 0 };
const ADD_TWO: TreeOp = {
  op: 'add_children',
  parentId: 'b',
  children: [{ id: 'n1', text: '新', children: [{ id: 'n2', text: '更新' }] }],
};
const MOVE: TreeOp = { op: 'move_node', id: 'b', newParentId: 'root', index: 0 };

function hook() {
  return storeTurnAtEnd({
    history: { append: mocks.append },
    mapId: 'map-id',
    message: MESSAGE,
  });
}

function end(outcome: StreamEnd['outcome'], extra: Partial<StreamEnd> = {}): StreamEnd {
  return { outcome, task: TASK, text: '', ops: [], inputTokens: 1200, ...extra };
}

function stored(
  status: string,
  assistantText: string,
  changes: object,
  inputTokens: number | null,
) {
  return {
    kind: 'turn',
    userText: MESSAGE,
    assistantText,
    changes,
    status,
    inputTokens,
    estimatedTokens: ESTIMATE,
  };
}

beforeEach(() => {
  mocks.append.mockResolvedValue(undefined);
});
afterEach(() => {
  expect(mocks.errorLog).not.toHaveBeenCalled();
  vi.resetAllMocks();
});

describe('storeTurnAtEnd', () => {
  it.each<[string, StreamEnd, ReturnType<typeof stored>]>([
    [
      'Text-only done: completed with the reply and all counts 0',
      end('done', { text: REPLY }),
      stored('completed', REPLY, NO_CHANGES, 1200),
    ],
    [
      'Done with nothing sent: still completed',
      end('done', { inputTokens: null }),
      stored('completed', '', NO_CHANGES, null),
    ],
    [
      'Stop after some text: stopped with the text sent',
      end('aborted', { text: '片段', inputTokens: null }),
      stored('stopped', '片段', NO_CHANGES, null),
    ],
    [
      'Stop after ops only: stopped, counting every op sent',
      end('aborted', { ops: [ADD_TWO, MOVE] }),
      stored('stopped', '', { ...NO_CHANGES, added: 2, moved: 1 }, 1200),
    ],
    [
      'Failure after an edit: failed with the reply and the op sent',
      end('error', { ops: [{ op: 'delete_node', id: 'c' }], text: REPLY }),
      stored('failed', REPLY, { ...NO_CHANGES, deleted: 1 }, 1200),
    ],
  ])('%s', async (_name, streamEnd, row) => {
    await expect(hook()(streamEnd)).resolves.toBeUndefined();

    expect(mocks.append).toHaveBeenCalledExactlyOnceWith('map-id', row);
    expect(mocks.warnLog).not.toHaveBeenCalled();
  });

  it.each(['aborted', 'error'] as const)(
    'Nothing sent before %s: no turn is stored',
    async (outcome) => {
      await hook()(end(outcome));

      expect(mocks.append).not.toHaveBeenCalled();
    },
  );

  it('Storing fails: one warn without content, and the hook still resolves', async () => {
    // Postgres errors carry the query parameters: the message and the reply.
    mocks.append.mockRejectedValue(new Error(`insert failed: ${MESSAGE} ${REPLY}`));

    await expect(hook()(end('done', { text: REPLY }))).resolves.toBeUndefined();

    expect(mocks.warnLog).toHaveBeenCalledExactlyOnceWith({
      event: 'ai.chat.store.failed',
      errorName: 'Error',
    });
    const logged = JSON.stringify(mocks.warnLog.mock.calls);
    for (const text of [MESSAGE, REPLY]) expect(logged).not.toContain(text);
  });
});
