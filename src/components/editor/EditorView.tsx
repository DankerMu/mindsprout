import Link from 'next/link';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import type { MindMap, MindNode } from '../../contexts/map/domain/types';
import { findNode, visibleIds } from '../../contexts/map/application/editor-store/selection';
import { MindMapCanvas } from '../canvas/MindMapCanvas';
import { NoteField, NotePanel } from '../canvas/NotePanel';
import { isCompositionKey, shortcutOverlayOpen } from '../canvas/selection-input';
import { tabTitle } from '../tab-title';
import { textLinkClassName } from '../text-link';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../ui/utils';
import { ChatDrawer, ChatPanel } from './ChatPanel';
import { drawerEntry, EditorDrawer, EditorDrawerBackdrop } from './EditorDrawer';
import { selectMap, useEditorStore, useEditorStoreApi } from './EditorSession';
import { ExportMenu } from './ExportMenu';
import { ImportDialog } from './ImportDialog';
import { useNarrowViewport } from './narrow-viewport';
import { NoticeOverlay } from './NoticeOverlay';
import { SaveStatus } from './SaveStatus';
import { TopicForm } from './TopicForm';
import { useVersionHistory } from './VersionHistory';
import { ViewMenu } from './ViewMenu';

interface ImportRequest {
  mapId: string;
  target: string;
  // One per menu choice: a new choice remounts the dialog, so its input takes focus again.
  key: number;
}

// The store throws for an import on another map, an unknown node, a running session or an edit;
// once AI is unavailable an import would only fail again.
function canImport(state: EditorState, request: ImportRequest): boolean {
  return (
    state.map?.id === request.mapId &&
    !state.generating &&
    !state.aiUnavailable &&
    state.editing === null &&
    findNode(state.map, request.target) !== undefined
  );
}

// Where the open chat panel shows: docked beside the canvas area, or below 640 px a drawer over it.
function chatPlacement(chatOpen: boolean, narrow: boolean) {
  return { drawer: chatOpen && narrow, docked: chatOpen && !narrow };
}

// Match the character, including layouts that produce '/' with Shift.
function isChatShortcut(event: KeyboardEvent): boolean {
  return (
    event.key === '/' &&
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.repeat &&
    !isCompositionKey(event)
  );
}

// A request for the note drawer: the node whose note it shows, on the map it was made for.
interface NoteRequest {
  mapId: string;
  target: string;
}

// The node the note drawer shows (design D13): the request's target while it is the single
// selected node of the shown map, below 640 px and with the chat drawer closed. Anything else
// makes the request stale.
function noteDrawerNode(
  request: NoteRequest | null,
  map: MindMap,
  selected: MindNode | undefined,
  narrow: boolean,
  chatDrawer: boolean,
): MindNode | undefined {
  if (request === null || !narrow || chatDrawer || request.mapId !== map.id) return undefined;
  return selected?.id === request.target ? selected : undefined;
}

// The narrow layout and its drawers (design D13). The note drawer opens on a request and shows
// noteDrawerNode; a request whose node left the map or the single selection is dropped, not just
// hidden, and the drawer it closes commits nothing (the note commit's guard). Crossing 640 px
// leaves the note field's layout: its blur commits a typed note first, and the request is
// dropped, so no drawer reopens without a new one. `drawer` is the open one, chat taking
// precedence, and `docked` the node of the docked note card, which only the wide layout shows.
function useNarrowLayout(
  map: MindMap,
  selected: MindNode | undefined,
  chatOpen: boolean,
  noteInput: RefObject<HTMLTextAreaElement | null>,
) {
  const [request, setRequest] = useState<NoteRequest | null>(null);
  const narrow = useNarrowViewport(() => {
    noteInput.current?.blur();
    setRequest(null);
  });
  const chat = chatPlacement(chatOpen, narrow);
  const note = noteDrawerNode(request, map, selected, narrow, chat.drawer);
  if (request !== null && note === undefined) setRequest(null);
  const drawer: 'chat' | 'note' | null = chat.drawer ? 'chat' : note === undefined ? null : 'note';
  return {
    narrow,
    chat,
    note,
    drawer,
    docked: narrow ? undefined : selected,
    noteRequested: request !== null,
    setNoteRequest: setRequest,
  };
}

// Below 640 px, the note field of `node`, while it is set, in the editor drawer named 备注.
function NoteDrawer({
  node,
  mapId,
  container,
  popup,
  inputRef,
  readOnly,
  commit,
  onClose,
}: {
  node: MindNode | undefined;
  mapId: string;
  container: RefObject<HTMLElement | null>;
  popup: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  readOnly: boolean;
  commit: (node: MindNode) => (note: string | null) => void;
  onClose: () => void;
}) {
  if (node === undefined) return null;
  return (
    <EditorDrawer
      label="备注"
      closeLabel="关闭备注"
      container={container}
      popup={popup}
      onClose={onClose}
    >
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <NoteField
          key={JSON.stringify([mapId, node.id])}
          node={node}
          inputRef={inputRef}
          readOnly={readOnly}
          onCommit={commit(node)}
        />
      </div>
    </EditorDrawer>
  );
}

// The editor page body (design "Fixture — issue #16"): a header with the map title, never the
// primary root text, and the canvas over the store's map. data-testid="map-editor-ready" and
// data-testid="editor-title" are read by the e2e walks and later tasks. The topic form sits in
// flow between the header and the canvas; Stop shows for the whole generation, including after
// the form is gone ("Issue #310 Fixture Triage"). The body is a row: the canvas area, which keeps
// the note card and the notice overlay (design D11), then the chat panel while it is open (design
// D12).
// The header (design D9, task 6.4) holds, in order: the back link, the title, the save status
// (SaveStatus, task 6.3), the AI status place, 导出, 版本, 视图与操作, 对话 and the session menu. The title
// alone takes the free width, keeps at least 5rem and truncates; the other items never wrap or
// shrink, and the save status and the AI status place keep their size in every state, so nothing
// else in the header moves when a save or a session starts or ends. When the row has no room for
// the header prop (the session menu, whose own layout is task 4.2) it moves to a second row
// instead of pushing the header past the window or squeezing the title away; at 1280 px
// everything is one row.
// Keep the tablet buttons compact so the row still fits a seven-character title at 767 px.
// At 640 px the session entries share row two with the last buttons. A third row would put
// the floating root behind the note panel at 640 × 480.
// Below 640 px (design D13, task 10.2), when the caller supplies `overflowItems`, 对话 and the
// header prop are hidden and a 更多 trigger closes the row; its menu holds 对话, 备注, the
// session entries, 视图与操作, 导出 and 版本. Without overflow items the header has
// no narrow form, as nothing could take the header prop's place. The row tightens below 640 px:
// smaller gap and padding, the back link reads 返回 (its name stays 返回导图列表), the save status
// sizes to its content, the AI status shows only 停止生成 and takes no place while empty, and the
// title may narrow to 3rem. `headerAlert` renders on a line of its own at the end of the header,
// so it is visible at every width without counting toward the row.
// The tab title (design D12) follows the live map title. React hoists the <title> into <head> in
// front of the route's own title and removes it on unmount, so the route's title returns; its one
// string child keeps it a single text node.
// The editor is fixed at inset 0 so the body's default margin cannot push the 100dvh column past
// the window; the body row takes the rest, and min-height: 0 keeps React Flow's container from
// reaching 0 (error004).
// Below 640 px (design D13, tasks 10.3a and 10.3b) the open chat panel is a drawer over the canvas
// area instead of docked beside it, and the note panel is a drawer too, opened only by 备注 in the
// overflow menu or by 编辑备注, never by selecting a node; at most one drawer is open. The canvas
// and the docked note card sit in a box-less (`contents`) wrapper that is inert while a drawer is
// open; the notice stays outside it and above the drawer. The topic form below the header row is
// part of the canvas area too, and is inert as well. A transparent backdrop over each of the two
// closes the drawer on a press, which therefore reaches nothing else. The header row is outside
// the canvas area and stays operable.
export interface EditorHeaderSlots {
  header?: ReactNode;
  overflowItems?: ReactNode;
  headerAlert?: ReactNode;
}

// The header's end: the header prop, the 更多 menu when there are overflow items, and the alert
// line.
// 备注 follows 对话 and is enabled while exactly one node is selected (`noteNode`).
function HeaderEnd({
  header,
  overflowItems,
  headerAlert,
  toggleChat,
  chatOpen,
  importOpen,
  narrow,
  noteNode,
  requestNote,
}: EditorHeaderSlots & {
  toggleChat: () => void;
  chatOpen: boolean;
  importOpen: boolean;
  narrow: boolean;
  noteNode: MindNode | undefined;
  requestNote: (target: string) => void;
}) {
  const more = useRef<HTMLButtonElement>(null);
  const versions = useRef<HTMLButtonElement>(null);
  const history = useVersionHistory(narrow ? more : versions);
  const view = <ViewMenu submenu={narrow} modalOpen={importOpen || history.dialog !== null} />;
  return (
    <>
      {!narrow && (
        <>
          <ExportMenu />
          <Button
            ref={versions}
            aria-haspopup="dialog"
            disabled={history.disabled}
            onClick={history.open}
          >
            版本
          </Button>
          {view}
        </>
      )}
      <Button
        aria-pressed={chatOpen}
        className={cn(overflowItems !== undefined && 'max-sm:hidden')}
        onClick={toggleChat}
      >
        对话
      </Button>
      {overflowItems === undefined ? (
        header
      ) : (
        <>
          <div className="contents *:gap-2 max-sm:hidden [&>div>span]:max-w-32">{header}</div>
          <DropdownMenu>
            <DropdownMenuTrigger ref={more} render={<Button className="sm:hidden" />}>
              更多
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={toggleChat}>对话</DropdownMenuItem>
              <DropdownMenuItem
                disabled={noteNode === undefined}
                onClick={
                  noteNode === undefined
                    ? undefined
                    : () => {
                        requestNote(noteNode.id);
                      }
                }
              >
                备注
              </DropdownMenuItem>
              {overflowItems}
              {narrow && (
                <>
                  {view}
                  <ExportMenu submenu />
                  <DropdownMenuItem disabled={history.disabled} onClick={history.open}>
                    版本
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
      {history.dialog}
      {headerAlert !== undefined && <div className="basis-full">{headerAlert}</div>}
    </>
  );
}

export function EditorView({ header, overflowItems, headerAlert }: EditorHeaderSlots) {
  const selection = useEditorStore((state) => state);
  const map = selectMap(selection);
  const store = useEditorStoreApi();
  const editing = selection.editing;
  const selectedId = selection.selectedIds.length === 1 ? selection.selectedIds[0] : undefined;
  const noteNode = selectedId === undefined ? undefined : findNode(map, selectedId);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const [noteFocusRequest, setNoteFocusRequest] = useState<NoteRequest | null>(null);
  const consumedNoteFocusRequest = useRef<typeof noteFocusRequest>(null);
  const [importRequest, setImportRequest] = useState<ImportRequest | null>(null);
  const canvasArea = useRef<HTMLDivElement>(null);
  const drawerPopup = useRef<HTMLDivElement>(null);
  const composing = useRef<EventTarget | null>(null);
  const layout = useNarrowLayout(map, noteNode, selection.chatOpen, noteInput);
  const { chat, drawer } = layout;
  useLayoutEffect(() => {
    if (noteFocusRequest === null || consumedNoteFocusRequest.current === noteFocusRequest) return;
    consumedNoteFocusRequest.current = noteFocusRequest;
    const current = store.getState();
    if (
      current.map?.id === noteFocusRequest.mapId &&
      map.id === noteFocusRequest.mapId &&
      current.selectedIds.length === 1 &&
      current.selectedIds[0] === noteFocusRequest.target &&
      selectedId === noteFocusRequest.target
    )
      noteInput.current?.focus();
  }, [map.id, noteFocusRequest, selectedId, store]);
  useEffect(() => {
    const current = store.getState();
    if (current.editing !== editing || editing?.created !== false) return;
    if (!visibleIds(selectMap(current)).includes(editing.id)) current.cancelEdit();
  }, [editing, map, store]);

  // Detached inputs may blur after another edit starts; only their own live edit may finish.
  function finishTitle(text?: string): void {
    const current = store.getState();
    if (current.editing !== editing || editing === null) return;
    if (text !== undefined && visibleIds(selectMap(current)).includes(editing.id)) {
      current.commitTitle(text);
    } else current.cancelEdit();
  }
  // Every close of the import dialog, submitted or not, the header Stop (outside the chat drawer)
  // and the chat panel's 关闭对话 hand focus to the canvas, so the session's end leaves it there
  // and Cmd/Ctrl+Z reaches the history keys.
  function focusCanvas(): void {
    canvasArea.current?.querySelector<HTMLElement>('[role="region"]')?.focus();
  }
  // While a drawer is open the canvas is inert and takes no focus, so the header Stop hands it into
  // the drawer instead, where Escape still closes it.
  function focusAfterStop(): void {
    if (drawer === null) focusCanvas();
    else drawerEntry(drawerPopup.current)?.focus();
  }
  // Opening the chat panel closes the note drawer first, with its commit; chat takes the focus.
  function toggleChat(): void {
    if (layout.noteRequested) closeNote(false);
    const current = store.getState();
    current.setChatOpen(!current.chatOpen);
  }
  // 关闭对话, Escape in the chat drawer and a press outside it: the close commits first, so the
  // canvas is no longer inert when it takes focus.
  function closeChat(): void {
    flushSync(() => {
      store.getState().setChatOpen(false);
    });
    focusCanvas();
  }
  // 备注 and 编辑备注: below 640 px they open the note drawer for `target`, closing the chat
  // drawer, and focus enters the note field as the drawer opens; at 640 px and wider they focus
  // the docked note field.
  function requestNote(target: string): void {
    if (!layout.narrow) {
      setNoteFocusRequest({ mapId: map.id, target });
      return;
    }
    store.getState().setChatOpen(false);
    layout.setNoteRequest({ mapId: map.id, target });
  }
  // Every close of the note drawer: 关闭备注, Escape in it, a press outside it and 对话 in the
  // overflow menu. Leaving the note field commits a typed note as on blur (onCommit's rules), then
  // the close commits, so the canvas is no longer inert when it takes focus.
  function closeNote(focus = true): void {
    noteInput.current?.blur();
    flushSync(() => {
      layout.setNoteRequest(null);
    });
    if (focus) focusCanvas();
  }
  function closeDrawer(): void {
    if (drawer === 'chat') closeChat();
    else closeNote();
  }
  // The note commit of the docked panel and the drawer: one update_node, and nothing for an
  // unchanged note, a session, another map or selection, or a node that changed or left the map.
  function commitNote(noteNode: MindNode) {
    return (note: string | null) => {
      const current = store.getState();
      if (
        current.generating ||
        current.map?.id !== map.id ||
        current.selectedIds.length !== 1 ||
        current.selectedIds[0] !== noteNode.id
      )
        return;
      const target = findNode(selectMap(current), noteNode.id);
      if (target !== noteNode || (target.note ?? '') === (note ?? '')) return;
      current.dispatch({ op: 'update_node', id: noteNode.id, note });
    };
  }
  function closeImport(text?: string): void {
    const current = store.getState();
    setImportRequest(null);
    focusCanvas();
    if (text !== undefined && importRequest !== null && canImport(current, importRequest))
      void current.importText(text, 'node', importRequest.target);
  }
  const titleEditing = {
    editing,
    startEdit: (id: string) => {
      selection.startEdit(id);
    },
    createNode: (parentId: string, index?: number) => selection.createNode(parentId, index),
    commitTitle: (text: string) => {
      finishTitle(text);
    },
    cancelEdit: () => {
      finishTitle();
    },
  };
  return (
    <div
      data-testid="map-editor-ready"
      className="fixed inset-0 flex h-dvh flex-col"
      onCompositionStartCapture={(event) => {
        composing.current = event.target;
      }}
      onCompositionEndCapture={() => {
        composing.current = null;
      }}
      onBlurCapture={() => {
        composing.current = null;
      }}
      onKeyDownCapture={(event) => {
        const target = event.target;
        if (
          !isChatShortcut(event.nativeEvent) ||
          composing.current === target ||
          !(target instanceof Element) ||
          !target.closest('header, [role="region"], [aria-label="对话"]') ||
          shortcutOverlayOpen()
        )
          return;
        const state = store.getState();
        if (state.editing !== null || state.restoring) return;
        event.preventDefault();
        if (state.chatOpen) closeChat();
        else toggleChat();
      }}
    >
      <title>{tabTitle(map.title)}</title>
      <header className="flex flex-none flex-wrap items-center gap-x-2 border-b border-border px-2 py-2 sm:gap-x-1 sm:[&>button]:px-1 lg:[&>button]:px-2">
        <Link
          href="/"
          aria-label="返回导图列表"
          className={cn(textLinkClassName, 'shrink-0 text-sm whitespace-nowrap')}
        >
          返回<span className="max-sm:hidden">导图列表</span>
        </Link>
        <h1
          data-testid="editor-title"
          title={map.title}
          className="min-w-12 flex-1 truncate text-lg font-semibold sm:min-w-20"
        >
          {map.title}
        </h1>
        <SaveStatus
          state={selection.saveState}
          onRetry={() => {
            void store.getState().retrySave();
          }}
        />
        <div
          data-testid="ai-status"
          className="flex h-8 shrink-0 items-center justify-end gap-2 text-sm whitespace-nowrap max-sm:empty:hidden sm:w-45 sm:gap-1"
        >
          {selection.generating && (
            <>
              <span className="text-muted-foreground max-sm:hidden">AI 正在生成…</span>
              <Button
                onClick={() => {
                  focusAfterStop();
                  store.getState().stopGeneration();
                }}
              >
                停止生成
              </Button>
            </>
          )}
        </div>
        <HeaderEnd
          key={map.id}
          header={header}
          overflowItems={overflowItems}
          narrow={layout.narrow}
          chatOpen={selection.chatOpen}
          importOpen={importRequest !== null}
          headerAlert={headerAlert}
          toggleChat={toggleChat}
          noteNode={noteNode}
          requestNote={requestNote}
        />
      </header>
      <TopicForm
        inert={drawer !== null}
        cover={<EditorDrawerBackdrop drawer={drawer} onClose={closeDrawer} />}
      />
      {importRequest !== null && (
        <ImportDialog
          key={importRequest.key}
          // A target deleted while the dialog is open has no text; 导入 then only closes.
          targetText={findNode(map, importRequest.target)?.text ?? ''}
          onSubmit={closeImport}
          onCancel={() => {
            closeImport();
          }}
        />
      )}
      <div className="flex min-h-0 flex-1">
        <div ref={canvasArea} className="@container relative min-h-0 min-w-0 flex-1">
          <NoticeOverlay
            notice={selection.notice}
            level={selection.noticeLevel}
            action={selection.noticeAction}
            onDismiss={() => {
              selection.clearNotice();
            }}
            onUndoRetry={() => {
              selection.undoAndRetry();
            }}
          />
          <div className="contents" inert={drawer !== null}>
            <MindMapCanvas
              map={map}
              selection={selection}
              titleEditing={titleEditing}
              history={selection}
              deletion={selection}
              menu={{
                getState: store.getState,
                requestNoteFocus: requestNote,
                requestImport: (target) => {
                  setImportRequest((previous) => ({
                    mapId: map.id,
                    target,
                    key: (previous?.key ?? 0) + 1,
                  }));
                },
              }}
              drag={{
                beginNodeDrag: (expected) => selection.beginNodeDrag(expected),
                commitDrop: (expectedMap, expectedSelection, ops) => {
                  const current = store.getState();
                  if (
                    current.map !== expectedMap ||
                    current.editing !== null ||
                    current.selectedIds.length !== expectedSelection.length ||
                    !expectedSelection.every((id) => current.selectedIds.includes(id))
                  )
                    return;
                  current.runGrouped('move', () => {
                    for (const op of ops) current.dispatch(op);
                  });
                },
              }}
            />
            {layout.docked !== undefined && (
              <NotePanel
                key={JSON.stringify([map.id, layout.docked.id])}
                node={layout.docked}
                inputRef={noteInput}
                readOnly={selection.generating}
                onCommit={commitNote(layout.docked)}
              />
            )}
          </div>
          <EditorDrawerBackdrop drawer={drawer} onClose={closeDrawer} />
          <ChatDrawer
            open={chat.drawer}
            container={canvasArea}
            popup={drawerPopup}
            onClose={closeChat}
          />
          <NoteDrawer
            node={layout.note}
            mapId={map.id}
            container={canvasArea}
            popup={drawerPopup}
            inputRef={noteInput}
            readOnly={selection.generating}
            commit={commitNote}
            onClose={closeNote}
          />
        </div>
        {chat.docked && <ChatPanel onClose={closeChat} />}
      </div>
    </div>
  );
}
