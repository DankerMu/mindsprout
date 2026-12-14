import { describe, expect, it } from 'vitest';
import { FakeChatHistory } from '../../../../../tests/support/chat-history';
import {
  currentMap,
  NOW,
  scriptedIds,
  type Store,
} from '../../../../../tests/support/editor-store';
import { FakeAiSource } from '../../../../../tests/support/generate-source';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import { RecordingRepository } from '../../../../../tests/support/map-repository-stub';
import { GenerateError, StorageUnauthorizedError } from '../../domain/errors';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap } from '../../domain/types';
import { createEditorStore } from './editor-store';

// Task 6.5 (design D9, spec editor-chrome "A generation that failed part-way offers 撤销并重试";
// fixture #681): the 撤销并重试 notice action through the public editor store over the real
// History, with the test-driven FakeAiSource. Notice texts are copied from the spec scenarios.

const TOPIC = '学习 TypeScript';
const INTERRUPTED = '生成中断：AI 服务出错，请稍后重试';
const SESSION_EXPIRED = '登录已过期，请在新标签页重新登录后继续编辑';
const UNDO_RETRY = { kind: 'undo-retry' };
const RELOGIN = { kind: 'relogin' };
const UNAUTHORIZED = new StorageUnauthorizedError('returned 401');

const child = (parentId: string, id: string): TreeOp => ({
  op: 'add_children',
  parentId,
  children: [{ id, text: id.toUpperCase() }],
});
const FIRST_OP = child('r', 'p1');
const SECOND_OP = child('p1', 'p1a');

type Harness = ReturnType<typeof setup>;

function setup(title = '新导图') {
  const source = new FakeAiSource();
  const repository = new RecordingRepository();
  const chatHistory = new FakeChatHistory();
  const store = createEditorStore({
    now: () => new Date(NOW),
    newId: scriptedIds('n1', 'n2'),
    generateSource: source,
    repository,
    chatHistory,
  });
  store.getState().load({ ...mapOf(node('r')), title });
  return { store, source, repository, chatHistory, before: currentMap(store) };
}

// Generates TOPIC through the store (never through the form, so topicDraft stays as it was),
// applies `ops` and ends the stream with `error`.
async function failGeneration(
  { store, source }: Harness,
  ops: readonly TreeOp[],
  error: unknown,
): Promise<void> {
  const done = store.getState().generate(TOPIC);
  const run = source.run(source.runs.length - 1);
  for (const op of ops) await run.push(op);
  run.fail(error);
  await done;
}

// The mid-stream failure of the spec: provider-error after two ops.
async function interrupted(title?: string): Promise<Harness & { failed: MindMap }> {
  const h = setup(title);
  await failGeneration(h, [FIRST_OP, SECOND_OP], new GenerateError('provider-error'));
  return { ...h, failed: currentMap(h.store) };
}

function noticeOf(store: Store) {
  const { notice, noticeLevel, noticeAction } = store.getState();
  return { notice, noticeLevel, noticeAction };
}

const offered = { notice: INTERRUPTED, noticeLevel: 'error', noticeAction: UNDO_RETRY };
const withdrawn = { notice: INTERRUPTED, noticeLevel: 'error', noticeAction: null };
const NONE = { notice: null, noticeLevel: null, noticeAction: null };

// 撤销并重试 changes nothing, the topic draft included: no offer, or none that can act now.
function expectRetryInert(store: Store): void {
  const state = store.getState();
  state.undoAndRetry();
  expect(store.getState()).toBe(state);
}

describe('the 撤销并重试 action is offered only on a 生成中断 notice', () => {
  it('a generation that fails after two ops carries 撤销并重试', async () => {
    const { store } = await interrupted();
    expect(noticeOf(store)).toStrictEqual(offered);
  });

  const growOp = child('r', 'g1');
  const ROWS: [string, (h: Harness) => Promise<void>, unknown][] = [
    [
      'a generation that fails before its first op',
      (h) => failGeneration(h, [], new GenerateError('invalid-output')),
      {
        notice: '生成失败：AI 返回的内容无法使用，请重试',
        noticeLevel: 'error',
        noticeAction: null,
      },
    ],
    [
      'a generation rolled back after an op was applied',
      async ({ store, source }) => {
        const done = store.getState().generate(TOPIC);
        await source.run(0).push(FIRST_OP);
        await source.run(0).push(child('missing', 'z'));
        await done;
      },
      {
        notice: '生成失败：AI 返回的内容无法使用，请重试',
        noticeLevel: 'error',
        noticeAction: null,
      },
    ],
    [
      'a session expiry after the first op',
      (h) => failGeneration(h, [FIRST_OP], new GenerateError('unauthenticated')),
      { notice: SESSION_EXPIRED, noticeLevel: 'warning', noticeAction: RELOGIN },
    ],
    [
      'unusable provider settings after the first op',
      (h) => failGeneration(h, [FIRST_OP], new GenerateError('provider-settings-unavailable')),
      {
        notice: '生成失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置',
        noticeLevel: 'error',
        noticeAction: null,
      },
    ],
    [
      'AI unavailable after the first op',
      (h) => failGeneration(h, [FIRST_OP], new GenerateError('ai-unavailable')),
      NONE,
    ],
    [
      'a Grow session that fails after one op',
      async ({ store, source }) => {
        const done = store.getState().grow('expand', 'r');
        await source.growRun(0).push(growOp);
        source.growRun(0).fail(new GenerateError('provider-error'));
        await done;
      },
      { notice: '生长中断：AI 服务出错，请稍后重试', noticeLevel: 'error', noticeAction: null },
    ],
    [
      'an Import session that fails after one op',
      async ({ store, source }) => {
        const done = store.getState().importText('文本', 'node', 'r');
        await source.importRun(0).push(growOp);
        source.importRun(0).fail(new GenerateError('provider-error'));
        await done;
      },
      { notice: '导入中断：AI 服务出错，请稍后重试', noticeLevel: 'error', noticeAction: null },
    ],
    [
      'a Chat session with the panel closed that fails after one op',
      async ({ store, source }) => {
        store.getState().setChatDraft('问题');
        const done = store.getState().sendChat();
        await source.chatRun(0).push(growOp);
        source.chatRun(0).fail(new GenerateError('provider-error'));
        await done;
      },
      { notice: '对话中断：AI 服务出错，请稍后重试', noticeLevel: 'error', noticeAction: null },
    ],
  ];

  it.each(ROWS)('%s carries no 撤销并重试', async (_case, act, expected) => {
    const h = setup();
    await act(h);
    expect(noticeOf(h.store)).toStrictEqual(expected);
    expectRetryInert(h.store);
  });
});

describe('撤销并重试', () => {
  it('restores the empty map and the earlier title, fills the topic, removes the notice and sends nothing', async () => {
    const { store, source, before } = await interrupted();
    expect(store.getState().map?.title).toBe(TOPIC);
    expect(store.getState().topicDraft).toBe('');
    store.getState().undoAndRetry();
    expect(currentMap(store).roots).toStrictEqual(before.roots);
    expect(currentMap(store).title).toBe('新导图');
    expect(store.getState()).toMatchObject({
      ...NONE,
      topicDraft: TOPIC,
      canUndo: false,
      canRedo: true,
      generating: false,
    });
    expect(source.runs).toHaveLength(1);
  });

  it('keeps a title the generation did not replace', async () => {
    const { store, before } = await interrupted('我的计划');
    expect(store.getState().map?.title).toBe('我的计划');
    store.getState().undoAndRetry();
    expect(currentMap(store).roots).toStrictEqual(before.roots);
    expect(currentMap(store).title).toBe('我的计划');
    expect(store.getState().topicDraft).toBe(TOPIC);
  });

  it('keeps a title the user set after the failure', async () => {
    const { store, before } = await interrupted();
    store.getState().rename('另一个标题');
    expect(noticeOf(store)).toStrictEqual(offered);
    store.getState().undoAndRetry();
    expect(currentMap(store).roots).toStrictEqual(before.roots);
    expect(currentMap(store).title).toBe('另一个标题');
  });

  it('a redo afterwards restores the generated tree and keeps the restored title', async () => {
    const { store, failed } = await interrupted();
    store.getState().undoAndRetry();
    store.getState().redo();
    expect(currentMap(store).roots).toStrictEqual(failed.roots);
    expect(currentMap(store).title).toBe('新导图');
    expect(noticeOf(store)).toStrictEqual(NONE);
    expectRetryInert(store);
  });

  it('works after a creation edit was opened and cancelled, which adds no undo step', async () => {
    const { store, before } = await interrupted();
    store.getState().createNode('r');
    expect(noticeOf(store)).toStrictEqual(offered);
    store.getState().cancelEdit();
    expect(noticeOf(store)).toStrictEqual(offered);
    store.getState().undoAndRetry();
    expect(currentMap(store).roots).toStrictEqual(before.roots);
    expect(store.getState().topicDraft).toBe(TOPIC);
  });

  it('does nothing while a creation edit is open', async () => {
    const { store } = await interrupted();
    store.getState().createNode('r');
    expectRetryInert(store);
    expect(noticeOf(store)).toStrictEqual(offered);
  });
});

describe('the action leaves the notice for good', () => {
  const ROWS: [string, (store: Store) => void][] = [
    [
      'a new undo step',
      (store) => {
        store.getState().dispatch(child('r', 'x'));
      },
    ],
    [
      'a created node that gets a title',
      (store) => {
        store.getState().createNode('r');
        store.getState().commitTitle('新节点');
      },
    ],
    [
      'a manual undo',
      (store) => {
        store.getState().undo();
      },
    ],
  ];

  it.each(ROWS)('%s removes the action and keeps the notice', async (_case, act) => {
    const { store } = await interrupted();
    act(store);
    expect(noticeOf(store)).toStrictEqual(withdrawn);
    expectRetryInert(store);
  });

  it('a redo after a manual undo restores the tree and does not bring the action back', async () => {
    const { store, failed } = await interrupted();
    store.getState().undo();
    store.getState().redo();
    expect(currentMap(store).roots).toStrictEqual(failed.roots);
    expect(noticeOf(store)).toStrictEqual(withdrawn);
    expectRetryInert(store);
  });

  // tasks.md says the notice stays; the delta and the notices spec rule: an AI session clears a
  // notice an earlier AI session raised, so the notice goes with its action.
  it('a started AI session removes the notice with its action, also once the session ends', async () => {
    const { store, source } = await interrupted();
    const done = store.getState().grow('expand', 'r');
    expect(noticeOf(store)).toStrictEqual(NONE);
    source.growRun(0).finish();
    await done;
    expect(noticeOf(store)).toStrictEqual(NONE);
    expectRetryInert(store);
  });

  const DISCARDS: [string, (h: Harness) => Promise<void> | void, unknown][] = [
    [
      'dismissing the notice',
      ({ store }) => {
        store.getState().clearNotice();
      },
      NONE,
    ],
    [
      'another notice',
      ({ store }) => {
        store.getState().showNotice('主根不能删除', 'warning');
      },
      { notice: '主根不能删除', noticeLevel: 'warning', noticeAction: null },
    ],
    [
      'a save refused because the session expired',
      async ({ store, repository }) => {
        repository.rejectNext(UNAUTHORIZED);
        await store.getState().flush();
      },
      { notice: SESSION_EXPIRED, noticeLevel: 'warning', noticeAction: RELOGIN },
    ],
    [
      'a stored chat read refused because the session expired',
      async ({ store, chatHistory }) => {
        store.getState().setChatOpen(true);
        chatHistory.listCall(0).reject(UNAUTHORIZED);
        await new Promise((resolve) => setTimeout(resolve, 0));
      },
      { notice: SESSION_EXPIRED, noticeLevel: 'warning', noticeAction: RELOGIN },
    ],
  ];

  it.each(DISCARDS)('%s discards the offer', async (_case, act, expected) => {
    const h = await interrupted();
    await act(h);
    expect(noticeOf(h.store)).toStrictEqual(expected);
    expectRetryInert(h.store);
  });

  it('loading another map discards the offer and the topic draft', async () => {
    const { store } = await interrupted();
    store.getState().setTopicDraft('草稿');
    store.getState().load({ ...mapOf(node('x')), id: 'm2', title: '新导图' });
    expect(store.getState().topicDraft).toBe('');
    expect(noticeOf(store)).toStrictEqual(NONE);
    expectRetryInert(store);
  });

  it('a new undo step keeps the 重新登录 action of a session-expiry notice', async () => {
    const h = await interrupted();
    h.repository.rejectNext(UNAUTHORIZED);
    await h.store.getState().flush();
    h.store.getState().dispatch(child('r', 'x'));
    expect(noticeOf(h.store)).toStrictEqual({
      notice: SESSION_EXPIRED,
      noticeLevel: 'warning',
      noticeAction: RELOGIN,
    });
  });
});

describe('the topic draft', () => {
  it('starts empty and holds what setTopicDraft writes', () => {
    const { store } = setup();
    expect(store.getState().topicDraft).toBe('');
    store.getState().setTopicDraft('  草稿  ');
    expect(store.getState().topicDraft).toBe('  草稿  ');
  });
});
