import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type UIEvent,
} from 'react';
import type { ChatPanelEntry, ChatPending } from '../../contexts/map/application/editor-store/chat';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import type { ChatChanges, ChatTurnStatus } from '../../contexts/map/domain/chat-history';
import { Markdown } from '../Markdown';
import styles from './ChatPanel.module.css';
import { useEditorStore, useEditorStoreApi } from './EditorSession';

// The docked chat panel (design D12, "#583 triage" Revision 1). Every piece of its state lives in
// the editor store, so closing the panel changes nothing about a running session. The store refuses
// a busy action by throwing. 发送 re-checks canSend on submit, since an inline title edit can be
// open while the button is enabled; 清空 is disabled under exactly clearChat's busy refusals. The
// no-source refusals of sendChat and clearChat are invisible to these predicates and cannot happen
// in the app: the session wires both the AI source and the chat history for every editor.

const STATUS_LABELS: Record<ChatTurnStatus, string | null> = {
  completed: null,
  stopped: '已停止',
  failed: '已中断',
};

function countLine({ added, updated, deleted, moved }: ChatChanges): string {
  if (added + updated + deleted + moved === 0) return '未改动导图';
  return `改动：新增 ${String(added)}，修改 ${String(updated)}，删除 ${String(deleted)}，移动 ${String(moved)}`;
}

function canSend(state: EditorState): boolean {
  return (
    state.map !== null &&
    !state.generating &&
    !state.aiUnavailable &&
    state.editing === null &&
    state.chatDraft.trim() !== ''
  );
}

// A read or a clear in flight, or any AI session, keeps the history as it is.
function clearBusy(state: EditorState): boolean {
  return state.generating || state.chatClearing || state.chatHistoryStatus === 'loading';
}

function Exchange({ message, reply }: { message: string; reply: string }) {
  return (
    <>
      <p className={styles.message}>{message}</p>
      <div className={styles.reply}>
        <Markdown text={reply} />
      </div>
    </>
  );
}

// A turn settled in this visit without the changes event carries no counts and shows no line.
// Memoised: a stored entry keeps its identity across draft and pending updates, so a keystroke or a
// streamed delta re-parses only the pending reply, not every stored one.
const Entry = memo(function Entry({ entry }: { entry: ChatPanelEntry }) {
  if (entry.kind === 'summary') return <li className={styles.divider}>以上对话已总结</li>;
  const label = STATUS_LABELS[entry.status];
  return (
    <li className={styles.turn}>
      <Exchange message={entry.userText} reply={entry.assistantText} />
      {label !== null && <p className={styles.status}>{label}</p>}
      {entry.changes !== null && <p className={styles.changes}>{countLine(entry.changes)}</p>}
    </li>
  );
});

// Within this many pixels of its end the list counts as at its end: a zoomed page scrolls by
// fractions of a pixel, so a list scrolled to its end can stop short of scrollHeight.
const END_SLACK_PX = 4;

type HistoryStatus = EditorState['chatHistoryStatus'];

// The list follows the newest turn (chat-panel spec). A commit that mounts the list, completes a
// history read or starts a turn scrolls it to its end; any other commit that changes the entries
// or the pending turn scrolls it there only if the list was at its end before. A scroll this hook
// makes marks the list at its end itself, without waiting for its scroll event. Focus never moves.
function useFollowNewest(
  status: HistoryStatus,
  entries: readonly ChatPanelEntry[],
  pending: ChatPending | null,
) {
  const list = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const before = useRef<{ status: HistoryStatus; pending: ChatPending | null } | null>(null);
  useLayoutEffect(() => {
    const previous = before.current;
    before.current = { status, pending };
    const jump =
      previous === null ||
      (status === 'loaded' && previous.status !== 'loaded') ||
      (pending !== null && previous.pending === null);
    const element = list.current;
    if (element === null || !(jump || atEnd.current)) return;
    element.scrollTop = element.scrollHeight;
    atEnd.current = true;
  }, [status, entries, pending]);
  const onScroll = ({ currentTarget }: UIEvent<HTMLOListElement>) => {
    const { scrollHeight, scrollTop, clientHeight } = currentTarget;
    atEnd.current = scrollHeight - scrollTop - clientHeight <= END_SLACK_PX;
  };
  return { list, onScroll };
}

// The running turn is the list's last item, so a long reply scrolls with the list.
function EntryList({
  status,
  entries,
  pending,
}: {
  status: HistoryStatus;
  entries: readonly ChatPanelEntry[];
  pending: ChatPending | null;
}) {
  const { list, onScroll } = useFollowNewest(status, entries, pending);
  return (
    <ol ref={list} className={styles.list} aria-label="对话记录" onScroll={onScroll}>
      {entries.map((entry) => (
        <Entry key={entry.id} entry={entry} />
      ))}
      {pending !== null && (
        <li className={styles.turn}>
          <Exchange message={pending.message} reply={pending.reply} />
        </li>
      )}
    </ol>
  );
}

// 取消 and Escape hand focus back to 清空对话; 清空 leaves it, as 清空对话 is disabled while clearing.
function ClearConfirmation({ onCancel, onClose }: { onCancel: () => void; onClose: () => void }) {
  const store = useEditorStoreApi();
  const busy = useEditorStore(clearBusy);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
  }, []);
  return (
    <dialog
      open
      aria-label="清空对话"
      className={styles.confirmation}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
      }}
    >
      <p>确定清空这张导图的全部对话记录吗？</p>
      <div className={styles.actions}>
        <button ref={cancel} type="button" onClick={onCancel}>
          取消
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            onClose();
            void store.getState().clearChat();
          }}
        >
          清空
        </button>
      </div>
    </dialog>
  );
}

// When a chat session this open panel saw ends, by any path, focus on no element or inside the
// panel moves to the input; other sessions and focus placed elsewhere are left alone. A layout
// effect runs before the canvas's passive focus effect, which then finds focus off body and
// yields; the input's `disabled` is already gone in the same commit.
function useFocusAfterChat(
  generating: boolean,
  pending: boolean,
): RefObject<HTMLTextAreaElement | null> {
  const input = useRef<HTMLTextAreaElement>(null);
  const sawChat = useRef(false);
  useLayoutEffect(() => {
    if (generating) {
      sawChat.current ||= pending;
      return;
    }
    const ended = sawChat.current;
    sawChat.current = false;
    const active = document.activeElement;
    const inside =
      active === null ||
      active === document.body ||
      input.current?.closest('aside')?.contains(active);
    if (ended && inside === true) input.current?.focus();
  }, [generating, pending]);
  return input;
}

function Composer() {
  const store = useEditorStoreApi();
  const draft = useEditorStore((state) => state.chatDraft);
  const generating = useEditorStore((state) => state.generating);
  const aiUnavailable = useEditorStore((state) => state.aiUnavailable);
  const pending = useEditorStore((state) => state.chatPending !== null);
  const input = useFocusAfterChat(generating, pending);
  return (
    <form
      className={styles.composer}
      onSubmit={(event) => {
        event.preventDefault();
        const current = store.getState();
        if (canSend(current)) void current.sendChat();
      }}
    >
      {aiUnavailable && <p className={styles.unavailable}>AI 未配置</p>}
      <textarea
        ref={input}
        className={styles.input}
        aria-label="对话消息"
        placeholder="和 AI 讨论这张导图，或让它修改选中的节点"
        rows={3}
        value={draft}
        disabled={generating}
        onChange={(event) => {
          store.getState().setChatDraft(event.target.value);
        }}
      />
      <div className={styles.actions}>
        {pending && (
          <button
            type="button"
            onClick={() => {
              store.getState().stopGeneration();
            }}
          >
            停止
          </button>
        )}
        <button type="submit" disabled={generating || aiUnavailable || draft.trim() === ''}>
          发送
        </button>
      </div>
    </form>
  );
}

function ClearControl() {
  const busy = useEditorStore(clearBusy);
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className={styles.clear}>
      <button
        ref={trigger}
        type="button"
        disabled={busy}
        onClick={() => {
          setConfirming(true);
        }}
      >
        清空对话
      </button>
      {confirming && (
        <ClearConfirmation
          onCancel={() => {
            setConfirming(false);
            trigger.current?.focus();
          }}
          onClose={() => {
            setConfirming(false);
          }}
        />
      )}
    </div>
  );
}

export function ChatPanel() {
  const entries = useEditorStore((state) => state.chatEntries);
  const pending = useEditorStore((state) => state.chatPending);
  const notice = useEditorStore((state) => state.chatHistoryNotice);
  const status = useEditorStore((state) => state.chatHistoryStatus);
  return (
    <aside className={styles.panel} aria-label="对话">
      <EntryList status={status} entries={entries} pending={pending} />
      {notice !== null && (
        <p role="alert" className={styles.notice}>
          {notice}
        </p>
      )}
      <ClearControl />
      <Composer />
    </aside>
  );
}
