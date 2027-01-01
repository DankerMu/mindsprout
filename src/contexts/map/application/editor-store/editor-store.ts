import { nanoid } from 'nanoid';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type {
  AiSource,
  AiStatus,
  GenerateInput,
  GrowAction,
  ImportScope,
} from '../../domain/generate-source';
import type { ChatHistory } from '../../domain/chat-history';
import type { MapRepository } from '../../domain/map-repository';
import type { MapVersions, MapVersionSummary } from '../../domain/map-versions';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap, MindNode, NodeId } from '../../domain/types';
import { GroupCancelledError, History, type HistoryEntry, HistoryError } from '../history/history';
import { renameMetadata } from '../rename-map';
import { createAiSession, type AiSessionFlags, type RetryOffer } from './ai-session';
import { createAutosave, type Autosave, type FlushOutcome } from './autosave';
import { createChat, settleChat, type ChatPanelEntry, type ChatPending } from './chat';
import { SESSION_EXPIRED } from './generation-notice';
import { createGrow } from './grow';
import { createImport } from './import';
import { createRestore, type RestoreOutcome } from './restore';
import type { SaveState } from './save-state';
import { NO_NOTICE, raisedNotice, SESSION_EXPIRED_NOTICE } from './notice';
import type { NoticeAction, NoticeLevel, NoticeSlice } from './notice';
import { createStoredChat, STORED_CHAT_RESET, type StoredChatSlice } from './stored-chat';
import {
  findNode,
  prune,
  topmost,
  visibleIds,
  type Editing,
  type SelectionSlice,
} from './selection';

export type { Editing } from './selection';
export { AUTOSAVE_DELAY_MS } from './autosave';
export { SESSION_EXPIRED } from './generation-notice';

// The editor store (design D3, D10; decision 0003): the map changes only through History.dispatch
// → applyOp, metadata through rename or setLayout; load and a version restore replace the document
// outside History (restore: design D8 of m6-export-and-history). The History is private; its
// canUndo / canRedo / groupOpen are mirrored into state in the same set() as every map change.
// Vanilla store only: the React binding (`useStore` from `zustand`) lives in src/components.
// The selection / editing / menu slice (design D3, D5; "Fixture — issue #35") only ever references
// nodes that exist (the selection: visible ones) — it is pruned in the same set() as every map
// change, and node creation is one History group owned by the inline edit until commit / cancel.
// Autosave (design D7, "Fixture — issue #13") runs only when a repository is injected: it writes
// the stable map (state.map observed while no group is open) after a change of identity, treats
// load as a new baseline, and reports failures through the notice until the stable map saves.
// Its writes also feed the save state (design D10, save-state.ts), recomputed in the same set() as
// every map change and on every autosave event; without a repository it is always `saved`.
// AI sessions (design D9, D11): Generate, Grow, Import and Chat share one token, History group and
// `generating` lock; every end path acts only while that session is active, so a stopped, reloaded
// or replaced session never touches a later session's group, notice or pending chat turn.
// The chat panel state lives here, not in the panel: closing the panel never touches the session.
// The stored chat history (#581) is read through the injected ChatHistory on an opening of the
// panel, and belongs to the loaded map like the rest of the panel state.
// 撤销并重试 (design D9): a Generate failure past its first op records an offer bound to its undo
// step. The offer lives only while its undo-retry action is published, and commit strips that
// action once the step is no longer the newest, so it leaves for good, also after a redo.

export type EditorStoreErrorCode =
  | 'no-map'
  | 'unknown-node'
  | 'hidden-node'
  | 'already-editing'
  | 'not-editing'
  | 'generating'
  | 'restoring'
  | 'dragging'
  | 'not-empty'
  | 'invalid-topic'
  | 'not-condensable'
  | 'no-source'
  | 'blank-message'
  | 'history-busy';

export class EditorStoreError extends Error {
  override readonly name: string = 'EditorStoreError';
  readonly code: EditorStoreErrorCode;

  constructor(code: EditorStoreErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface EditorState extends SelectionSlice, StoredChatSlice, NoticeSlice {
  readonly map: MindMap | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly groupOpen: boolean;
  readonly generating: boolean;
  // A negative status or an AI request can set this for the rest of the editor visit.
  readonly aiUnavailable: boolean;
  // The chat panel (design D11): open flag, listed entries, the running turn and the input text.
  readonly chatOpen: boolean;
  readonly chatEntries: readonly ChatPanelEntry[];
  readonly chatPending: ChatPending | null;
  readonly chatDraft: string;
  // A chat failure raised while the panel was open (design D7): shown above the input until
  // dismissed, replaced by a newer one or cleared by the next send; closing the panel keeps it.
  readonly chatPanelNotice: string | null;
  // The topic form's input text, filled by undoAndRetry.
  readonly topicDraft: string;
  readonly saveState: SaveState;
  // A version restore runs, from the invocation until it settles (design D8). Meanwhile every
  // action that changes the map, starts an AI session or clears the chat refuses with `restoring`.
  readonly restoring: boolean;
  // A live canvas gesture owns its projection. Only its own release may unlock layout.
  readonly dragOwner: symbol | null;
  beginNodeDrag(expected: MindMap): (() => boolean) | undefined;
  load(map: MindMap): void;
  checkAiStatus(): Promise<void>;
  dispatch(op: TreeOp): void;
  undo(): void;
  redo(): void;
  beginGroup(label: string): void;
  endGroup(): void;
  cancelGroup(): void;
  runGrouped(label: string, fn: () => void): void;
  rename(title: string): void;
  setLayout(layout: NonNullable<MindMap['layout']>): void;
  // No default level: every raise site names its own (design D11).
  showNotice(message: string, level: NoticeLevel, action?: NoticeAction): void;
  clearNotice(): void;
  select(id: NodeId): void;
  toggleSelect(id: NodeId): void;
  setSelection(ids: readonly NodeId[]): void;
  selectAll(): void;
  clearSelection(): void;
  openMenu(id: NodeId): void;
  closeMenu(): void;
  topmostSelected(): NodeId[];
  deleteSelection(): void;
  createNode(parentId: NodeId, index?: number): NodeId;
  startEdit(id: NodeId): void;
  commitTitle(text: string): void;
  cancelEdit(): void;
  flush(): Promise<void>;
  // Writes the pending map now, like flush: resolves once that write settles, never rejects.
  retrySave(): Promise<void>;
  // Refusals throw synchronously; the returned promise rejects only for a source defect.
  generate(topic: string): Promise<void>;
  grow(action: GrowAction, targetId: NodeId): Promise<void>;
  // Map scope targets the primary root of an empty map; node scope needs `targetId`.
  importText(text: string, scope: ImportScope, targetId?: NodeId): Promise<void>;
  // Sends chatDraft with the selection at this moment; refusals throw synchronously.
  sendChat(): Promise<void>;
  // Opening reads the stored history when it is unread or failed (stored-chat.ts).
  setChatOpen(open: boolean): void;
  loadOlderChat: () => void;
  setChatDraft(text: string): void;
  // The panel notice's 关闭提示.
  dismissChatPanelNotice(): void;
  setTopicDraft(text: string): void;
  // Inert without a live offer or while a group is open; sends nothing.
  undoAndRetry(): void;
  // Refusals throw synchronously; the returned promise never rejects.
  clearChat(): Promise<void>;
  // The one Stop of every AI session: the header control and the chat panel's 停止.
  stopGeneration(): void;
  // Flushes, posts and replaces the document (restore.ts); its outcome is the dialog's. Refusals
  // throw synchronously; the returned promise never rejects. A second invocation in flight is
  // `ignored`; selection, menu, notice, panel and drafts, flush and load stay open meanwhile.
  restoreVersion(version: MapVersionSummary): Promise<RestoreOutcome>;
}

type SelectionSnapshot = Pick<SelectionSlice, 'selectedIds' | 'primaryId'>;

const EMPTY_SLICE: SelectionSlice = Object.freeze({
  selectedIds: Object.freeze([]),
  primaryId: null,
  editing: null,
  menuTargetId: null,
});

// The chat state of the open map: what opening another map resets and a version restore keeps.
const CHAT_RESET = Object.freeze({
  chatEntries: [],
  chatPending: null,
  chatDraft: '',
  chatPanelNotice: null,
  ...STORED_CHAT_RESET,
});

const CREATION_LABEL = 'add node';
// UTF-16 code units of the trimmed topic (spec "Invalid topic cannot be submitted"). The topic
// form reads it too, so its disabled Generate and this refusal share one limit.
export const TOPIC_MAX_LENGTH = 200;

// Every field but the tree, including the distinction between omission and explicit LR.
function sameMetadata(a: MindMap, b: MindMap): boolean {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.layout === b.layout &&
    a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt
  );
}

// Feeds the autosave every stable map the store publishes. A failed write shows only in the save
// state (design D10); a refused session also raises its notice, once, and a current success
// clears that notice alone.
function attachAutosave(
  api: StoreApi<EditorState>,
  repository: MapRepository,
  now: () => Date,
): Autosave {
  const autosave = createAutosave({
    repository,
    now,
    onUnauthorized: () => {
      if (api.getState().notice !== SESSION_EXPIRED) api.setState(SESSION_EXPIRED_NOTICE);
    },
    onSaved: () => {
      if (api.getState().notice === SESSION_EXPIRED) api.setState(NO_NOTICE);
    },
    onProgress: () => {
      const { map, saveState } = api.getState();
      const next = autosave.stateOf(map);
      if (next !== saveState) api.setState({ saveState: next });
    },
  });
  api.subscribe(({ map, groupOpen }) => {
    if (map !== null && !groupOpen) autosave.observe(map);
  });
  return autosave;
}

export function createEditorStore(
  options: {
    now?: () => Date;
    newId?: () => NodeId;
    repository?: MapRepository;
    generateSource?: AiSource;
    aiStatus?: AiStatus;
    chatHistory?: ChatHistory;
    versions?: MapVersions;
  } = {},
): StoreApi<EditorState> {
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? (() => nanoid());
  // Replaced on every load: History entries address nodes by id, so another map must never
  // inherit undo steps (issue #12 note from PR #43).
  let history = new History();
  let statusRead: symbol | undefined;
  // The selection createNode replaced; restored when the creation is abandoned.
  let beforeCreation: SelectionSnapshot = EMPTY_SLICE;
  // The map the last store-opened group (beginGroup, createNode) started from.
  let groupStart: MindMap | null = null;
  // The live 撤销并重试 offer and the undo step it undoes.
  let retryOffer: (RetryOffer & { readonly entry: HistoryEntry | undefined }) | null = null;
  return createStore<EditorState>()((set, get, api) => {
    const autosave =
      options.repository === undefined ? undefined : attachAutosave(api, options.repository, now);
    // Any publication without the undo-retry action discards the offer: a dismissed, replaced or
    // cleared notice (clearNotice, showNotice, load, a session expiry, an AI session's start).
    api.subscribe(({ noticeAction }) => {
      if (noticeAction?.kind !== 'undo-retry') retryOffer = null;
    });

    const saveStateFor = (map: MindMap | null): SaveState => autosave?.stateOf(map) ?? 'saved';

    const commitMetadata = (map: MindMap): void => {
      set({ map, saveState: saveStateFor(map) });
    };

    const requireMap = (action: string): MindMap => {
      const { map } = get();
      if (map === null) {
        throw new EditorStoreError('no-map', `${action} needs a loaded map`);
      }
      return map;
    };

    // A change made during a restore would reach the server after it and undo it (design D8).
    const requireNotRestoring = (action: string): void => {
      if (get().restoring) {
        throw new EditorStoreError('restoring', `${action} while a version restore runs`);
      }
    };

    // The generating lock and the restoring lock: checked first in every tree-changing action
    // (design D9, D8). restoreVersion takes it before it sets `restoring`.
    const requireNotGenerating = (action: string): void => {
      if (get().generating) {
        throw new EditorStoreError('generating', `${action} while a generation runs`);
      }
      requireNotRestoring(action);
    };

    const requireIdle = (action: string): void => {
      const { editing } = get();
      if (editing !== null) {
        throw new EditorStoreError(
          'already-editing',
          `${action} while ${editing.id} is being edited`,
        );
      }
    };

    const requireEditing = (action: string): Editing => {
      const { editing } = get();
      if (editing === null)
        throw new EditorStoreError('not-editing', `${action} needs an open edit`);
      return editing;
    };

    // The creation group belongs to the inline edit: no other tree change enters it, and only
    // commitTitle / cancelEdit / load close it.
    const requireNoCreation = (action: string): void => {
      const { editing } = get();
      if (editing?.created === true) {
        throw new EditorStoreError(
          'already-editing',
          `${action} while ${editing.id} is being created`,
        );
      }
    };

    // Selection, editing and menu target address only nodes the user can see (design D5).
    const requireVisible = (map: MindMap, ids: readonly NodeId[]): void => {
      const visible = new Set(visibleIds(map));
      for (const id of ids) {
        if (visible.has(id)) continue;
        if (findNode(map, id) === undefined) {
          throw new EditorStoreError('unknown-node', `node ${id} is not in the map`);
        }
        throw new EditorStoreError('hidden-node', `node ${id} is hidden under a collapsed node`);
      }
    };

    // The single write path for the map: the flags are read from History and the selection slice
    // (with `changes` applied) is pruned against the new map, all in the same set().
    // An offer's step that is no longer the newest strips the undo-retry action (and so the offer);
    // a live offer means that action is the one published, so no other action is touched.
    const commit = (
      map: MindMap,
      changes: Partial<SelectionSlice> = {},
      flags: AiSessionFlags = {},
    ): void => {
      const { selectedIds, primaryId, editing, menuTargetId } = get();
      const stale = retryOffer !== null && history.lastEntry !== retryOffer.entry;
      set({
        map,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        groupOpen: history.groupOpen,
        saveState: saveStateFor(map),
        ...prune(map, { selectedIds, primaryId, editing, menuTargetId, ...changes }),
        ...(stale ? { noticeAction: null } : {}),
        ...flags,
      });
    };

    // An ungrouped TreeOpError propagates with state untouched. Inside a group, History has
    // already reverted and closed the group: keep its restored map, then rethrow the reducer's
    // TreeOpError so the caller never sees GroupCancelledError (design D3). No creation rollback
    // is needed here: createNode's own rejection happens before the selection changes, dispatch is
    // refused during a creation edit, and commitTitle's update_node on the existing new node
    // cannot be rejected.
    const apply = (
      map: MindMap,
      mutate: (current: MindMap) => MindMap,
      changes: Partial<SelectionSlice> = {},
    ): void => {
      try {
        commit(mutate(map), changes);
      } catch (error) {
        if (!(error instanceof GroupCancelledError)) throw error;
        commit(error.restored);
        throw error.cause;
      }
    };

    // An explicit cancel publishes the group-start map itself while its metadata still holds (the
    // revert is structurally equal), so a cancelled group changes no identity and writes nothing.
    const cancelled = (map: MindMap): MindMap => {
      const restored = history.cancelGroup(map);
      return groupStart !== null && sameMetadata(groupStart, restored) ? groupStart : restored;
    };

    const closeCreation = (map: MindMap): void => {
      commit(cancelled(map), { ...beforeCreation, editing: null });
    };

    // Created node: a title ends the group (create + name = one entry), a blank one cancels it.
    const commitCreated = (map: MindMap, id: NodeId, text: string): void => {
      if (text.trim() === '') {
        closeCreation(map);
        return;
      }
      const name = (current: MindMap): MindMap => {
        const next = history.dispatch(current, { op: 'update_node', id, text });
        history.endGroup();
        return next;
      };
      apply(map, name, { editing: null });
    };

    // Existing node: one ungrouped update for a real change; never blanked, never a no-op entry.
    const commitRename = (map: MindMap, id: NodeId, text: string): void => {
      if (text.trim() === '' || findNode(map, id)?.text === text) {
        set({ editing: null });
        return;
      }
      apply(map, (current) => history.dispatch(current, { op: 'update_node', id, text }), {
        editing: null,
      });
    };

    // Generate and map-scope Import start only on a map whose single root has no children.
    const requireEmptyRoot = (map: MindMap, action: string): MindNode => {
      const [root, ...floating] = map.roots;
      if (root === undefined || root.children.length > 0 || floating.length > 0) {
        throw new EditorStoreError('not-empty', `${action} needs a map with only an empty root`);
      }
      return root;
    };

    // Refusals of generate, in order; none of them changes state (design D9).
    const requireCanGenerate = (
      topic: string,
    ): { map: MindMap; source: AiSource; input: GenerateInput } => {
      const map = requireMap('generate');
      const source = options.generateSource;
      if (source === undefined) {
        throw new EditorStoreError('no-source', 'generate needs a generate source');
      }
      requireNotGenerating('generate');
      requireIdle('generate');
      const root = requireEmptyRoot(map, 'generate');
      const trimmed = topic.trim();
      if (trimmed === '' || trimmed.length > TOPIC_MAX_LENGTH) {
        throw new EditorStoreError(
          'invalid-topic',
          `generate needs a topic of 1 to ${String(TOPIC_MAX_LENGTH)} code units`,
        );
      }
      return { map, source, input: { topic: trimmed, rootId: root.id } };
    };

    const aiSession = createAiSession({
      requireMap,
      getHistory: () => history,
      apply,
      commit: (map, flags) => {
        commit(map, {}, flags);
      },
      setFlags: set,
      rename: (title) => {
        get().rename(title);
      },
      currentNotice: () => get().notice,
      chatOpen: () => get().chatOpen,
      offerRetry: (offer) => {
        retryOffer = { ...offer, entry: history.lastEntry };
      },
      settleChat: (turn, outcome) =>
        settleChat(get().chatEntries, turn, outcome, () => ({
          id: newId(),
          createdAt: now().toISOString(),
        })),
    });
    const refuse = (code: EditorStoreErrorCode, message: string): never => {
      throw new EditorStoreError(code, message);
    };
    const grow = createGrow({
      requireMap,
      source: () => options.generateSource,
      requireNotGenerating,
      requireIdle,
      refuse,
      start: (map, source, input, behavior) => aiSession.grow(map, source, input, behavior),
    });
    const importText = createImport({
      requireMap,
      source: () => options.generateSource,
      requireNotGenerating,
      requireIdle,
      requireEmptyRoot,
      refuse,
      start: (map, source, input, expandTarget) =>
        aiSession.importText(map, source, input, expandTarget),
    });
    const sendChat = createChat({
      requireMap,
      source: () => options.generateSource,
      requireNotGenerating,
      requireIdle,
      refuse,
      draft: () => get().chatDraft,
      selection: () => get().selectedIds,
      start: (map, source, input) => aiSession.chat(map, source, input),
    });
    const storedChat = createStoredChat({
      port: options.chatHistory,
      state: get,
      set,
      requireMap,
      requireNotGenerating,
      refuse,
    });

    // Not an edit: a pending save of the previous map starts first, then map is the baseline.
    // A running AI session is aborted and left inactive; aiUnavailable and chatOpen are kept. On a
    // load the chat state belongs to the previous map; a version restore keeps it (design D8).
    const replaceDocument = (map: MindMap, keepChat: boolean, notice = NO_NOTICE): void => {
      aiSession.invalidate();
      if (!keepChat) storedChat.forget();
      autosave?.rebase(map);
      history = new History();
      set({
        map,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        groupOpen: history.groupOpen,
        saveState: saveStateFor(map),
        ...notice,
        dragOwner: null,
        generating: false,
        topicDraft: '',
        ...(keepChat ? {} : CHAT_RESET),
        ...EMPTY_SLICE,
      });
    };
    const restoreVersion = createRestore({
      port: options.versions,
      state: get,
      set,
      requireMap,
      requireNotGenerating,
      requireIdle,
      refuse,
      flush: () => autosave?.flush() ?? Promise.resolve<FlushOutcome>('saved'),
      replace: (map, notice) => {
        replaceDocument(map, true, notice);
      },
    });

    return {
      map: null,
      canUndo: false,
      canRedo: false,
      groupOpen: false,
      ...NO_NOTICE,
      generating: false,
      aiUnavailable: false,
      chatOpen: false,
      chatEntries: [],
      chatPending: null,
      chatDraft: '',
      chatPanelNotice: null,
      topicDraft: '',
      saveState: 'saved',
      restoring: false,
      dragOwner: null,
      ...STORED_CHAT_RESET,
      ...EMPTY_SLICE,

      // An open panel reads the new map's history on its next opening, not here: the app makes one
      // store per map (EditorSession), so only tests load a second map.
      load(map) {
        statusRead = undefined;
        replaceDocument(map, false);
      },

      // Called after mount. Effect replay reuses the same read, even after a failed request.
      async checkAiStatus() {
        if (!options.aiStatus || statusRead || !get().map) return;
        const token = Symbol();
        statusRead = token;
        let available: boolean;
        try {
          available = await options.aiStatus.read();
        } catch {
          // An advisory read (even a 401) leaves the first actual AI request to decide.
          return;
        }
        if (statusRead === token && !available && !get().aiUnavailable)
          set({ aiUnavailable: true });
      },

      // Refused while a new node is being named: the creation entry holds only its own ops, and
      // the created node cannot disappear under the edit (round-1 review of PR #48).
      dispatch(op) {
        requireNotGenerating('dispatch');
        const map = requireMap('dispatch');
        requireNoCreation('dispatch');
        apply(map, (current) => history.dispatch(current, op));
      },

      undo() {
        requireNotGenerating('undo');
        commit(history.undo(requireMap('undo')));
      },

      redo() {
        requireNotGenerating('redo');
        commit(history.redo(requireMap('redo')));
      },

      beginGroup(label) {
        requireNotGenerating('beginGroup');
        const map = requireMap('beginGroup');
        requireNoCreation('beginGroup');
        history.beginGroup(label);
        groupStart = map;
        commit(map);
      },

      endGroup() {
        requireNotGenerating('endGroup');
        const map = requireMap('endGroup');
        requireNoCreation('endGroup');
        history.endGroup();
        commit(map);
      },

      cancelGroup() {
        requireNotGenerating('cancelGroup');
        const map = requireMap('cancelGroup');
        requireNoCreation('cancelGroup');
        commit(cancelled(map));
      },

      // beginGroup stays outside the try: when a group is already open it throws group-open and
      // that outer group must not be cancelled. A rejected dispatch has already closed the group,
      // so cancel only while it is still open — cancelling again would throw no-group and mask
      // the original error.
      runGrouped(label, fn) {
        const store = get();
        store.beginGroup(label);
        try {
          fn();
          store.endGroup();
        } catch (error) {
          if (history.groupOpen) store.cancelGroup();
          throw error;
        }
      },

      // Metadata, not tree state: no History entry, flags untouched (design D1). Not the generating
      // lock: a generation renames the map mid-session.
      rename(title) {
        requireNotRestoring('rename');
        commitMetadata(renameMetadata(requireMap('rename'), title, now().toISOString()));
      },

      beginNodeDrag(expected) {
        if (get().map !== expected || get().dragOwner !== null) return;
        const owner = Symbol();
        set({ dragOwner: owner });
        return () => {
          if (get().dragOwner !== owner) return false;
          set({ dragOwner: null });
          return true;
        };
      },

      setLayout(layout) {
        const map = requireMap('setLayout');
        if ((map.layout ?? 'LR') === layout) return;
        requireNotGenerating('setLayout');
        requireIdle('setLayout');
        if (get().dragOwner !== null) refuse('dragging', 'setLayout during a drag');
        if (history.groupOpen) throw new HistoryError('group-open', 'setLayout in an open group');
        commitMetadata({ ...map, layout, updatedAt: now().toISOString() });
      },

      // A raised undo-retry action never revives an earlier offer.
      showNotice(message, level, action) {
        retryOffer = null;
        set(raisedNotice(message, level, action));
      },

      clearNotice() {
        set(NO_NOTICE);
      },

      // Click: the node becomes the whole selection and the primary.
      select(id) {
        requireVisible(requireMap('select'), [id]);
        set({ selectedIds: [id], primaryId: id });
      },

      // Shift+click: an added node becomes primary; removing the primary falls back to the last
      // remaining id, removing any other node keeps the primary.
      toggleSelect(id) {
        requireVisible(requireMap('toggleSelect'), [id]);
        const { selectedIds, primaryId } = get();
        if (!selectedIds.includes(id)) {
          set({ selectedIds: [...selectedIds, id], primaryId: id });
          return;
        }
        const rest = selectedIds.filter((selected) => selected !== id);
        set({ selectedIds: rest, primaryId: primaryId === id ? (rest.at(-1) ?? null) : primaryId });
      },

      // Rubber-band: ids in the given order, first occurrence kept; primary = last selected id.
      setSelection(ids) {
        requireVisible(requireMap('setSelection'), ids);
        const selectedIds = [...new Set(ids)];
        set({ selectedIds, primaryId: selectedIds.at(-1) ?? null });
      },

      // Cmd/Ctrl+A: every visible node; an existing primary is always visible, so it is kept.
      selectAll() {
        const selectedIds = visibleIds(requireMap('selectAll'));
        set({ selectedIds, primaryId: get().primaryId ?? selectedIds[0] ?? null });
      },

      clearSelection() {
        requireMap('clearSelection');
        set({ selectedIds: [], primaryId: null });
      },

      openMenu(id) {
        requireVisible(requireMap('openMenu'), [id]);
        set({ menuTargetId: id });
      },

      closeMenu() {
        requireMap('closeMenu');
        set({ menuTargetId: null });
      },

      topmostSelected() {
        return topmost(requireMap('topmostSelected'), get().selectedIds);
      },

      deleteSelection() {
        requireNotGenerating('deleteSelection');
        const map = requireMap('deleteSelection');
        requireIdle('deleteSelection');
        const store = get();
        const rootId = map.roots[0]?.id;
        const rootSelected = store.selectedIds.some((id) => id === rootId);
        // Protect only the root itself; selected descendants remain deletion candidates (decision 0004).
        const targets = topmost(
          map,
          store.selectedIds.filter((id) => id !== rootId),
        );
        if (targets.length > 0) {
          store.runGrouped('delete', () => {
            for (const id of targets) store.dispatch({ op: 'delete_node', id });
          });
        }
        if (rootSelected) store.showNotice('主根不能删除', 'warning');
      },

      // Tab / Enter / 添加子节点 (design D3): open the creation group, expand a collapsed parent
      // inside it, add an empty node, select it and start naming it — one published update.
      createNode(parentId, index) {
        requireNotGenerating('createNode');
        const map = requireMap('createNode');
        requireIdle('createNode');
        const { selectedIds, primaryId } = get();
        history.beginGroup(CREATION_LABEL);
        beforeCreation = { selectedIds, primaryId };
        groupStart = map;
        const id = newId();
        const add: TreeOp = {
          op: 'add_children',
          parentId,
          children: [{ id, text: '' }],
          ...(index === undefined ? {} : { index }),
        };
        const create = (current: MindMap): MindMap => {
          const expanded =
            findNode(current, parentId)?.collapsed === true
              ? history.dispatch(current, { op: 'update_node', id: parentId, collapsed: false })
              : current;
          return history.dispatch(expanded, add);
        };
        apply(map, create, { selectedIds: [id], primaryId: id, editing: { id, created: true } });
        return id;
      },

      // F2 / double-click: rename an existing node — no group, selection untouched.
      startEdit(id) {
        requireNotGenerating('startEdit');
        const map = requireMap('startEdit');
        requireIdle('startEdit');
        requireVisible(map, [id]);
        set({ editing: { id, created: false } });
      },

      commitTitle(text) {
        requireNotGenerating('commitTitle');
        const map = requireMap('commitTitle');
        const { id, created } = requireEditing('commitTitle');
        if (created) commitCreated(map, id, text);
        else commitRename(map, id, text);
      },

      // Esc: abandon a created node (no entry), or discard a rename without dispatching.
      cancelEdit() {
        requireNotGenerating('cancelEdit');
        const map = requireMap('cancelEdit');
        if (requireEditing('cancelEdit').created) closeCreation(map);
        else set({ editing: null });
      },

      async flush() {
        await autosave?.flush();
      },

      retrySave() {
        return get().flush();
      },

      // Not async: refusals throw synchronously before the session starts.
      generate(topic) {
        const { map, source, input } = requireCanGenerate(topic);
        return aiSession.generate(map, source, input);
      },

      grow(action, targetId) {
        return grow(action, targetId);
      },

      importText(text, scope, targetId) {
        return importText(text, scope, targetId);
      },

      sendChat() {
        return sendChat();
      },

      setChatOpen(open) {
        if (open) {
          set({ chatOpen: true });
          storedChat.read();
        } else storedChat.close();
      },

      loadOlderChat: storedChat.readOlder,

      setChatDraft(text) {
        set({ chatDraft: text });
      },

      dismissChatPanelNotice() {
        set({ chatPanelNotice: null });
      },

      setTopicDraft(text) {
        set({ topicDraft: text });
      },

      // The offer is copied first: undo strips its action and so discards it. A group open means a
      // creation edit, where History refuses undo. The title goes back only while it is still the
      // one the generation set.
      undoAndRetry() {
        const offer = retryOffer;
        if (offer === null || history.groupOpen) return;
        const store = get();
        store.undo();
        const { renamed } = offer;
        if (renamed !== null && requireMap('undoAndRetry').title === renamed.to) {
          store.rename(renamed.from);
        }
        set({ ...NO_NOTICE, topicDraft: offer.topic });
      },

      clearChat() {
        return storedChat.clear();
      },

      stopGeneration() {
        aiSession.stop();
      },

      restoreVersion(version) {
        return restoreVersion(version);
      },
    };
  });
}
