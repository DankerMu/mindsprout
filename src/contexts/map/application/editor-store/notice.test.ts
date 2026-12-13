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
type Run = Pick<FakeRun, 'push' | 'finish' | 'fail'>;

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

// A rejected save of a fresh change: 401 raises the session-expiry notice, anything else 保存失败.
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
    ['autosave failed', (h) => saveRejected(h, new Error('500')), without('保存失败', 'error')],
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
