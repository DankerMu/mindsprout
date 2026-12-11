import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  SESSION_EXPIRED,
  type EditorState,
} from '../../contexts/map/application/editor-store/editor-store';
import { findNode, visibleIds } from '../../contexts/map/application/editor-store/selection';
import { MindMapCanvas } from '../canvas/MindMapCanvas';
import { NotePanel } from '../canvas/NotePanel';
import { NoticeToast } from '../NoticeToast';
import { ChatPanel } from './ChatPanel';
import { selectMap, useEditorStore, useEditorStoreApi } from './EditorSession';
import styles from './EditorView.module.css';
import { ImportDialog } from './ImportDialog';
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

// The editor page body (design "Fixture — issue #16"): a header with the map title, never the
// primary root text, and the canvas over the store's map. data-testid="map-editor-ready" and
// data-testid="editor-title" are read by the e2e walks and later tasks. The topic form sits in
// flow between the header and the canvas; Stop shows for the whole generation, including after
// the form is gone ("Issue #310 Fixture Triage"). The body is a row: the canvas area, which keeps
// the note card, then the chat panel while it is open (design D12).
export function EditorView({ header }: { header?: ReactNode }) {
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
  // Every close of the import dialog, submitted or not, and the header Stop hand focus to the
  // canvas, so the session's end leaves it there and Cmd/Ctrl+Z reaches the history keys.
  function focusCanvas(): void {
    canvasArea.current?.querySelector<HTMLElement>('[role="region"]')?.focus();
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
    <div data-testid="map-editor-ready" className={styles.editor}>
      <header className={styles.header}>
        <Link href="/">返回导图列表</Link>
        <h1 data-testid="editor-title" className={styles.title}>
          {map.title}
        </h1>
        {header}
        <button
          type="button"
          aria-pressed={selection.chatOpen}
          onClick={() => {
            const current = store.getState();
            current.setChatOpen(!current.chatOpen);
          }}
        >
          对话
        </button>
        {selection.generating && (
          <button
            type="button"
            onClick={() => {
              focusCanvas();
              store.getState().stopGeneration();
            }}
          >
            停止生成
          </button>
        )}
      </header>
      <TopicForm />
      {importRequest !== null && (
        <ImportDialog
          key={importRequest.key}
          onSubmit={closeImport}
          onCancel={() => {
            closeImport();
          }}
        />
      )}
      <NoticeToast
        notice={selection.notice}
        onDismiss={() => {
          selection.clearNotice();
        }}
      />
      {selection.notice === SESSION_EXPIRED && (
        <a href="/login?next=%2F" target="_blank" rel="noopener noreferrer">
          重新登录
        </a>
      )}
      <div className={styles.body}>
        <div ref={canvasArea} className={styles.canvas}>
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
        {selection.chatOpen && <ChatPanel />}
      </div>
    </div>
  );
}
