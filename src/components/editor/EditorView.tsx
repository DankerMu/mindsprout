import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { findNode, visibleIds } from '../../contexts/map/application/editor-store/selection';
import { MindMapCanvas } from '../canvas/MindMapCanvas';
import { NotePanel } from '../canvas/NotePanel';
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
import { ChatDrawer, ChatDrawerBackdrop, ChatPanel, chatDrawerEntry } from './ChatPanel';
import { selectMap, useEditorStore, useEditorStoreApi } from './EditorSession';
import { ImportDialog } from './ImportDialog';
import { useNarrowViewport } from './narrow-viewport';
import { NoticeOverlay } from './NoticeOverlay';
import { SaveStatus } from './SaveStatus';
import { TopicForm } from './TopicForm';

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

// The editor page body (design "Fixture — issue #16"): a header with the map title, never the
// primary root text, and the canvas over the store's map. data-testid="map-editor-ready" and
// data-testid="editor-title" are read by the e2e walks and later tasks. The topic form sits in
// flow between the header and the canvas; Stop shows for the whole generation, including after
// the form is gone ("Issue #310 Fixture Triage"). The body is a row: the canvas area, which keeps
// the note card and the notice overlay (design D11), then the chat panel while it is open (design
// D12).
// The header (design D9, task 6.4) holds, in order: the back link, the title, the save status
// (SaveStatus, task 6.3), the AI status place, 对话, then the `header` prop, which is the
// session menu's place. The slot other capabilities fill sits between the AI status and 对话; it
// has no content yet, so no element is rendered for it until its first control lands. The title
// alone takes the free width, keeps at least 5rem and truncates; the other items never wrap or
// shrink, and the save status and the AI status place keep their size in every state, so nothing
// else in the header moves when a save or a session starts or ends. When the row has no room for
// the header prop (the session menu, whose own layout is task 4.2) it moves to a second row
// instead of pushing the header past the window or squeezing the title away; at 1280 px
// everything is one row.
// Below 640 px (design D13, task 10.2), when the caller supplies `overflowItems`, 对话 and the
// header prop are hidden and a 更多 trigger closes the row; its menu holds 对话 and then the
// overflow items, which present the header prop's controls. Without overflow items the header has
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
// Below 640 px (design D13, task 10.3a) the open chat panel is a drawer over the canvas area
// instead of docked beside it. The canvas and the note card sit in a box-less (`contents`) wrapper
// that is inert while the drawer is open; the notice stays outside it and above the drawer. The
// topic form below the header row is part of the canvas area too, and is inert as well. A
// transparent backdrop over each of the two closes the drawer on a press, which therefore reaches
// nothing else. The header row is outside the canvas area and stays operable.
export interface EditorHeaderSlots {
  header?: ReactNode;
  overflowItems?: ReactNode;
  headerAlert?: ReactNode;
}

// The header's end: the header prop, the 更多 menu when there are overflow items, and the alert
// line.
function HeaderEnd({
  header,
  overflowItems,
  headerAlert,
  toggleChat,
}: EditorHeaderSlots & { toggleChat: () => void }) {
  return (
    <>
      {overflowItems === undefined ? (
        header
      ) : (
        <>
          <div className="contents max-sm:hidden">{header}</div>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button className="sm:hidden" />}>
              更多
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={toggleChat}>对话</DropdownMenuItem>
              {overflowItems}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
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
  const [noteFocusRequest, setNoteFocusRequest] = useState<{
    mapId: string;
    target: string;
  } | null>(null);
  const consumedNoteFocusRequest = useRef<typeof noteFocusRequest>(null);
  const [importRequest, setImportRequest] = useState<ImportRequest | null>(null);
  const canvasArea = useRef<HTMLDivElement>(null);
  const chatDrawer = useRef<HTMLDivElement>(null);
  const chat = chatPlacement(selection.chatOpen, useNarrowViewport());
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
  // While the chat drawer is open the canvas is inert and takes no focus, so the header Stop hands
  // it into the drawer instead, where Escape still closes it.
  function focusAfterStop(): void {
    if (chat.drawer) chatDrawerEntry(chatDrawer.current)?.focus();
    else focusCanvas();
  }
  function toggleChat(): void {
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
    <div data-testid="map-editor-ready" className="fixed inset-0 flex h-dvh flex-col">
      <title>{tabTitle(map.title)}</title>
      <header className="flex flex-none flex-wrap items-center gap-x-2 border-b border-border px-2 py-2 sm:gap-x-3 sm:px-4">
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
          className="flex h-8 shrink-0 items-center justify-end gap-2 text-sm whitespace-nowrap max-sm:empty:hidden sm:w-48"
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
        <Button
          aria-pressed={selection.chatOpen}
          className={cn(overflowItems !== undefined && 'max-sm:hidden')}
          onClick={toggleChat}
        >
          对话
        </Button>
        <HeaderEnd
          header={header}
          overflowItems={overflowItems}
          headerAlert={headerAlert}
          toggleChat={toggleChat}
        />
      </header>
      <TopicForm
        inert={chat.drawer}
        cover={<ChatDrawerBackdrop open={chat.drawer} onClose={closeChat} />}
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
          <div className="contents" inert={chat.drawer}>
            <MindMapCanvas
              map={map}
              selection={selection}
              titleEditing={titleEditing}
              history={selection}
              deletion={selection}
              menu={{
                getState: store.getState,
                requestNoteFocus: (target) => {
                  setNoteFocusRequest({ mapId: map.id, target });
                },
                requestImport: (target) => {
                  setImportRequest((previous) => ({
                    mapId: map.id,
                    target,
                    key: (previous?.key ?? 0) + 1,
                  }));
                },
              }}
              drag={{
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
            {noteNode !== undefined && (
              <NotePanel
                key={JSON.stringify([map.id, noteNode.id])}
                node={noteNode}
                inputRef={noteInput}
                readOnly={selection.generating}
                onCommit={(note) => {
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
                }}
              />
            )}
          </div>
          <ChatDrawerBackdrop open={chat.drawer} onClose={closeChat} />
          <ChatDrawer
            open={chat.drawer}
            container={canvasArea}
            popup={chatDrawer}
            onClose={closeChat}
          />
        </div>
        {chat.docked && <ChatPanel onClose={closeChat} />}
      </div>
    </div>
  );
}
