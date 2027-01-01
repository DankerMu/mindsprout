'use client';

import '@xyflow/react/dist/style.css';
import {
  getViewportForBounds,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useKeyPress,
  useReactFlow,
  useStore,
  type ColorMode,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react';
import { useTheme } from 'next-themes';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  contentBounds,
  layoutForest,
  type ContentBounds,
  type ForestLayout,
  type NodeSize,
} from '../../contexts/map/application/layout/layout-forest';
import type { MindMap, NodeId, Position } from '../../contexts/map/domain/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';
import { CollapseStoreContext } from './CollapseControl';
import { toFlowElements, type MindFlowNode } from './flow-elements';
import { MindNodeView, NodeMeasurerContext, type NodeMeasurer } from './MindNodeView';
import { mergeNodeSizes, type NodeMeasurement } from './node-sizes';
import {
  handleCollapseKey,
  handleCreationKey,
  handleDeletionKey,
  handleGrowKey,
  handleHistoryKey,
  handleNoteKey,
  handleSelectionKey,
  selectionBlocked,
  type CanvasDeletion,
  type CanvasHistory,
  type CanvasSelection,
} from './selection-input';
import { HistoryToolbar } from './HistoryToolbar';
import { useRubberBand } from './rubber-band';
import { handleTitleKey, TitleEditingContext, type CanvasEditing } from './InlineTitleInput';
import { useNodeDrag, type CanvasDrag } from './node-drag';
import { useContextMenu, type CanvasMenu } from './ContextMenu';

// Geometry remains a projection of the map and measured sizes; selection is supplied by the
// editor session. React Flow never writes selection or tree changes back into the map.

// Module-level so React Flow never sees a new nodeTypes object (its error002).
const NODE_TYPES: NodeTypes = { mindNode: MindNodeView };
// Middle button only; Space+drag keeps React Flow's default Space activation key (design D10).
const PAN_BUTTONS = [1];
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
const FIT_PADDING = 0.1;
const EDIT_PADDING = 16;
const CANVAS_BACKGROUND = '[--xy-background-color:var(--background)]';
// React Flow's dark edge stroke (#3e3e3e) all but vanishes on the dark background. Only the plain
// stroke is set: edges are never selected (elementsSelectable is false, edges carry no `selected`)
// and no connection line is drawn (nodesConnectable is false, every handle is unconnectable).
const CANVAS_EDGES = '[--xy-edge-stroke:var(--muted-foreground)]';

type NodeSizes = ReadonlyMap<NodeId, NodeSize>;

// Old Safari (< 15.4) delivers entries without borderBoxSize, although the DOM type always has it.
interface ObservedBox {
  borderBoxSize?: readonly ResizeObserverSize[];
}

// The border box; offsetWidth/offsetHeight are the same box when the entry lacks borderBoxSize.
// Never getBoundingClientRect: it scales with the zoom.
function measurementOf(id: NodeId, entry: ObservedBox, element: HTMLElement): NodeMeasurement {
  const box = entry.borderBoxSize?.[0];
  if (box === undefined) return { id, width: element.offsetWidth, height: element.offsetHeight };
  return { id, width: box.inlineSize, height: box.blockSize };
}

// One ResizeObserver per canvas, shared by every node. Created on the first registration, which
// runs in the browser only (a ref callback), so server rendering never constructs one. After
// disconnect() it can observe again, as StrictMode's simulated remount needs.
class SharedNodeObserver implements NodeMeasurer {
  private observer: ResizeObserver | undefined;
  private readonly registered = new Map<Element, { id: NodeId; element: HTMLElement }>();
  private readonly elements = new Map<NodeId, HTMLElement>();

  constructor(private readonly onBatch: (batch: NodeMeasurement[]) => void) {}

  private instance(): ResizeObserver {
    this.observer ??= new ResizeObserver((entries) => {
      this.onBatch(entries.flatMap((entry) => this.measure(entry)));
    });
    return this.observer;
  }

  // A late entry for a node that has since unregistered is dropped.
  private measure(entry: ResizeObserverEntry): NodeMeasurement[] {
    const node = this.registered.get(entry.target);
    return node === undefined ? [] : [measurementOf(node.id, entry, node.element)];
  }

  observe(id: NodeId, element: HTMLElement): void {
    this.registered.set(element, { id, element });
    this.elements.set(id, element);
    this.instance().observe(element);
  }

  unobserve(element: HTMLElement): void {
    const node = this.registered.get(element);
    if (node !== undefined) this.elements.delete(node.id);
    this.registered.delete(element);
    this.instance().unobserve(element);
  }

  elementOf(id: NodeId): HTMLElement | undefined {
    return this.elements.get(id);
  }

  disconnect(): void {
    this.observer?.disconnect();
  }
}

function useMeasuredLayout(map: MindMap) {
  const [sizes, setSizes] = useState<NodeSizes>(() => new Map());
  const [measurer] = useState(
    () =>
      new SharedNodeObserver((batch) => {
        setSizes((current) => mergeNodeSizes(current, batch));
      }),
  );
  useEffect(
    () => () => {
      measurer.disconnect();
    },
    [measurer],
  );
  const direction = map.layout ?? 'LR';
  const layout = useMemo(
    () => layoutForest(map, { direction, nodeSize: sizes }),
    [map, direction, sizes],
  );
  return { direction, layout, sizes, measurer };
}

function rectOf({ minX, minY, maxX, maxY }: ContentBounds) {
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function revealOffset(start: number, size: number, span: number): number {
  const min = EDIT_PADDING - start;
  const max = span - EDIT_PADDING - start - size;
  // If the box cannot fit at this zoom, center it without changing zoom.
  return min > max ? (min + max) / 2 : Math.min(Math.max(0, min), max);
}

function revealNode(
  flow: ReactFlowInstance,
  canvas: NodeSize,
  position: Position,
  box: NodeSize,
): void {
  const viewport = flow.getViewport();
  const left = position.x * viewport.zoom + viewport.x;
  const top = position.y * viewport.zoom + viewport.y;
  if (Math.min(left, top, canvas.width - left - box.width, canvas.height - top - box.height) >= 0)
    return;

  const dx = revealOffset(left, box.width, canvas.width);
  const dy = revealOffset(top, box.height, canvas.height);
  if (dx || dy) void flow.setViewport({ ...viewport, x: viewport.x + dx, y: viewport.y + dy });
}

type PendingFit = 'opening' | 'switch' | null;

function ViewportControls({
  nodes,
  layout,
  editId,
  measurer,
  pendingFitRef,
  direction,
}: {
  nodes: readonly MindFlowNode[];
  layout: ForestLayout;
  editId: NodeId | undefined;
  measurer: SharedNodeObserver;
  pendingFitRef: RefObject<PendingFit>;
  direction: NonNullable<MindMap['layout']>;
}) {
  const bounds = useMemo(() => contentBounds(layout), [layout]);
  const flow = useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const fit = useCallback(
    (maxZoom: number, minZoom = MIN_ZOOM) => {
      if (bounds === undefined || !flow.viewportInitialized || !width || !height) return false;
      void flow.setViewport(
        getViewportForBounds(rectOf(bounds), width, height, minZoom, maxZoom, FIT_PADDING),
      );
      return true;
    },
    [bounds, flow, width, height],
  );
  const previousDirection = useRef(direction);
  useLayoutEffect(() => {
    if (previousDirection.current !== direction) {
      previousDirection.current = direction;
      pendingFitRef.current = 'switch';
    }
  }, [direction, pendingFitRef]);
  useLayoutEffect(() => {
    if (editId !== undefined) pendingFitRef.current = null;
    if (!pendingFitRef.current || nodes.some((node) => node.measured === undefined)) return;
    if (pendingFitRef.current === 'opening') {
      if (fit(1, nodes.length === 1 ? 1 : MIN_ZOOM)) pendingFitRef.current = null;
      return;
    }

    // An existing node id can acquire a different wrapped size on the same
    // commit. Let ResizeObserver publish that batch before fitting. A newer
    // projection, map replacement or unmount cancels the old frame.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (pendingFitRef.current && fit(1)) pendingFitRef.current = null;
      });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [editId, fit, pendingFitRef, nodes]);
  useEffect(() => {
    if (editId === undefined || !flow.viewportInitialized || !width || !height) return;
    const position = layout.positions.get(editId);
    // Editing can resize the box before the observer publishes the next layout.
    const box = measurer.elementOf(editId)?.getBoundingClientRect();
    if (position !== undefined && box?.width && box.height)
      revealNode(flow, { width, height }, position, box);
  }, [editId, flow, width, height, layout, measurer]);

  return (
    <Button
      type="button"
      disabled={bounds === undefined}
      onClick={() => {
        if (fit(MAX_ZOOM)) pendingFitRef.current = null;
      }}
    >
      适应画布
    </Button>
  );
}

// After a generation, focus sits on body: 生成, 停止生成 or the whole topic form unmounted under
// it, and Cmd/Ctrl+Z dies on body because the history keys are canvas-scoped ("Issue #343 Fixture
// Triage"). On generating true -> false, an effect (after the commit removed the button) hands
// focus to the region, unless the user has moved it elsewhere on purpose.
function useFocusAfterGeneration(generating: boolean): RefObject<HTMLDivElement | null> {
  const region = useRef<HTMLDivElement>(null);
  const wasGenerating = useRef(generating);
  useEffect(() => {
    const ended = wasGenerating.current && !generating;
    wasGenerating.current = generating;
    const active = document.activeElement;
    if (ended && (active === null || active === document.body))
      region.current?.focus({ preventScroll: true });
  }, [generating]);
  return region;
}

// A stable reader of the menu's editor store for the collapse controls: EditorView passes a new menu
// object on every render, and a changing context value would re-render every memoized node. It
// reads nothing while Space holds the hand-pan, as the canvas's other pointer input is blocked then.
function useStoreReader(menu: CanvasMenu | undefined, space: boolean) {
  const live = useRef({ menu, space });
  useLayoutEffect(() => {
    live.current = { menu, space };
  }, [menu, space]);
  return useCallback(() => (live.current.space ? undefined : live.current.menu?.getState()), []);
}

// next-themes resolves the theme on the client only; until then React Flow follows the system.
function colorModeOf(resolvedTheme: string | undefined): ColorMode {
  if (resolvedTheme === 'dark' || resolvedTheme === 'light') return resolvedTheme;
  return 'system';
}

interface CanvasProps {
  map: MindMap;
  selection?: CanvasSelection | undefined;
  titleEditing?: CanvasEditing | undefined;
  history?: CanvasHistory | undefined;
  deletion?: CanvasDeletion | undefined;
  drag?: CanvasDrag | undefined;
  menu?: CanvasMenu | undefined;
}

function CanvasView({ map, selection, titleEditing, history, deletion, drag, menu }: CanvasProps) {
  const colorMode = colorModeOf(useTheme().resolvedTheme);
  const composing = useRef(false);
  const region = useFocusAfterGeneration(selection?.generating === true);
  const pendingFitRef = useRef<PendingFit>('opening');
  const cancelFit = useCallback(() => {
    pendingFitRef.current = null;
  }, []);
  const onNavigation = useCallback(
    (event: MouseEvent | TouchEvent | null) => {
      if (event instanceof Event) cancelFit();
    },
    [cancelFit],
  );
  const space = useKeyPress('Space', {
    target: typeof window === 'undefined' ? null : window,
  });
  const { direction, layout, sizes, measurer } = useMeasuredLayout(map);
  const { nodes, edges } = useMemo(() => {
    const elements = toFlowElements(map, layout, sizes);
    const selected = new Set(selection?.selectedIds);
    for (const node of elements.nodes) node.selected = selected.has(node.id);
    return elements;
  }, [map, layout, sizes, selection?.selectedIds]);
  const contextMenu = useContextMenu(map, layout.positions, menu);
  const readStore = useStoreReader(menu, space);
  const blocked = (target: EventTarget | null) =>
    selection === undefined || space || selectionBlocked(selection, target, composing.current);
  const { onMouseDownCapture, ...dragView } = useNodeDrag(
    map,
    layout,
    nodes,
    selection,
    drag,
    blocked,
    cancelFit,
  );
  const { rectangle, ...rubberBand } = useRubberBand(layout, blocked, (ids) =>
    selection?.setSelection(ids),
  );
  return (
    <NodeMeasurerContext value={measurer}>
      <CollapseStoreContext value={readStore}>
        <TitleEditingContext value={titleEditing}>
          <div
            ref={region}
            role="region"
            aria-label="思维导图画布"
            tabIndex={0}
            style={{ width: '100%', height: '100%', position: 'relative' }}
            {...rubberBand}
            onMouseDownCapture={space ? undefined : onMouseDownCapture}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDownCapture={(event) => {
              if (event.target instanceof Element && event.target.closest('[role="menu"]')) return;
              if (selection !== undefined && !composing.current) {
                handleSelectionKey(event.nativeEvent, map, selection);
                handleCollapseKey(event.nativeEvent, readStore);
                handleNoteKey(event.nativeEvent, readStore, menu?.requestNoteFocus);
                handleGrowKey(event.nativeEvent, map, selection, selection);
                handleTitleKey(event.nativeEvent, selection, titleEditing);
                handleCreationKey(event.nativeEvent, map, selection, titleEditing);
                handleHistoryKey(event.nativeEvent, selection, history);
                handleDeletionKey(event.nativeEvent, selection, deletion);
              }
            }}
            onBlur={() => {
              composing.current = false;
            }}
          >
            <ReactFlow
              {...dragView}
              colorMode={colorMode}
              // The canvas paints the page tokens; React Flow's dark mode would paint its own #141414.
              className={cn(CANVAS_BACKGROUND, CANVAS_EDGES, dragView.className)}
              onMoveStart={onNavigation}
              onMove={onNavigation}
              edges={edges}
              nodeTypes={NODE_TYPES}
              nodesDraggable={dragView.nodesDraggable && !space}
              nodeDragThreshold={
                0 /* Capture the grab offset at pointer-down, not the first move. */
              }
              nodesConnectable={false}
              elementsSelectable={false}
              // An edge offers no action, so a Tab stop on it only stalls keyboard travel (design D8).
              edgesFocusable={false}
              disableKeyboardA11y
              deleteKeyCode={null}
              selectionKeyCode={null}
              multiSelectionKeyCode={null}
              onNodeContextMenu={(event, node) => {
                if (blocked(event.target)) return;
                contextMenu.open(event, node.id);
              }}
              onNodeClick={(event, node) => {
                if (
                  selection === undefined ||
                  space ||
                  selectionBlocked(selection, event.target, composing.current)
                )
                  return;
                if (event.shiftKey) selection.toggleSelect(node.id);
                else selection.select(node.id);
                event.currentTarget.closest<HTMLElement>('[role="region"]')?.focus();
              }}
              onNodeDoubleClick={(event, node) => {
                if (titleEditing === undefined || selection === undefined || space) return;
                if (selection.generating) return;
                if (selectionBlocked(selection, event.target, composing.current)) return;
                titleEditing.startEdit(node.id);
              }}
              minZoom={MIN_ZOOM}
              maxZoom={MAX_ZOOM}
              panOnDrag={PAN_BUTTONS}
              zoomOnDoubleClick={titleEditing === undefined}
            >
              {/* NoticeOverlay reserves 224 px for this toolbar; the notice-overlay e2e guards it. */}
              <Panel position="top-right" className="flex gap-1">
                {history !== undefined && <HistoryToolbar controls={history} />}
                <ViewportControls
                  nodes={nodes}
                  layout={layout}
                  editId={titleEditing?.editing?.id}
                  measurer={measurer}
                  pendingFitRef={pendingFitRef}
                  direction={direction}
                />
              </Panel>
            </ReactFlow>
            {contextMenu.menu}
            {rectangle !== null && (
              <div
                aria-hidden="true"
                className="border border-primary bg-primary/15"
                style={{ ...rectangle, position: 'absolute', pointerEvents: 'none' }}
              />
            )}
          </div>
        </TitleEditingContext>
      </CollapseStoreContext>
    </NodeMeasurerContext>
  );
}

export function MindMapCanvas({
  map,
  selection,
  titleEditing,
  history,
  deletion,
  drag,
  menu,
}: CanvasProps) {
  return (
    <ReactFlowProvider key={map.id}>
      <CanvasView
        map={map}
        selection={selection}
        titleEditing={titleEditing}
        history={history}
        deletion={deletion}
        drag={drag}
        menu={menu}
      />
    </ReactFlowProvider>
  );
}
