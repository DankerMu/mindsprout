import { memo, useLayoutEffect, useRef, type RefObject, type UIEvent } from 'react';
import type { ChatPanelEntry, ChatPending } from '../../contexts/map/application/editor-store/chat';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import type { ChatChanges, ChatTurnStatus } from '../../contexts/map/domain/chat-history';
import { isCompositionKey } from '../canvas/selection-input';
import { Markdown } from '../Markdown';
import { ConfirmDialog } from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { Drawer, DrawerContent } from '../ui/drawer';
import { Textarea } from '../ui/textarea';
import { useEditorStore, useEditorStoreApi } from './EditorSession';

// The chat panel (design D12, "#583 triage" Revision 1), docked or, below 640 px, a drawer. Every piece of its state lives in
// the editor store, so closing the panel changes nothing about a running session. The store refuses
// a busy action by throwing. 发送 re-checks canSend on submit, since an inline title edit can be
// open while the button is enabled; 清空 is disabled under exactly clearChat's busy refusals. The
// no-source refusals of sendChat and clearChat are invisible to these predicates and cannot happen
// in the app: the session wires both the AI source and the chat history for every editor.
// Tailwind on the tokens (design D3, D7); the header row is a div, as the editor's header is the
// page's one banner.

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
    <ol
      ref={list}
      className="min-h-0 flex-1 list-none overflow-auto px-3 py-2"
      aria-label="对话记录"
      onScroll={onScroll}
    >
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

// The panel's content, shared by the docked panel and the drawer; `panel` is the one that holds
// it. 关闭对话 closes it as the 对话 toggle does (`onClose`). A column: the list takes the
// remaining height and scrolls, so a long streaming reply never pushes the composer out of the
// panel.
function ChatPanelContent({
  panel,
  onClose,
}: {
  panel: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const entries = useEditorStore((state) => state.chatEntries);
  const pending = useEditorStore((state) => state.chatPending);
  const notice = useEditorStore((state) => state.chatHistoryNotice);
  const status = useEditorStore((state) => state.chatHistoryStatus);
  return (
    <>
      <div className="flex flex-none items-center justify-between border-b border-border px-3 py-2">
        <h2 className="text-base font-semibold">对话</h2>
        <Button aria-label="关闭对话" onClick={onClose}>
          关闭
        </Button>
      </div>
      <EntryList status={status} entries={entries} pending={pending} />
      {notice !== null && (
        <p role="alert" className="px-3 py-1 text-sm text-destructive">
          {notice}
        </p>
      )}
      <ClearControl />
      <Composer panel={panel} />
    </>
  );
}

// Docked to the right of the canvas area in the editor's body row. The width is capped at half
// the row so a narrow window never squeezes the canvas to 0 width (React Flow error004).
export function ChatPanel({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  return (
    <aside
      ref={panel}
      className="box-border flex min-h-0 w-[min(360px,50%)] flex-none flex-col border-l border-border bg-background"
      aria-label="对话"
    >
      <ChatPanelContent panel={panel} onClose={onClose} />
    </aside>
  );
}

// The chat drawer's transparent backdrop over one part of the canvas area outside the drawer (the
// canvas column, or the topic form above it), rendered while `open`: a press on it closes the
// drawer and reaches nothing else. z-20 sits above the inert canvas and below the drawer's z-30
// and the notice's z-40. A span, absolutely positioned and so a block, fits inside the topic bar's
// paragraph as well as a div.
export function ChatDrawerBackdrop({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <span data-testid="chat-drawer-backdrop" className="absolute inset-0 z-20" onClick={onClose} />
  );
}

// Where focus enters the chat drawer (`popup`): the composer, or 关闭对话 while a session
// disables the composer.
export function chatDrawerEntry(popup: HTMLElement | null): HTMLElement | null | undefined {
  return (
    popup?.querySelector<HTMLElement>('textarea:enabled') ??
    popup?.querySelector<HTMLElement>('button[aria-label="关闭对话"]')
  );
}

// Below 640 px (design D13): the same content in a drawer over the canvas area, which `container`
// names, mounted only while `open`. It is not modal: the caller makes the rest of the canvas area
// inert and covers it with ChatDrawerBackdrop; the header row and the notice stay operable. Of Base UI's close requests only an Escape pressed inside the drawer closes
// it, and not one that ends an IME composition; an Escape elsewhere (the header row, the overflow
// menu, the confirmation dialog), a swipe, a focus move or a press outside is refused, so the key
// keeps its meaning where it was pressed. Focus enters the composer, or the first control
// (关闭对话) while a session disables the composer, and is returned nowhere on close: `onClose`
// moves it. Crossing 640 px while open swaps the drawer for the docked panel, or back, by a
// remount: the draft lives in the store and stays, and the list starts again at its newest turn.
export function ChatDrawer({
  open,
  container,
  popup,
  onClose,
}: {
  open: boolean;
  container: RefObject<HTMLElement | null>;
  // The drawer element, for the caller to move focus into it (chatDrawerEntry).
  popup: RefObject<HTMLDivElement | null>;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <Drawer
      open
      modal={false}
      disablePointerDismissal
      onOpenChange={(_open, details) => {
        if (
          details.reason === 'escape-key' &&
          !isCompositionKey(details.event) &&
          details.event.target instanceof Node &&
          popup.current?.contains(details.event.target) === true
        ) {
          onClose();
          return;
        }
        details.cancel();
      }}
    >
      <DrawerContent
        ref={popup}
        container={container}
        aria-label="对话"
        className="h-[70%]"
        initialFocus={() => chatDrawerEntry(popup.current)}
        finalFocus={false}
      >
        <ChatPanelContent panel={popup} onClose={onClose} />
      </DrawerContent>
    </Drawer>
  );
}
