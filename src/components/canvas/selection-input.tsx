import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import {
  findNode,
  parentOf,
  visibleIds,
} from '../../contexts/map/application/editor-store/selection';
import { toggleCollapseOp } from '../../contexts/map/application/menu/menu';
import type { MindMap, NodeId } from '../../contexts/map/domain/types';

export type CanvasSelection = Pick<
  EditorState,
  | 'selectedIds'
  | 'primaryId'
  | 'editing'
  | 'select'
  | 'toggleSelect'
  | 'setSelection'
  | 'selectAll'
  | 'clearSelection'
  | 'generating'
  | 'aiUnavailable'
  | 'grow'
>;

export type CanvasHistory = Pick<
  EditorState,
  'undo' | 'redo' | 'canUndo' | 'canRedo' | 'editing' | 'generating'
>;

export type CanvasDeletion = Pick<EditorState, 'deleteSelection'>;

export function handleDeletionKey(
  event: KeyboardEvent,
  selection: CanvasSelection,
  controls: CanvasDeletion | undefined,
): void {
  if (controls === undefined || (event.key !== 'Delete' && event.key !== 'Backspace')) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (selection.generating) return;
  if (selectionBlocked(selection, event.target, isCompositionKey(event))) return;
  event.preventDefault();
  controls.deleteSelection();
}

export function handleHistoryKey(
  event: KeyboardEvent,
  selection: CanvasSelection,
  controls: CanvasHistory | undefined,
): void {
  if (controls === undefined || event.altKey || !(event.ctrlKey || event.metaKey)) return;
  if (event.key.toLowerCase() !== 'z' || selection.generating) return;
  if (selectionBlocked(selection, event.target, isCompositionKey(event))) return;
  event.preventDefault();
  if (event.shiftKey) controls.redo();
  else controls.undo();
}

function isCommandKey(event: KeyboardEvent, key: string): boolean {
  return (
    event.key === key &&
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    !event.repeat
  );
}

export function shortcutOverlayOpen(): boolean {
  // A portal may already be open before it takes focus. Nonmodal drawers are not dialogs here.
  return (
    document.querySelector(
      '[role="menu"], [data-slot="dialog-content"], [data-slot="alert-dialog-content"]',
    ) !== null
  );
}

function editingShortcutBlocked(event: KeyboardEvent, state: EditorState): boolean {
  return (
    state.generating ||
    state.restoring ||
    selectionBlocked(state, event.target, isCompositionKey(event)) ||
    shortcutOverlayOpen()
  );
}

export function handleCollapseKey(
  event: KeyboardEvent,
  readStore: () => EditorState | undefined,
): void {
  if (!isCommandKey(event, '.')) return;
  const state = readStore();
  if (!state?.map || state.selectedIds.length !== 1 || editingShortcutBlocked(event, state)) return;
  const id = state.selectedIds[0];
  if (id === undefined || !findNode(state.map, id)?.children.length) return;
  event.preventDefault();
  state.dispatch(toggleCollapseOp(state.map, id));
}

function isNoteKey(event: KeyboardEvent): boolean {
  return (
    event.key === 'Enter' &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.repeat
  );
}

export function handleNoteKey(
  event: KeyboardEvent,
  readStore: () => EditorState | undefined,
  requestNoteFocus: ((id: NodeId) => void) | undefined,
): void {
  if (!requestNoteFocus || !isNoteKey(event)) return;
  const state = readStore();
  if (!state || editingShortcutBlocked(event, state)) return;
  const id = state.selectedIds.length === 1 ? state.selectedIds[0] : undefined;
  if (id === undefined) return;
  // 编辑备注 first selects its target. This target is already the only selection.
  event.preventDefault();
  requestNoteFocus(id);
}

export function handleGrowKey(
  event: KeyboardEvent,
  map: MindMap,
  selection: CanvasSelection,
  controls: Pick<EditorState, 'grow'> | undefined,
): void {
  if (!isCommandKey(event, 'Enter')) return;
  if (controls === undefined || selection.generating || selection.aiUnavailable) return;
  if (selectionBlocked(selection, event.target, isCompositionKey(event))) return;
  if (selection.selectedIds.length !== 1) return;
  const id = selection.selectedIds[0];
  if (id === undefined || !visibleIds(map).includes(id)) return;
  event.preventDefault();
  void controls.grow('expand', id);
}

function firstChild(map: MindMap, id: NodeId): NodeId | undefined {
  const node = findNode(map, id);
  return node?.collapsed === true ? undefined : node?.children[0]?.id;
}

function arrowTarget(map: MindMap, id: NodeId, key: string): NodeId | undefined {
  if (key === 'ArrowRight') return firstChild(map, id);
  const parent = parentOf(map.roots, id);
  if (key === 'ArrowLeft') return parent?.id;
  const siblings = parent?.children;
  if (siblings === undefined) return undefined;
  const index = siblings.findIndex((sibling) => sibling.id === id);
  return siblings[index + (key === 'ArrowUp' ? -1 : 1)]?.id;
}

function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !==
      null
  );
}

export function selectionBlocked(
  selection: CanvasSelection,
  target: EventTarget | null,
  composing = false,
): boolean {
  return (
    selection.editing !== null ||
    composing ||
    isTextField(target) ||
    isTextField(document.activeElement)
  );
}

function selectionCommand(event: KeyboardEvent): 'all' | 'clear' | 'navigate' | undefined {
  if (event.altKey || event.shiftKey) return undefined;
  if (event.ctrlKey || event.metaKey) return event.key.toLowerCase() === 'a' ? 'all' : undefined;
  if (event.key === 'Escape') return 'clear';
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return 'navigate';
  return undefined;
}

export function handleSelectionKey(
  event: KeyboardEvent,
  map: MindMap,
  selection: CanvasSelection,
): void {
  if (selectionBlocked(selection, event.target, event.isComposing)) return;
  const command = selectionCommand(event);
  if (command === undefined) return;
  event.preventDefault();
  if (command === 'all') selection.selectAll();
  else if (command === 'clear') selection.clearSelection();
  else if (selection.primaryId !== null) {
    const target = arrowTarget(map, selection.primaryId, event.key);
    if (target !== undefined) selection.select(target);
  }
}

function isCreationKey(event: KeyboardEvent): boolean {
  return (
    (event.key === 'Tab' || event.key === 'Enter') &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.repeat &&
    !(event.target instanceof HTMLButtonElement)
  );
}

export function isCompositionKey(event: KeyboardEvent): boolean {
  return (
    event.isComposing ||
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- decisions/implemented/bug-fix/0010-webkit-ime-keycode-compatibility.md
    event.keyCode === 229
  );
}

export function handleCreationKey(
  event: KeyboardEvent,
  map: MindMap,
  selection: CanvasSelection,
  controls: Pick<EditorState, 'createNode'> | undefined,
): void {
  if (!isCreationKey(event) || controls === undefined || selection.generating) return;
  if (selectionBlocked(selection, event.target, isCompositionKey(event))) return;
  if (selection.selectedIds.length !== 1) return;
  const id = selection.selectedIds[0];
  if (id === undefined || !visibleIds(map).includes(id)) return;
  event.preventDefault();
  const parent = event.key === 'Enter' ? parentOf(map.roots, id) : undefined;
  if (parent === undefined) controls.createNode(id);
  else controls.createNode(parent.id, parent.children.findIndex((child) => child.id === id) + 1);
}
