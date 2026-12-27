import { memo, useId, useLayoutEffect, useRef, type RefObject, type UIEvent } from 'react';
import type { ChatPanelEntry, ChatPending } from '../../contexts/map/application/editor-store/chat';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import type { ChatChanges, ChatTurnStatus } from '../../contexts/map/domain/chat-history';
import { Markdown } from '../Markdown';
import { Alert, AlertDescription } from '../ui/alert';
import { ConfirmDialog } from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { drawerEntry, EditorDrawer, PanelHeader } from './EditorDrawer';
import { useEditorStore, useEditorStoreApi } from './EditorSession';

// The chat panel (design D12, "#583 triage" Revision 1), docked or, below 640 px, a drawer. Every piece of its state lives in
// the editor store, so closing the panel changes nothing about a running session. The store refuses
// a busy action by throwing. 发送 re-checks canSend on submit, since an inline title edit can be
// open while the button is enabled; 清空 is disabled under exactly clearChat's busy refusals. The
// no-source refusals of sendChat and clearChat are invisible to these predicates and cannot happen
// in the app: the session wires both the AI source and the chat history for every editor.
// Tailwind on the tokens (design D3, D7); the header row is the shared PanelHeader.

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

// An older read may overlap a clear. Only the newest read blocks it.
function clearBusy(state: EditorState): boolean {
  return state.generating || state.chatClearing || state.chatHistoryStatus === 'loading';
}

function Exchange({ message, reply }: { message: string; reply: string }) {
  return (
    <>
      <p className="mb-1 font-semibold whitespace-pre-wrap wrap-anywhere">{message}</p>
      <div className="wrap-anywhere">
        <Markdown text={reply} />
      </div>
    </>
  );
}

const TURN = 'border-b border-border py-2';
const NOTE_LINE = 'mt-1 text-xs text-muted-foreground';

// A turn settled in this visit without the changes event carries no counts and shows no line.
// Memoised: a stored entry keeps its identity across draft and pending updates, so a keystroke or a
// streamed delta re-parses only the pending reply, not every stored one.
const Entry = memo(function Entry({ entry }: { entry: ChatPanelEntry }) {
  if (entry.kind === 'summary')
    return <li className="my-2 text-center text-xs text-muted-foreground">以上对话已总结</li>;
  const label = STATUS_LABELS[entry.status];
  return (
    <li className={TURN}>
      <Exchange message={entry.userText} reply={entry.assistantText} />
      {label !== null && <p className={NOTE_LINE}>{label}</p>}
      {entry.changes !== null && <p className={NOTE_LINE}>{countLine(entry.changes)}</p>}
    </li>
  );
});

// Within this many pixels of its end the list counts as at its end: a zoomed page scrolls by
// fractions of a pixel, so a list scrolled to its end can stop short of scrollHeight.
const END_SLACK_PX = 4;

type HistoryStatus = EditorState['chatHistoryStatus'];

// Measure the first entry relative to the list, independent of any scrolling while a read
// is pending. React retains its keyed element when a page arrives above it. Account for
// the removed button too and disable native scroll anchoring so the shift applies once.
interface Anchor {
  element: HTMLElement;
  top: number;
  entry: ChatPanelEntry;
}

function anchorPage(
  list: HTMLOListElement,
  anchor: RefObject<Anchor | null>,
  entry: ChatPanelEntry | undefined,
  hasMore: boolean,
): boolean {
  const previous = anchor.current;
  if (hasMore && previous?.entry === entry) return false;
  const element = hasMore ? list.querySelector<HTMLElement>(':scope > li[role="none"] + li') : null;
  anchor.current = element && entry ? { element, entry, top: element.offsetTop } : null;
  if (previous?.element.parentElement !== list) return false;
  list.scrollTop += previous.element.offsetTop - previous.top;
  return true;
}

// The list follows the newest turn (chat-panel spec). A commit that mounts the list, completes a
// newest-page read or starts a turn scrolls it to its end; except for a prepend, changing entries
// or the pending turn scrolls it there only if the list was at its end before. A scroll this hook
// makes marks the list at its end itself, without waiting for its scroll event. Focus never moves.
function useFollowNewest(
  status: HistoryStatus,
  entries: readonly ChatPanelEntry[],
  pending: ChatPending | null,
  hasMore: boolean,
) {
  const anchor = useRef<Anchor | null>(null);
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
    if (element === null || anchorPage(element, anchor, entries[0], hasMore)) return;
    if (!(jump || atEnd.current)) return;
    element.scrollTop = element.scrollHeight;
    atEnd.current = true;
  }, [status, entries, pending, hasMore]);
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
  const hasMore = useEditorStore((state) => state.chatHasMore);
  const loading = useEditorStore((state) => state.chatOlderStatus === 'loading');
  const clearing = useEditorStore((state) => state.chatClearing);
  const older = useEditorStore((state) => state.loadOlderChat);
  const { list, onScroll } = useFollowNewest(status, entries, pending, hasMore);
  return (
    <ol
      ref={list}
      tabIndex={hasMore ? -1 : undefined}
      className="relative min-h-0 flex-1 list-none overflow-auto px-3 py-2 [overflow-anchor:none]"
      aria-label="对话记录"
      onScroll={onScroll}
    >
      {hasMore && (
        <li role="none" className="flex justify-center py-1">
          <Button
            disabled={loading || clearing || pending !== null}
            onClick={({ currentTarget }) => {
              // Disabling the focused button would send Escape outside the drawer.
              if (document.activeElement === currentTarget)
                list.current?.focus({ preventScroll: true });
              older();
            }}
          >
            {loading ? '正在加载…' : '加载更早'}
          </Button>
        </li>
      )}
      {entries.map((entry) => (
        <Entry key={entry.id} entry={entry} />
      ))}
      {pending !== null && (
        <li className={TURN}>
          <Exchange message={pending.message} reply={pending.reply} />
        </li>
      )}
    </ol>
  );
}

// When a chat session this open panel saw ends, by any path, focus on no element or inside the
// panel (`panel`, the docked aside or the drawer) moves to the input; other sessions and focus
// placed elsewhere are left alone. A layout effect runs before the canvas's passive focus effect,
// which then finds focus off body and yields; the input's `disabled` is already gone in the same
// commit.
function useFocusAfterChat(
  panel: RefObject<HTMLElement | null>,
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
    const inside = active === null || active === document.body || panel.current?.contains(active);
    if (ended && inside === true) input.current?.focus();
  }, [panel, generating, pending]);
  return input;
}

function Composer({ panel }: { panel: RefObject<HTMLElement | null> }) {
  const store = useEditorStoreApi();
  const draft = useEditorStore((state) => state.chatDraft);
  const generating = useEditorStore((state) => state.generating);
  const aiUnavailable = useEditorStore((state) => state.aiUnavailable);
  const pending = useEditorStore((state) => state.chatPending !== null);
  const input = useFocusAfterChat(panel, generating, pending);
  return (
    <form
      className="flex-none border-t border-border px-3 pt-2 pb-3"
      onSubmit={(event) => {
        event.preventDefault();
        const current = store.getState();
        if (canSend(current)) void current.sendChat();
      }}
    >
      {aiUnavailable && <p className="mb-1 text-sm">AI 未配置</p>}
      {/* Not resizable: a taller input would take its height from the list in the panel. */}
      <Textarea
        ref={input}
        className="resize-none"
        aria-label="对话消息"
        placeholder="和 AI 讨论这张导图，或让它修改选中的节点"
        rows={3}
        value={draft}
        disabled={generating}
        onChange={(event) => {
          store.getState().setChatDraft(event.target.value);
        }}
      />
      <div className="mt-2 flex justify-end gap-2">
        {pending && (
          <Button
            onClick={() => {
              store.getState().stopGeneration();
            }}
          >
            停止
          </Button>
        )}
        <Button
          type="submit"
          variant="default"
          disabled={generating || aiUnavailable || draft.trim() === ''}
        >
          发送
        </Button>
      </div>
    </form>
  );
}

// A chat failure that happened while the panel was open (design D7), above the composer on the
// vendored alert. It carries no data-level: that marks the editor notice alone. 关闭提示 unmounts
// under focus, so focus moves to the input, or to 关闭对话 while a session disables it
// (drawerEntry); in the drawer Escape then still closes it.
function FailureNotice({ panel }: { panel: RefObject<HTMLElement | null> }) {
  const store = useEditorStoreApi();
  const notice = useEditorStore((state) => state.chatPanelNotice);
  if (notice === null) return null;
  return (
    <div className="flex-none px-3 py-1">
      <Alert variant="error" className="flex flex-wrap items-center gap-2 py-1.5">
        <AlertDescription className="min-w-40 flex-1">{notice}</AlertDescription>
        <Button
          aria-label="关闭提示"
          onClick={() => {
            store.getState().dismissChatPanelNotice();
            drawerEntry(panel.current)?.focus();
          }}
        >
          关闭
        </Button>
      </Alert>
    </div>
  );
}

// The shared confirmation (design D14): 取消 and Escape return focus to 清空对话; 清空 stays
// disabled under the same busy refusals if a session starts while the dialog is open.
function ClearControl() {
  const store = useEditorStoreApi();
  const busy = useEditorStore(clearBusy);
  return (
    <div className="flex-none px-3 py-1">
      <ConfirmDialog
        triggerLabel="清空对话"
        disabled={busy}
        question="确定清空这张导图的全部对话记录吗？"
        confirmLabel="清空"
        confirmDisabled={busy}
        onConfirm={() => {
          void store.getState().clearChat();
        }}
      />
    </div>
  );
}

const EXAMPLES = ['总结这张导图的要点', '这张导图还缺哪些方面？', '把选中的节点展开成三个子节点'];

// Keep the examples outside the history list so they never count as turns or affect its scroll.
function ChatExamples({ panel }: { panel: RefObject<HTMLElement | null> }) {
  const heading = useId();
  const disabled = useEditorStore((state) => state.generating);
  const store = useEditorStoreApi();
  return (
    <div
      role="group"
      aria-labelledby={heading}
      className="flex min-h-0 flex-col items-start gap-2 overflow-y-auto px-3 py-4"
    >
      <p id={heading} className="text-sm font-medium text-muted-foreground">
        可以这样问：
      </p>
      {EXAMPLES.map((text) => (
        <Button
          key={text}
          disabled={disabled}
          className="h-auto max-w-full py-1.5 text-left whitespace-normal"
          onClick={() => {
            store.getState().setChatDraft(text);
            drawerEntry(panel.current)?.focus();
          }}
        >
          {text}
        </Button>
      ))}
    </div>
  );
}

// The panel's content below its header, shared by the docked panel and the drawer; `panel` is the
// one that holds it. A column: the list takes the remaining height and scrolls, so a long
// streaming reply never pushes the composer out of the panel.
function ChatPanelBody({ panel }: { panel: RefObject<HTMLElement | null> }) {
  const entries = useEditorStore((state) => state.chatEntries);
  const pending = useEditorStore((state) => state.chatPending);
  const notice = useEditorStore((state) => state.chatHistoryNotice);
  const status = useEditorStore((state) => state.chatHistoryStatus);
  const olderFailed = useEditorStore((state) => state.chatOlderStatus === 'failed');
  const unavailable = useEditorStore((state) => state.aiUnavailable);
  return (
    <>
      {status === 'loaded' && entries.length === 0 && pending === null && !unavailable && (
        <ChatExamples panel={panel} />
      )}
      <EntryList status={status} entries={entries} pending={pending} />
      {notice !== null && (
        <p role="alert" className="px-3 py-1 text-sm text-destructive">
          {notice}
        </p>
      )}
      <ClearControl />
      {olderFailed && (
        <p role="alert" className="px-3 py-1 text-sm text-destructive">
          读取更早的对话失败，请重试
        </p>
      )}
      <FailureNotice panel={panel} />
      <Composer panel={panel} />
    </>
  );
}

// Docked to the right of the canvas area in the editor's body row. The width is capped at half
// the row so a narrow window never squeezes the canvas to 0 width (React Flow error004).
// 关闭对话 closes it as the 对话 toggle does (`onClose`).
export function ChatPanel({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  return (
    <aside
      ref={panel}
      className="box-border flex min-h-0 w-[min(360px,50%)] flex-none flex-col border-l border-border bg-background"
      aria-label="对话"
    >
      <PanelHeader title="对话" closeLabel="关闭对话" onClose={onClose} />
      <ChatPanelBody panel={panel} />
    </aside>
  );
}

// Below 640 px (design D13): the same panel as the editor drawer named 对话 over the canvas area,
// which `container` names, mounted only while `open`. Focus enters the composer, or 关闭对话
// while a session disables the composer. Crossing 640 px while open swaps the drawer for the
// docked panel, or back, by a remount: the draft lives in the store and stays, and the list starts
// again at its newest turn.
export function ChatDrawer({
  open,
  container,
  popup,
  onClose,
}: {
  open: boolean;
  container: RefObject<HTMLElement | null>;
  // The drawer element, for the caller to move focus into it (drawerEntry).
  popup: RefObject<HTMLDivElement | null>;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <EditorDrawer
      label="对话"
      closeLabel="关闭对话"
      container={container}
      popup={popup}
      onClose={onClose}
    >
      <ChatPanelBody panel={popup} />
    </EditorDrawer>
  );
}
