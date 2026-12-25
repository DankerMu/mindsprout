import { describe, expect, it, vi } from 'vitest';
import { heldResult } from '../../../../../tests/support/map-library';
import { currentMap, type Store } from '../../../../../tests/support/editor-store';
import { FakeAiSource, FakeRun } from '../../../../../tests/support/generate-source';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import { GenerateError } from '../../domain/errors';
import type { AiSourceEvent, GenerateInput } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import './ai-session';
import { createEditorStore } from './editor-store';

// The replacement-session invariant is exercised through createEditorStore over the real History
// and reducer. Only the first source iterator's return() is gated, so reducer rejection has
// unlocked and reverted session one while its generate() promise is still in iterator cleanup.

const DEFAULT_TITLE = '新导图';
const INVALID_OUTPUT = '生成失败：AI 返回的内容无法使用，请重试';
const ROOT_OP: TreeOp = {
  op: 'add_children',
  parentId: 'r',
  children: [{ id: 'p', text: 'P' }],
};
const UNKNOWN_PARENT: TreeOp = {
  op: 'add_children',
  parentId: 'missing',
  children: [{ id: 'z', text: 'Z' }],
};

interface CleanupGate {
  readonly promise: Promise<void>;
  complete(): void;
  fail(error: unknown): void;
}

// ES2022 lacks Promise.withResolvers.
function deferredCleanup(): CleanupGate {
  let complete: () => void = () => undefined;
  let fail: (error: unknown) => void = () => undefined;
  const promise = new Promise<void>((resolve, reject) => {
    complete = resolve;
    fail = reject;
  });
  return {
    promise,
    complete: () => {
      complete();
    },
    fail: (error) => {
      fail(error);
    },
  };
}

class DeferredCleanupRun extends FakeRun {
  readonly #cleanup: CleanupGate;

  constructor(input: GenerateInput, signal: AbortSignal, cleanup: CleanupGate) {
    super(input, signal);
    this.#cleanup = cleanup;
  }

  override async *ops(): AsyncGenerator<AiSourceEvent> {
    try {
      yield* super.ops();
    } finally {
      await this.#cleanup.promise;
    }
  }
}

class DeferredCleanupSource extends FakeAiSource {
  readonly cleanup = deferredCleanup();

  override generate(input: GenerateInput, signal: AbortSignal): AsyncIterable<AiSourceEvent> {
    if (this.runs.length > 0) return super.generate(input, signal);
    const run = new DeferredCleanupRun(input, signal, this.cleanup);
    this.runs.push(run);
    return run.ops();
  }
}

function setup(): { store: Store; source: DeferredCleanupSource } {
  const source = new DeferredCleanupSource();
  const store = createEditorStore({ generateSource: source });
  store.getState().load({ ...mapOf(node('r')), title: DEFAULT_TITLE });
  return { store, source };
}

describe('reducer rejection with pending iterator cleanup', () => {
  it.each(['completion', 'failure'] as const)(
    'stale cleanup %s cannot finish the replacement session',
    async (outcome) => {
      const { store, source } = setup();
      const before = currentMap(store);
      const firstDone = store.getState().generate('第一主题');
      const first = source.run(0);
      await first.push(ROOT_OP);
      await first.push(UNKNOWN_PARENT);

      expect(first.abortedAtReturn).toBe(true);
      expect(currentMap(store).roots).toStrictEqual(before.roots);
      expect(currentMap(store).title).toBe(DEFAULT_TITLE);
      expect(store.getState()).toMatchObject({
        canUndo: false,
        generating: false,
        groupOpen: false,
        notice: INVALID_OUTPUT,
      });

      const secondDone = store.getState().generate('第二主题');
      const second = source.run(1);
      await second.push(ROOT_OP);
      const duringSecond = currentMap(store);
      expect(store.getState()).toMatchObject({
        generating: true,
        groupOpen: true,
        notice: null,
      });

      if (outcome === 'completion') source.cleanup.complete();
      else source.cleanup.fail(new GenerateError('network'));
      await firstDone;

      expect(currentMap(store)).toBe(duringSecond);
      expect(second.signal.aborted).toBe(false);
      expect(store.getState()).toMatchObject({
        generating: true,
        groupOpen: true,
        notice: null,
      });

      second.finish();
      await secondDone;
      expect(store.getState()).toMatchObject({
        canUndo: true,
        generating: false,
        groupOpen: false,
        notice: null,
      });

      store.getState().undo();
      expect(currentMap(store).roots).toStrictEqual(before.roots);
      expect(store.getState()).toMatchObject({ canUndo: false, canRedo: true });
    },
  );
});

describe('non-op events in a Generate session', () => {
  it('applies only the ops around text and changes events and ends normally', async () => {
    const source = new FakeAiSource();
    const store = createEditorStore({ generateSource: source });
    store.getState().load({ ...mapOf(node('r')), title: DEFAULT_TITLE });
    const done = store.getState().generate('主题');
    const run = source.run(0);
    const pushed = [
      run.push(ROOT_OP),
      run.pushEvent({ type: 'text', delta: '回复' }),
      run.pushEvent({ type: 'changes', changes: { added: 1, updated: 0, deleted: 0, moved: 0 } }),
      run.push({ op: 'add_children', parentId: 'p', children: [{ id: 'q', text: 'Q' }] }),
    ];
    run.finish();
    await done;

    expect(currentMap(store).roots).toStrictEqual([
      node('r', [node('p', [node('q')])], { text: '主题' }),
    ]);
    expect(run.abortedAtReturn).toBeNull();
    expect(store.getState()).toMatchObject({
      canUndo: true,
      generating: false,
      groupOpen: false,
      notice: null,
    });
    await Promise.all(pushed);
  });
});

describe('AI status on opening an editor', () => {
  it('checks once per visit, without holding edits or starting a session', async () => {
    const pending = heldResult<boolean>();
    const read = vi.fn(() => pending.promise);
    const store = createEditorStore({ aiStatus: { read } });
    await store.getState().checkAiStatus();
    expect(read).not.toHaveBeenCalled();
    store.getState().load(mapOf(node('r')));
    const checked = store.getState().checkAiStatus();
    await store.getState().checkAiStatus();
    expect(read).toHaveBeenCalledTimes(1);
    expect(store.getState()).toMatchObject({
      generating: false,
      groupOpen: false,
      aiUnavailable: false,
    });
    store.getState().dispatch(ROOT_OP);
    store.getState().setChatOpen(true);
    const edited = store.getState();
    pending.resolve(false);
    await checked;
    expect(store.getState()).toEqual({ ...edited, aiUnavailable: true });
    await store.getState().checkAiStatus();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('ignores a stale response and checks the next visit independently', async () => {
    const pending = heldResult<boolean>();
    const read = vi
      .fn<() => Promise<boolean>>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(true);
    const store = createEditorStore({ aiStatus: { read } });
    store.getState().load(mapOf(node('r')));
    const first = store.getState().checkAiStatus();
    store.getState().load({ ...mapOf(node('r')), id: 'next' });
    const next = store.getState();
    pending.resolve(false);
    await first;
    await next.checkAiStatus();
    expect(store.getState()).toBe(next);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it.each(['failed', 'late'] as const)(
    'a %s status cannot override an unavailable AI response',
    async (status) => {
      const pending = heldResult<boolean>();
      const source = new FakeAiSource();
      const store = createEditorStore({
        generateSource: source,
        aiStatus: { read: () => pending.promise },
      });
      store.getState().load(mapOf(node('r')));
      const checked = store.getState().checkAiStatus();
      if (status === 'failed') {
        pending.reject(new Error('500'));
        await checked;
        expect(store.getState()).toMatchObject({ aiUnavailable: false, notice: null });
      }
      const done = store.getState().grow('expand', 'r');
      source.growRun(0).fail(new GenerateError('ai-unavailable'));
      await done;
      const failed = store.getState();
      expect(failed).toMatchObject({ aiUnavailable: true, notice: '生长失败：AI 未配置' });
      if (status === 'late') pending.resolve(true);
      await checked;
      expect(store.getState()).toBe(failed);
    },
  );
});
