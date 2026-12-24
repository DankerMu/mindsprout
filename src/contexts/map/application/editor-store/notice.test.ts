import { describe, expect, it } from 'vitest';
import { FakeChatHistory } from '../../../../../tests/support/chat-history';
import { FakeAiSource, type FakeRun } from '../../../../../tests/support/generate-source';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import { RecordingRepository } from '../../../../../tests/support/map-repository-stub';
import {
  GenerateError,
  StorageUnauthorizedError,
  type GenerateErrorCode,
} from '../../domain/errors';
import type { TreeOp } from '../../domain/tree-op';
import { chatNotice } from './chat-notice';
import { createEditorStore } from './editor-store';
import { generationNotice } from './generation-notice';
import { growNotice } from './grow-notice';
import { importNotice } from './import-notice';
import { NO_NOTICE, raisedNotice } from './notice';

// Task 6.1 (design D11, spec notices; fixture #676) through the public editor store. Levels and
// fixed texts are the spec's; per-code failure texts come from the builders, whose own tests pin
// them to the spec tables.

const SESSION_EXPIRED = '登录已过期，请在新标签页重新登录后继续编辑';
const NONE = { notice: null, noticeLevel: null, noticeAction: null };
const EXPIRED = { ...without(SESSION_EXPIRED, 'warning'), noticeAction: { kind: 'relogin' } };
const UNAUTHORIZED = new StorageUnauthorizedError('returned 401');
const child = (parentId: string, id: string): TreeOp => ({
  op: 'add_children',
  parentId,
  children: [{ id, text: id }],
});
const CODES: GenerateErrorCode[] = [
  'timeout',
  'provider-error',
  'invalid-output',
  'refused',
  'ai-unavailable',
  'provider-settings-unavailable',
  'too-large',
  'unauthenticated',
  'network',
  'context-too-large',
  'summary-failed',
  'not-found',
];

type Mode = 'generate' | 'grow' | 'import' | 'chat';
type Act = (h: Harness) => Promise<void>;
type Run = Pick<FakeRun, 'push' | 'pushEvent' | 'finish' | 'fail'>;

const FAILURE_TEXT: Record<Mode, (code: GenerateErrorCode) => string | null> = {
  generate: (code) => generationNotice(code, 0),
  grow: (code) => growNotice(code, 0),
  import: (code) => importNotice(code, 0),
  chat: (code) => chatNotice(code, false),
};

type Harness = ReturnType<typeof harness>;

function harness() {
  const source = new FakeAiSource();
  const repository = new RecordingRepository();
  const history = new FakeChatHistory();
  const store = createEditorStore({ repository, generateSource: source, chatHistory: history });
  store.getState().load(mapOf(node('r')));
  return { store, source, repository, history };
}

// Starts one session of `mode` on the primary root and returns its run.
function begin({ store, source }: Harness, mode: Mode): { done: Promise<void>; run: Run } {
  const state = store.getState();
  state.setChatDraft('问题');
  const [done, runs]: [Promise<void>, Run[]] =
    mode === 'generate'
      ? [state.generate('主题'), source.runs]
      : mode === 'grow'
        ? [state.grow('expand', 'r'), source.growRuns]
        : mode === 'import'
          ? [state.importText('文本', 'node', 'r'), source.importRuns]
          : [state.sendChat(), source.chatRuns];
  const run = runs.at(-1);
  if (run === undefined) throw new Error(`expected a ${mode} run`);
  return { done, run };
}

async function failWith(h: Harness, mode: Mode, error: unknown): Promise<void> {
  const { done, run } = begin(h, mode);
  run.fail(error);
  await done;
}

// A rejected save of a fresh change: 401 raises the session-expiry notice, anything else none.
async function saveRejected({ store, repository }: Harness, error: Error): Promise<void> {
  repository.rejectNext(error);
  store.getState().dispatch({ op: 'update_node', id: 'r', color: 'blue' });
  await store.getState().flush();
}

async function settled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function noticeOf({ store }: Harness) {
  const { notice, noticeLevel, noticeAction } = store.getState();
  return { notice, noticeLevel, noticeAction };
}

function without(notice: string, noticeLevel: string) {
  return { notice, noticeLevel, noticeAction: null };
}

describe('the notice patch', () => {
  it('raises or clears text, level and action together, with no action by default', () => {
    expect(raisedNotice('提示', 'info')).toStrictEqual(without('提示', 'info'));
    expect(raisedNotice(SESSION_EXPIRED, 'warning', { kind: 'relogin' })).toStrictEqual(EXPIRED);
    expect(NO_NOTICE).toStrictEqual(NONE);
    expect(Object.isFrozen(NO_NOTICE)).toBe(true);
  });
});

describe('truncation at the end of an AI session', () => {
  const text = 'AI 输出超出上限，超出的部分未加入导图';
  const capped = { type: 'done', truncated: true } as const;
  const modes = ['generate', 'grow', 'import'] as const;

  it.each(modes)(
    '%s publishes one actionless info notice with the completed group',
    async (mode) => {
      const h = harness();
      const shown: boolean[] = [];
      const unsubscribe = h.store.subscribe((state) => {
        if (state.notice === text) shown.push(!state.generating && !state.groupOpen);
      });
      const { done, run } = begin(h, mode);
      await run.push(child('r', 'a'));
      await run.push(child('a', 'b'));
      expect(noticeOf(h)).toStrictEqual(NONE);
      await run.pushEvent(capped);
      run.finish();
      await done;
      unsubscribe();
      expect(shown).toStrictEqual([true]);
      expect(noticeOf(h)).toStrictEqual(without(text, 'info'));
      expect(h.store.getState().map?.roots[0]?.children).toEqual([
        node('a', [node('b', [], { text: 'b' })], { text: 'a' }),
      ]);
      h.store.getState().undo();
      expect(h.store.getState().canUndo).toBe(false);
      expect(h.store.getState().map?.roots[0]?.children).toEqual([]);

      const next = begin(h, mode);
      expect(noticeOf(h)).toStrictEqual(NONE);
      await next.run.push(child('r', 'a'));
      await next.run.pushEvent({ type: 'done', truncated: false });
      next.run.finish();
      await next.done;
      expect(noticeOf(h)).toStrictEqual(NONE);
    },
  );

  it.each(modes)('%s keeps the failure notice after partial output', async (mode) => {
    const h = harness();
    const { done, run } = begin(h, mode);
    await run.push(child('r', 'a'));
    await run.push(child('a', 'b'));
    run.fail(new GenerateError('provider-error'));
    await done;
    const prefix = { generate: '生成', grow: '生长', import: '导入' }[mode];
    expect(noticeOf(h)).toStrictEqual({
      notice: prefix + '中断：AI 服务出错，请稍后重试',
      noticeLevel: 'error',
      noticeAction: mode === 'generate' ? { kind: 'undo-retry' } : null,
    });
  });

  it.each(modes)(
    '%s cannot publish a late done after Stop or affect the next run',
    async (mode) => {
      const h = harness();
      const first = begin(h, mode);
      await first.run.push(child('r', 'a'));
      h.store.getState().stopGeneration();
      expect(noticeOf(h)).toStrictEqual(NONE);
      const next = begin(h, 'grow');
      await first.run.pushEvent(capped);
      await first.done;
      expect(h.store.getState().generating).toBe(true);
      expect(noticeOf(h)).toStrictEqual(NONE);
      await next.run.pushEvent({ type: 'done', truncated: false });
      next.run.finish();
      await next.done;
      expect(noticeOf(h)).toStrictEqual(NONE);
    },
  );

  it('does not publish a pending completion after leaving the map', async () => {
    const h = harness();
    const { run, done } = begin(h, 'generate');
    await run.push(child('r', 'a'));
    await run.pushEvent(capped);
    expect(noticeOf(h)).toStrictEqual(NONE);
    h.store.getState().load({ ...mapOf(node('x')), id: 'm2' });
    run.finish();
    await done;
    expect(noticeOf(h)).toStrictEqual(NONE);
    expect(h.store.getState().map?.id).toBe('m2');
  });

  it('a stopped Chat cannot use a non-chat completion as a notice', async () => {
    const h = harness();
    const { run, done } = begin(h, 'chat');
    await run.pushEvent(capped);
    run.finish();
    await done;
    expect(noticeOf(h)).toStrictEqual(NONE);
    expect(h.store.getState().chatPanelNotice).toBeNull();
  });

  it('prefers the empty condense notice even if the source reports truncation', async () => {
    const h = harness();
    h.store.getState().load(mapOf(node('r', [node('a'), node('b')])));
    const done = h.store.getState().grow('condense', 'r');
    const run = h.source.growRun(0);
    await run.pushEvent(capped);
    run.finish();
    await done;
    expect(noticeOf(h)).toStrictEqual(without('精简完成：没有可精简的内容', 'info'));
  });

  it.each([true, false])('never reports truncation in Chat (panel open: %s)', async (open) => {
    const h = harness();
    if (open) {
      h.store.getState().setChatOpen(true);
      h.history.listCall(0).resolve([]);
      await settled();
    }
    const { run, done } = begin(h, 'chat');
    await run.push(child('r', 'a'));
    await run.pushEvent({
      type: 'changes',
      changes: { added: 1, updated: 0, deleted: 0, moved: 0 },
    });
    await done;
    expect(noticeOf(h)).toStrictEqual(NONE);
    expect(h.store.getState().chatPanelNotice).toBeNull();
  });
});

describe('raise sites set the level of design D11', () => {
  const MODES: Mode[] = ['generate', 'grow', 'import', 'chat'];
  it.each(MODES.flatMap((mode) => CODES.map((code) => [mode, code] as const)))(
    '%s failing with %s',
    async (mode, code) => {
      const h = harness();
      await failWith(h, mode, new GenerateError(code));
      const text = FAILURE_TEXT[mode](code);
      const expected = code === 'unauthenticated' ? EXPIRED : text && without(text, 'error');
      expect(noticeOf(h)).toStrictEqual(expected ?? NONE);
    },
  );

  const rejected = (mode: Mode, text: string): [string, Act, unknown] => [
    `${mode} rejected by the reducer`,
    async (h) => {
      const { done, run } = begin(h, mode);
      await run.push(child('missing', 'z'));
      await done;
    },
    without(text, 'error'),
  ];
  const ROWS: [string, Act, unknown][] = [
    ['autosave refused with 401', (h) => saveRejected(h, UNAUTHORIZED), EXPIRED],
    ['autosave failed raises no notice', (h) => saveRejected(h, new Error('500')), NONE],
    [
      'deleting the primary root',
      ({ store }) => {
        store.getState().select('r');
        store.getState().deleteSelection();
        return Promise.resolve();
      },
      without('主根不能删除', 'warning'),
    ],
    [
      'stored chat read refused with 401',
      async ({ store, history }) => {
        store.getState().setChatOpen(true);
        history.listCall(0).reject(UNAUTHORIZED);
        await settled();
      },
      EXPIRED,
    ],
    [
      'stored chat clear refused with 401',
      async ({ store, history }) => {
        store.getState().setChatOpen(true);
        history.listCall(0).resolve([]);
        await settled();
        const done = store.getState().clearChat();
        history.clearCall(0).reject(UNAUTHORIZED);
        await done;
      },
      EXPIRED,
    ],
    [
      'an empty condense',
      async ({ store, source }) => {
        store.getState().runGrouped('two children', () => {
          store.getState().dispatch(child('r', 'a'));
          store.getState().dispatch(child('r', 'b'));
        });
        const done = store.getState().grow('condense', 'r');
        source.growRun(0).finish();
        await done;
      },
      without('精简完成：没有可精简的内容', 'info'),
    ],
    rejected('generate', '生成失败：AI 返回的内容无法使用，请重试'),
    rejected('grow', '生长失败：AI 返回的内容无法使用，请重试'),
    rejected('import', '导入失败：AI 返回的内容无法使用，请重试'),
    rejected('chat', '对话失败：AI 返回的内容无法使用，请重试'),
  ];

  it.each(ROWS)('%s', async (_site, act, expected) => {
    const h = harness();
    await act(h);
    expect(noticeOf(h)).toStrictEqual(expected);
  });
});

describe('clearing and replacing a notice leaves no stale level or action', () => {
  it('a session start keeps an autosave expiry, its failure replaces it, 关闭提示 clears', async () => {
    const h = harness();
    await saveRejected(h, UNAUTHORIZED);
    const { done, run } = begin(h, 'grow');
    expect(noticeOf(h)).toStrictEqual(EXPIRED);
    run.fail(new GenerateError('network'));
    await done;
    expect(noticeOf(h)).toStrictEqual(without('生长失败：网络连接失败，请检查网络后重试', 'error'));
    h.store.getState().clearNotice();
    expect(noticeOf(h)).toStrictEqual(NONE);
    await saveRejected(h, UNAUTHORIZED);
    expect(noticeOf(h)).toStrictEqual(EXPIRED);
    h.store.getState().clearNotice();
    expect(noticeOf(h)).toStrictEqual(NONE);
  });

  it('a successful save, the next session and load each clear the session-expiry notice', async () => {
    const h = harness();
    await saveRejected(h, UNAUTHORIZED);
    await h.store.getState().flush();
    expect(noticeOf(h)).toStrictEqual(NONE);
    await failWith(h, 'grow', new GenerateError('unauthenticated'));
    expect(noticeOf(h)).toStrictEqual(EXPIRED);
    const { done, run } = begin(h, 'grow');
    expect(noticeOf(h)).toStrictEqual(NONE);
    run.finish();
    await done;
    await failWith(h, 'grow', new GenerateError('unauthenticated'));
    h.store.getState().load({ ...mapOf(node('x')), id: 'm2' });
    expect(noticeOf(h)).toStrictEqual(NONE);
  });
});
