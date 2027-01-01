import { act, fireEvent, render, screen } from '@testing-library/react';
import { Activity, Profiler, StrictMode, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useStore } from 'zustand';
import { setTimeout as delay } from 'node:timers/promises';
import {
  borderBoxEntry,
  canvasObserverOf,
  failOnConsoleNoise,
  installControllableResizeObservers,
  mindNodeElement,
  nodeWrapper,
  reactFlowNodeObserverOf,
  renderedPosition,
  sizedWrapperEntry,
  viewportTransform,
} from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { createEditorStore } from '../../contexts/map/application/editor-store/editor-store';
import {
  DEFAULT_GAP,
  estimateNodeSize,
  layoutForest,
} from '../../contexts/map/application/layout/layout-forest';
import type { MindMap } from '../../contexts/map/domain/types';
import { EditorSession, selectMap } from '../editor/EditorSession';
import { EditorView } from '../editor/EditorView';
import { ThemeProvider } from 'next-themes';
import { MindMapCanvas } from './MindMapCanvas';
import { CANVAS_MOTION } from './node-drag';

// Seam: MindMapCanvas through Testing Library in jsdom (design "Fixture — issue #15"). React Flow
// runs unmocked; a controllable ResizeObserver stands in for the browser's measurement, and
// rendered positions are read back from React Flow's node wrapper transforms.

failOnConsoleNoise();
const observers = installControllableResizeObservers();

afterEach(() => {
  vi.restoreAllMocks();
});

function sizeCanvas(width: number, height: number): void {
  // React Flow sizes the viewport from its zoom pane's offsetWidth/offsetHeight.
  for (const [property, size] of [
    ['offsetWidth', width],
    ['offsetHeight', height],
  ] as const) {
    vi.spyOn(HTMLElement.prototype, property, 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('react-flow__renderer') ? size : 0;
    });
  }
}

function dragViewport(pane: Element, button: number, dx: number): void {
  // jsdom rejects Vitest's proxied window as the MouseEvent's view; d3 needs it to follow the drag.
  for (const [target, type, clientX] of [
    [pane, 'mousedown', 10],
    [window, 'mousemove', 10 + dx],
    [window, 'mouseup', 10 + dx],
  ] as const) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button, clientX });
    Object.defineProperty(event, 'view', { value: window });
    fireEvent(target, event);
  }
}

// r ─ a: a's column starts after r's width plus the gap.
function rootWithChild(fields: Parameters<typeof node>[2] = {}): MindMap {
  return mapOf(node('r', [node('a')], fields));
}

const ESTIMATED_X = estimateNodeSize('R').width + DEFAULT_GAP;

describe.each([
  ['plain', (element: ReactElement) => element],
  ['StrictMode', (element: ReactElement) => <StrictMode>{element}</StrictMode>],
])('MindMapCanvas measured feedback (%s)', (_mode, wrap) => {
  // The same element tree on every render, so a rerender updates the canvas, never remounts it.
  function renderMeasured(map: MindMap) {
    const onRender = vi.fn();
    const tree = (current: MindMap) =>
      wrap(
        <Profiler id="canvas" onRender={onRender}>
          <MindMapCanvas map={current} />
        </Profiler>,
      );
    const view = render(tree(map));
    return {
      onRender,
      rerender: (next: MindMap) => {
        view.rerender(tree(next));
      },
      unmount: view.unmount,
    };
  }

  it('lays out with the estimate first, then with the measured width', () => {
    renderMeasured(rootWithChild());
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull();
    expect(fireEvent.keyDown(screen.getByRole('region'), { key: 'z', ctrlKey: true })).toBe(true);

    expect(renderedPosition('a').x).toBe(ESTIMATED_X);

    canvasObserverOf(observers()).fire([borderBoxEntry(mindNodeElement('r'), 300, 32)]);

    expect(renderedPosition('a').x).toBe(300 + DEFAULT_GAP);
  });

  it('commits at most once for three identical batches', () => {
    const { onRender } = renderMeasured(rootWithChild());
    const canvas = canvasObserverOf(observers());
    const batch = [borderBoxEntry(mindNodeElement('r'), 300, 32)];
    canvas.fire(batch);
    const commits = onRender.mock.calls.length;

    canvas.fire(batch);
    canvas.fire(batch);
    canvas.fire(batch);

    expect(onRender.mock.calls.length - commits).toBeLessThanOrEqual(1);
  });

  it('shares one observer that observes every rendered node', () => {
    renderMeasured(rootWithChild());

    const canvas = canvasObserverOf(observers());

    expect(canvas.observed).toStrictEqual(new Set([mindNodeElement('r'), mindNodeElement('a')]));
  });

  it('falls back to offsetWidth/offsetHeight when an entry has no borderBoxSize', () => {
    renderMeasured(rootWithChild());
    const element = mindNodeElement('r');
    Object.defineProperty(element, 'offsetWidth', { configurable: true, value: 200 });
    Object.defineProperty(element, 'offsetHeight', { configurable: true, value: 32 });

    canvasObserverOf(observers()).fire([{ target: element }]);

    expect(renderedPosition('a').x).toBe(200 + DEFAULT_GAP);
  });

  it('ignores a late entry for a node it no longer observes', () => {
    // r ─ a ─ b: b's column depends on a's width.
    const chain = (collapsed: boolean) => mapOf(node('r', [node('a', [node('b')])], { collapsed }));
    const { rerender } = renderMeasured(chain(false));
    const canvas = canvasObserverOf(observers());
    const staleElement = mindNodeElement('a');
    rerender(chain(true));

    canvas.deliver([borderBoxEntry(staleElement, 900, 32)]);
    rerender(chain(false));

    expect(renderedPosition('b').x).toBe(
      estimateNodeSize('R').width + DEFAULT_GAP + estimateNodeSize('A').width + DEFAULT_GAP,
    );
  });

  it('unobserves a node that stops rendering, and disconnects on unmount', () => {
    const { rerender, unmount } = renderMeasured(rootWithChild());
    const canvas = canvasObserverOf(observers());
    const childElement = mindNodeElement('a');

    rerender(rootWithChild({ collapsed: true }));

    expect(canvas.unobserved).toContain(childElement);
    expect(canvas.observed.has(childElement)).toBe(false);

    const disconnects = canvas.disconnectCalls;
    unmount();

    expect(canvas.disconnectCalls).toBe(disconnects + 1);
  });
});

describe('MindMapCanvas measured nodes', () => {
  const visibilityOf = (ids: readonly string[]) =>
    Object.fromEntries(ids.map((id) => [id, nodeWrapper(id).style.visibility]));

  it('keeps measured nodes visible when a layout change moves them (no blink)', () => {
    const view = render(<MindMapCanvas map={rootWithChild()} />);
    const measured = ['r', 'a'];
    canvasObserverOf(observers()).fire(
      measured.map((id) => borderBoxEntry(mindNodeElement(id), 100, 32)),
    );
    // React Flow measures its wrappers too, as in a browser, so without `measured` the nodes are
    // visible here and the blink shows up only after the rerender below.
    reactFlowNodeObserverOf(observers()).fire(measured.map((id) => sizedWrapperEntry(id, 100, 32)));

    expect(visibilityOf(measured)).toStrictEqual({ r: 'visible', a: 'visible' });

    const before = renderedPosition('a');
    view.rerender(<MindMapCanvas map={mapOf(node('r', [node('a'), node('b')]))} />);

    // A sibling moved a, so every node object was rebuilt.
    expect(renderedPosition('a')).not.toStrictEqual(before);
    expect(visibilityOf(measured)).toStrictEqual({ r: 'visible', a: 'visible' });
  });

  it('observes again after an Activity hides and shows the canvas', () => {
    const tree = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <MindMapCanvas map={rootWithChild()} />
      </Activity>
    );
    const view = render(tree('visible'));
    const canvas = canvasObserverOf(observers());
    const disconnects = canvas.disconnectCalls;

    view.rerender(tree('hidden'));

    // Hiding destroys the canvas's effects (disconnect) and detaches every node's ref.
    expect(canvas.disconnectCalls).toBe(disconnects + 1);
    expect(canvas.observed.size).toBe(0);

    view.rerender(tree('visible'));

    expect(canvasObserverOf(observers())).toBe(canvas);
    expect(canvas.observed).toStrictEqual(new Set([mindNodeElement('r'), mindNodeElement('a')]));

    canvas.fire([borderBoxEntry(mindNodeElement('r'), 300, 32)]);

    expect(renderedPosition('a').x).toBe(300 + DEFAULT_GAP);
  });
});

describe('MindMapCanvas view', () => {
  it('frames only the complete measurements of the current map opening', () => {
    sizeCanvas(800, 600);
    const view = render(<MindMapCanvas map={rootWithChild()} />);
    const previous = canvasObserverOf(observers());
    const oldRoot = mindNodeElement('r');
    const oldChild = mindNodeElement('a');
    const unframed = { x: 0, y: 0, zoom: 1 };
    previous.fire([borderBoxEntry(oldRoot, 600, 32)]);
    expect(viewportTransform()).toEqual(unframed);

    // The new map reuses the root ID; neither a cached width nor a late old batch can fit it.
    view.rerender(<MindMapCanvas map={{ ...mapOf(node('r')), id: 'replacement' }} />);
    previous.deliver([borderBoxEntry(oldRoot, 900, 32), borderBoxEntry(oldChild, 100, 32)]);
    expect(viewportTransform()).toEqual(unframed);

    const current = observers().find((observer) => observer.observed.has(mindNodeElement('r')));
    if (current === undefined) throw new Error('missing replacement node observer');
    current.fire([borderBoxEntry(mindNodeElement('r'), 120, 40)]);
    expect(viewportTransform()).toEqual({ x: 340, y: 280, zoom: 1 });

    current.fire([borderBoxEntry(mindNodeElement('r'), 300, 40)]);
    expect(viewportTransform()).toEqual({ x: 340, y: 280, zoom: 1 });
  });

  it.each([
    {
      gesture: 'middle-button pan',
      navigate: (pane: Element) => {
        dragViewport(pane, 1, 100);
      },
      moved: { x: 100, y: 0, zoom: 1 },
    },
    {
      gesture: 'wheel zoom',
      navigate: (pane: Element) =>
        fireEvent.wheel(pane, { deltaY: 500, clientX: 100, clientY: 80 }),
      moved: { x: 50, y: 40, zoom: 0.5 },
    },
  ])(
    'keeps a $gesture made before all nodes are measured',
    async ({ gesture, navigate, moved }) => {
      sizeCanvas(800, 600);
      const { container } = render(<MindMapCanvas map={rootWithChild()} />);
      const pane = container.querySelector('.react-flow__pane');
      if (pane === null) throw new Error('no pane');
      const observer = canvasObserverOf(observers());
      observer.fire([borderBoxEntry(mindNodeElement('r'), 120, 32)]);
      expect(viewportTransform()).toEqual({ x: 0, y: 0, zoom: 1 });

      navigate(pane);
      expect(viewportTransform()).toEqual(moved);
      observer.fire([borderBoxEntry(mindNodeElement('a'), 120, 32)]);
      expect(viewportTransform()).toEqual(moved);
      observer.fire([borderBoxEntry(mindNodeElement('r'), 300, 32)]);
      expect(viewportTransform()).toEqual(moved);

      if (gesture === 'wheel zoom') await act(() => delay(200));
    },
  );

  it.each([
    { key: 'F2', selected: 'f', x: -236, y: 0 },
    { key: 'Tab', selected: 'r', x: -268, y: 16 },
    { key: 'double-click', selected: 'f', x: -236, y: 0 },
  ])('reveals the pre-fit $key target without changing zoom', ({ key, selected, x, y }) => {
    sizeCanvas(800, 600);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('mind-node') ? new DOMRect(0, 0, 120, 32) : new DOMRect();
    });
    const map = mapOf(node('r'), node('f', [], { position: { x: 900, y: 100 } }));
    render(
      <EditorSession map={map} repository={new RecordingRepository()}>
        <EditorView />
      </EditorSession>,
    );
    const observer = canvasObserverOf(observers());
    observer.fire([borderBoxEntry(mindNodeElement('r'), 900, 32)]);
    expect(viewportTransform()).toEqual({ x: 0, y: 0, zoom: 1 });

    fireEvent.click(nodeWrapper(selected));
    if (key === 'double-click') fireEvent.doubleClick(nodeWrapper(selected));
    else fireEvent.keyDown(screen.getByRole('region', { name: '思维导图画布' }), { key });
    const editedBox = screen.getByLabelText('节点标题').closest('.mind-node');
    if (editedBox === null) throw new Error('no editing box');
    if (key === 'Tab') observer.fire([borderBoxEntry(editedBox, 120, 32)]);
    // A 120px box starting at x=900 (F2/double-click) or x=932 (Tab) ends 16px from x=800.
    expect(viewportTransform()).toEqual({ x, y, zoom: 1 });

    observer.fire([borderBoxEntry(mindNodeElement('f'), 120, 32)]);
    expect(viewportTransform()).toEqual({ x, y, zoom: 1 });
  });

  it.each([
    { width: 120, pan: -440, x: 16 },
    { width: 120, pan: -335, x: 5 },
    { width: 900, pan: -440, x: -50 },
  ])('reveals a $width px editing box from a $pan px pan at x=$x', ({ width, pan, x }) => {
    sizeCanvas(800, 600);
    const { container } = render(
      <EditorSession map={mapOf(node('r'))} repository={new RecordingRepository()}>
        <EditorView />
      </EditorSession>,
    );
    const root = mindNodeElement('r');
    canvasObserverOf(observers()).fire([borderBoxEntry(root, 120, 40)]);
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, 40));
    const region = screen.getByRole('region', { name: '思维导图画布' });
    fireEvent.keyDown(region, { key: 'a', ctrlKey: true });
    const pane = container.querySelector('.react-flow__pane');
    if (pane === null) throw new Error('no pane');
    dragViewport(pane, 1, pan);
    expect(viewportTransform()).toEqual({ x: 340 + pan, y: 280, zoom: 1 });

    fireEvent.keyDown(region, { key: 'F2' });
    expect(screen.getByRole('textbox', { name: '节点标题' })).toBe(document.activeElement);
    expect(viewportTransform()).toEqual({ x, y: 280, zoom: 1 });
    expect(renderedPosition('r')).toEqual({ x: 0, y: 0 });
  });

  it('clamps wheel zoom to 2 and 0.25', async () => {
    const { container } = render(<MindMapCanvas map={rootWithChild()} />);
    const pane = container.querySelector('.react-flow__pane');
    if (pane === null) throw new Error('no pane');

    fireEvent.wheel(pane, { deltaY: -100000 });
    expect(viewportTransform().zoom).toBe(2);

    fireEvent.wheel(pane, { deltaY: 100000 });
    expect(viewportTransform().zoom).toBe(0.25);

    // d3-zoom ends the wheel gesture on a 150 ms timer; let it run inside act.
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  });

  it('renders a floating root at its stored position and follows a move', () => {
    const at = (x: number) =>
      mapOf(node('r', [node('a')]), node('f', [node('fc')], { position: { x, y: 200 } }));
    const view = render(<MindMapCanvas map={at(300)} />);
    const primary = { r: renderedPosition('r'), a: renderedPosition('a') };

    expect(renderedPosition('f')).toStrictEqual({ x: 300, y: 200 });

    const child = renderedPosition('fc');

    view.rerender(<MindMapCanvas map={at(500)} />);

    expect(renderedPosition('f')).toStrictEqual({ x: 500, y: 200 });
    expect(renderedPosition('fc')).toStrictEqual({ x: child.x + 200, y: child.y });
    expect({ r: renderedPosition('r'), a: renderedPosition('a') }).toStrictEqual(primary);
  });

  it('fits every tree, including a far floating subtree, inside an 800×600 canvas', () => {
    sizeCanvas(800, 600);
    const primary = node('r', [node('a', [node('a1')]), node('b')]);
    const map = mapOf(
      primary,
      node('f', [node('fc', [node('fcc')])], { position: { x: 2000, y: 1000 } }),
      // A second far subtree up-left, so the bounds' minX and minY are not the primary root's.
      node('g', [node('gc')], { position: { x: -500, y: -300 } }),
    );
    const { sizes } = layoutForest(map, { direction: 'LR' });
    // The floating subtrees arrive in a rerender: the fit must use the current layout.
    const view = render(<MindMapCanvas map={mapOf(primary)} />);
    view.rerender(<MindMapCanvas map={map} />);

    fireEvent.click(screen.getByRole('button', { name: '适应画布' }));

    const { x: tx, y: ty, zoom } = viewportTransform();
    for (const [id, size] of sizes) {
      const { x, y } = renderedPosition(id);
      const left = x * zoom + tx;
      const top = y * zoom + ty;
      expect(left, `${id} left`).toBeGreaterThanOrEqual(0);
      expect(top, `${id} top`).toBeGreaterThanOrEqual(0);
      expect(left + size.width * zoom, `${id} right`).toBeLessThanOrEqual(800);
      expect(top + size.height * zoom, `${id} bottom`).toBeLessThanOrEqual(600);
    }

    canvasObserverOf(observers()).fire(
      [...sizes.keys()].map((id) => borderBoxEntry(mindNodeElement(id), 300, 32)),
    );
    expect(viewportTransform()).toEqual({ x: tx, y: ty, zoom });
  });

  it('keeps static map nodes neither draggable nor natively selectable', () => {
    render(<MindMapCanvas map={rootWithChild()} />);
    fireEvent.click(nodeWrapper('r'));
    fireEvent.keyDown(nodeWrapper('r'), { key: 'ArrowRight' });
    for (const key of ['Delete', 'Backspace']) {
      expect(fireEvent.keyDown(screen.getByRole('region'), { key })).toBe(true);
      expect(nodeWrapper('a').textContent).toBe('A');
    }
    fireEvent.pointerDown(screen.getByRole('region'), { button: 0 });

    for (const id of ['r', 'a']) {
      const wrapper = mindNodeElement(id).parentElement;
      expect(wrapper?.classList.contains('draggable'), `${id} draggable`).toBe(false);
      expect(wrapper?.classList.contains('selectable'), `${id} selectable`).toBe(false);
      expect(mindNodeElement(id).getAttribute('aria-pressed')).toBe('false');
    }
  });

  it('pans with a middle-button drag and not with a left-button drag', () => {
    const { container } = render(<MindMapCanvas map={rootWithChild()} />);
    const pane = container.querySelector('.react-flow__pane');
    if (pane === null) throw new Error('no pane');
    const start = viewportTransform();

    dragViewport(pane, 0, 100);
    expect(viewportTransform()).toStrictEqual(start);

    dragViewport(pane, 1, 100);
    expect(viewportTransform()).toStrictEqual({ ...start, x: start.x + 100 });
  });

  it('pans and zooms while a generation runs, and the generation continues', async () => {
    const source = new FakeAiSource();
    const store = createEditorStore({ generateSource: source });
    store.getState().load(mapOf(node('r')));
    function Canvas() {
      const state = useStore(store);
      return (
        <MindMapCanvas
          map={selectMap(state)}
          selection={state}
          titleEditing={state}
          history={state}
          deletion={state}
        />
      );
    }
    const { container } = render(<Canvas />);
    let done: Promise<void> = Promise.resolve();
    await act(async () => {
      done = store.getState().generate('主题');
      await Promise.resolve();
    });
    const grow = (id: string) => ({
      op: 'add_children' as const,
      parentId: 'r',
      children: [{ id, text: id }],
    });
    await act(() => source.run(0).push(grow('a')));
    const pane = container.querySelector('.react-flow__pane');
    if (pane === null) throw new Error('no pane');
    const start = viewportTransform();

    dragViewport(pane, 1, 100);
    expect(viewportTransform()).toStrictEqual({ ...start, x: start.x + 100 });
    fireEvent.wheel(pane, { deltaY: -100000 });
    expect(viewportTransform().zoom).toBe(2);
    await act(() => delay(200));
    expect(store.getState().generating).toBe(true);
    await act(() => source.run(0).push(grow('b')));
    expect(selectMap(store.getState()).roots[0]?.children.map((child) => child.id)).toEqual([
      'a',
      'b',
    ]);
    source.run(0).finish();
    await act(() => done);
  });

  it('renders from props: a changed title replaces the old one', () => {
    const view = render(<MindMapCanvas map={mapOf(node('r', [], { text: '旧标题' }))} />);

    view.rerender(<MindMapCanvas map={mapOf(node('r', [], { text: '新标题' }))} />);

    expect(screen.getByText('新标题')).toBeDefined();
    expect(screen.queryByText('旧标题')).toBeNull();
  });

  it('disables 适应画布 when nothing is laid out', () => {
    render(<MindMapCanvas map={mapOf()} />);

    expect(screen.getByRole('button', { name: '适应画布' })).toHaveProperty('disabled', true);
  });

  it('enables 适应画布 for a laid-out map', () => {
    render(<MindMapCanvas map={rootWithChild()} />);

    expect(screen.getByRole('button', { name: '适应画布' })).toHaveProperty('disabled', false);
  });
});

// Design D5: the canvas passes next-themes' resolved theme to React Flow's colour mode, which
// React Flow shows as a `dark` or `light` class on its container.
describe('MindMapCanvas colour mode', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    document.documentElement.removeAttribute('class');
    document.documentElement.removeAttribute('style');
  });

  const modeClasses = () =>
    ['dark', 'light'].filter((name) =>
      document.querySelector('.react-flow')?.classList.contains(name),
    );

  it.each(['dark', 'light'] as const)('follows a resolved %s theme', (theme) => {
    // The opposite system setting proves the resolved theme wins over React Flow's own detection.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: theme === 'light',
      media: query,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    render(
      <ThemeProvider attribute="class" defaultTheme={theme} scriptProps={{ type: 'text/plain' }}>
        <MindMapCanvas map={rootWithChild()} />
      </ThemeProvider>,
    );

    expect(modeClasses()).toStrictEqual([theme]);
  });

  // The token classes are merged with the drag view's motion class; neither may drop the other.
  it('paints the canvas and its edges with tokens and keeps the motion class', () => {
    render(<MindMapCanvas map={rootWithChild()} />);

    const classes = document.querySelector('.react-flow')?.classList;
    expect(classes?.contains('[--xy-background-color:var(--background)]')).toBe(true);
    expect(classes?.contains('[--xy-edge-stroke:var(--muted-foreground)]')).toBe(true);
    expect(classes?.contains(CANVAS_MOTION)).toBe(true);
  });

  it('follows the system while the theme is unresolved', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    render(<MindMapCanvas map={rootWithChild()} />);

    expect(modeClasses()).toStrictEqual(['dark']);
  });
});

it('updates facing handles on measured nodes and on both sides of every root', () => {
  const map = mapOf(
    node('r', [node('a'), node('b', [node('c')])]),
    node('f', [node('u'), node('v', [node('w')])], { position: { x: 900, y: 120 } }),
  );
  const { rerender } = render(<MindMapCanvas map={map} />);
  const ids = ['r', 'a', 'b', 'c', 'f', 'u', 'v', 'w'];
  canvasObserverOf(observers()).fire(ids.map((id) => borderBoxEntry(mindNodeElement(id), 100, 32)));
  reactFlowNodeObserverOf(observers()).fire(ids.map((id) => sizedWrapperEntry(id, 100, 32)));
  const handles = (id: string, type: string) =>
    Array.from(nodeWrapper(id).querySelectorAll('.react-flow__handle.' + type), (element) =>
      element.getAttribute('data-handlepos'),
    ).sort();
  const right = ['left', 'right'];
  const down = ['top', 'bottom'];
  for (const [layout, exits, first, second, position] of [
    ['TB', ['bottom'], down, down, { x: 66, y: 128 }],
    ['BOTH', ['left', 'right'], right, ['right', 'left'], { x: -264, y: 0 }],
    ['LR', ['right'], right, right, { x: 264, y: 32 }],
  ] as const) {
    rerender(<MindMapCanvas map={{ ...map, layout }} />);
    for (const root of ['r', 'f']) {
      expect(handles(root, 'source')).toEqual(exits);
      expect(nodeWrapper(root).querySelectorAll(':scope > button')).toHaveLength(1);
    }
    for (const id of ['a', 'b', 'c', 'u', 'v', 'w']) {
      const [incoming, outgoing] = id === 'a' || id === 'u' ? first : second;
      expect(handles(id, 'target')).toEqual([incoming]);
      expect(handles(id, 'source')).toEqual([outgoing]);
      expect(nodeWrapper(id).style.visibility).toBe('visible');
    }
    expect(renderedPosition('c')).toEqual(position);
  }
});

describe('viewport after a layout switch', () => {
  function ready() {
    sizeCanvas(800, 600);
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    const view = render(<MindMapCanvas map={rootWithChild()} />);
    const pane = view.container.querySelector('.react-flow__pane');
    if (!pane) throw Error('no pane');
    const observer = canvasObserverOf(observers());
    const measure = (id: string, width = 100, height = 32) => {
      observer.fire([borderBoxEntry(mindNodeElement(id), width, height)]);
    };
    measure('r');
    measure('a');
    expect(viewportTransform()).toEqual({ x: 284, y: 284, zoom: 1 });
    const show = (map: MindMap) => {
      view.rerender(<MindMapCanvas map={map} />);
    };
    return { ...view, show, pane, measure, observer };
  }

  function settle() {
    act(() => {
      vi.advanceTimersToNextFrame();
      vi.advanceTimersToNextFrame();
    });
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the latest measured visible bounds once and preserves later navigation', () => {
    const { show, measure, pane } = ready();
    dragViewport(pane, 1, 100);
    show({ ...rootWithChild(), layout: 'LR' });
    settle();
    expect(viewportTransform()).toEqual({ x: 384, y: 284, zoom: 1 });
    const map = mapOf(
      node('r', [node('a', [node('hidden')], { collapsed: true })]),
      node('f', [], { position: { x: -100, y: 860 } }),
    );
    show({ ...map, layout: 'TB' });
    settle();
    expect(viewportTransform()).toEqual({ x: 384, y: 284, zoom: 1 });
    measure('f', 100, 50);
    // Width 200, height 910. Padding leaves 546 px vertically, hence 60%.
    settle();
    expect(viewportTransform()).toEqual({ x: 400, y: 27, zoom: 0.6 });
    dragViewport(pane, 1, 80);
    const moved = viewportTransform();
    expect(moved.x).toBe(480);
    show({ ...map, layout: 'TB', title: 'renamed' });
    measure('a', 180, 52);
    settle();
    expect(viewportTransform()).toEqual(moved);
  });

  it('supersedes a pending switch and uses the current direction after wrapping', () => {
    const { show, measure } = ready();
    show({ ...rootWithChild(), layout: 'TB' });
    show({ ...rootWithChild(), layout: 'BOTH' });
    measure('a', 4000);
    settle();
    expect(viewportTransform()).toEqual({ x: -116.5, y: 296, zoom: 0.25 });
    show({ ...rootWithChild(), layout: 'TB' });
    measure('a', 160, 72);
    settle();
    expect(viewportTransform()).toEqual({ x: 350, y: 232, zoom: 1 });
  });

  it.each(['pan', 'zoom'])('gives %s priority over delayed measurements', async (action) => {
    const { show, pane, measure } = ready();
    const large = mapOf(node('r', [node('a'), node('b')]));
    show({ ...large, layout: 'TB' });
    if (action === 'pan') dragViewport(pane, 1, 50);
    else fireEvent.wheel(pane, { deltaY: 500, clientX: 100, clientY: 80 });
    const moved = viewportTransform();
    expect(moved).not.toEqual({ x: 284, y: 284, zoom: 1 });
    measure('b');
    settle();
    expect(viewportTransform()).toEqual(moved);
    // A second wheel event can continue the same gesture without a second
    // move-start, this time after all boxes are measured and a fit is scheduled.
    show({ ...large, layout: 'LR' });
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    if (action === 'pan') dragViewport(pane, 1, 50);
    else fireEvent.wheel(pane, { deltaY: 500, clientX: 100, clientY: 80 });
    const continued = viewportTransform();
    expect(continued).not.toEqual(moved);
    settle();
    expect(viewportTransform()).toEqual(continued);
    if (action === 'zoom') await act(() => delay(200));
    show({ ...large, layout: 'BOTH' });
    settle();
    expect(viewportTransform()).toEqual({ x: 350, y: 284, zoom: 1 });
  });

  it('drops pending frames on replacement and unmount even with matching node ids', () => {
    const { show, observer, unmount } = ready();
    show({ ...rootWithChild(), layout: 'TB' });
    settle();
    expect(viewportTransform()).toEqual({ x: 350, y: 252, zoom: 1 });
    show({ ...rootWithChild(), layout: 'LR' });
    const stale = borderBoxEntry(mindNodeElement('r'), 500, 100);
    const replacement = { ...mapOf(node('r')), id: 'next' };
    show(replacement);
    observer.deliver([stale]);
    settle();
    expect(viewportTransform()).toEqual({ x: 0, y: 0, zoom: 1 });
    const current = observers().find((entry) => entry.observed.has(mindNodeElement('r')));
    if (!current) throw Error('no replacement observer');
    current.fire([borderBoxEntry(mindNodeElement('r'), 140, 40)]);
    expect(viewportTransform()).toEqual({ x: 330, y: 280, zoom: 1 });
    show({ ...replacement, layout: 'TB' });
    unmount();
    settle();
    expect(current.observed.size).toBe(0);
  });
});
