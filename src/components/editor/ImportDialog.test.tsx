import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import {
  failOnConsoleNoise,
  installControllableResizeObservers,
  nodeWrapper,
} from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { GenerateError } from '../../contexts/map/domain/errors';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// "Issue #553 triage, Revision 1": the node menu's 导入文本… and its dialog, driven through the
// menu over a real EditorSession and the fake AI source. The store refuses a busy or stale import
// by throwing synchronously, so a missing guard shows only as a console or window error.

failOnConsoleNoise();
installControllableResizeObservers();

const MAP = {
  ...mapOf(
    node('r', [node('a', [node('aa')]), node('b')]),
    node('f', [], { position: { x: 600, y: 80 } }),
  ),
  title: '导入目标',
};

const errors: unknown[] = [];
function recordError(event: ErrorEvent): void {
  errors.push(event.error);
}
beforeEach(() => {
  errors.length = 0;
  window.addEventListener('error', recordError);
});
afterEach(() => {
  cleanup();
  window.removeEventListener('error', recordError);
  expect(errors).toStrictEqual([]);
});

function setup(map = MAP) {
  const source = new FakeAiSource();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  render(
    <EditorSession map={map} repository={new RecordingRepository()} generateSource={source}>
      <Probe />
      <EditorView />
    </EditorSession>,
  );
  return { source, state: () => store.getState() };
}

function chooseImport(id: string) {
  fireEvent.contextMenu(nodeWrapper(id), { clientX: 130, clientY: 100 });
  fireEvent.click(screen.getByRole('menuitem', { name: '导入文本…' }));
}
// The title names the target, which differs per test.
const dialog = () => screen.queryByRole('dialog', { name: (name) => name.startsWith('导入到「') });
const textInput = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: '要导入的文本' });
const importButton = () => screen.getByRole<HTMLButtonElement>('button', { name: '导入' });
function form(): HTMLFormElement {
  const element = importButton().closest('form');
  if (element === null) throw new Error('导入 is outside a form');
  return element;
}
// While the modal dialog is open the rest of the page is aria-hidden.
const region = (options?: { hidden: boolean }) =>
  screen.getByRole('region', { name: '思维导图画布', ...options });
function type(text: string) {
  fireEvent.change(textInput(), { target: { value: text } });
}

it('imports the untrimmed text under the right-clicked node, not the selected one', async () => {
  const { source, state } = setup();
  act(() => {
    state().select('b');
  });
  const view = screen.getByRole<HTMLButtonElement>('button', { name: '视图与操作' });
  chooseImport('a');
  expect(view.disabled).toBe(true);
  expect(dialog()?.closest('[role="region"]')).toBeNull();
  expect(document.activeElement).toBe(textInput());
  expect(importButton().disabled).toBe(true);
  type('  第一段\n第二段  ');
  expect(importButton().disabled).toBe(false);
  fireEvent.click(importButton());
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(region());
  expect(source.importRuns).toHaveLength(1);
  expect(source.importRun(0).input).toStrictEqual({
    text: '  第一段\n第二段  ',
    scope: 'node',
    targetId: 'a',
    title: '导入目标',
    roots: MAP.roots,
  });
  expect(state().generating).toBe(true);
  source.importRun(0).finish();
  await waitFor(() => {
    expect(state().generating).toBe(false);
  });
});

it('keeps 导入 disabled for blank text and refuses a forced blank submit', () => {
  const { source } = setup();
  chooseImport('f');
  for (const blank of ['', '   ', '\n\t ']) {
    type(blank);
    expect(importButton().disabled).toBe(true);
    fireEvent.submit(form());
  }
  expect(dialog()).not.toBeNull();
  expect(source.importRuns).toHaveLength(0);
});

it('disables 导入 while another session runs and refuses a forced submit', async () => {
  const { source, state } = setup();
  chooseImport('r');
  type('正文');
  let done!: Promise<void>;
  act(() => {
    done = state().grow('expand', 'b');
  });
  expect(importButton().disabled).toBe(true);
  fireEvent.submit(form());
  expect(dialog()).toBeNull();
  expect(source.importRuns).toHaveLength(0);
  await act(async () => {
    source.growRun(0).finish();
    await done;
  });
});

it('disables 导入 once AI becomes unavailable and refuses a forced submit', async () => {
  const { source, state } = setup();
  chooseImport('a');
  type('正文');
  await act(async () => {
    const done = state().grow('expand', 'b');
    source.growRun(0).fail(new GenerateError('ai-unavailable'));
    await done;
  });
  expect(state()).toMatchObject({ aiUnavailable: true, generating: false });
  expect(importButton().disabled).toBe(true);
  fireEvent.submit(form());
  expect(dialog()).toBeNull();
  expect(source.importRuns).toHaveLength(0);
});

it.each([
  ['isComposing', { isComposing: true }],
  ['keyCode 229', { keyCode: 229 }],
])('keeps the dialog and its text on an Escape that ends IME composition (%s)', (_, ime) => {
  const { source } = setup();
  chooseImport('a');
  type('输入中');
  fireEvent.keyDown(textInput(), { key: 'Escape', ...ime });
  expect(dialog()).not.toBeNull();
  expect(textInput().value).toBe('输入中');
  expect(source.importRuns).toHaveLength(0);
});

it.each([
  ['取消', () => fireEvent.click(screen.getByRole('button', { name: '取消' }))],
  ['Escape', () => fireEvent.keyDown(textInput(), { key: 'Escape' })],
])('closes on %s without a request or a map change', (_, close) => {
  const { source, state } = setup();
  const before = state().map;
  chooseImport('a');
  type('不会发送');
  fireEvent.keyDown(textInput(), { key: 'a' });
  expect(dialog()).not.toBeNull();
  close();
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(region());
  expect(source.importRuns).toHaveLength(0);
  expect(state().map).toBe(before);
  expect(state().canUndo).toBe(false);
});

it.each([
  [
    'the target is deleted',
    (s: EditorState) => {
      s.dispatch({ op: 'delete_node', id: 'a' });
    },
  ],
  [
    'a title edit starts',
    (s: EditorState) => {
      s.startEdit('b');
    },
  ],
  [
    'another map loads',
    (s: EditorState) => {
      s.load({ ...MAP, id: 'other' });
    },
  ],
])('closes without a request when %s while the dialog is open', (_, change) => {
  const { source, state } = setup();
  chooseImport('a');
  type('正文');
  act(() => {
    change(state());
  });
  fireEvent.click(importButton());
  expect(dialog()).toBeNull();
  expect(source.importRuns).toHaveLength(0);
});

it('starts one import for a double submit', async () => {
  const { source, state } = setup();
  chooseImport('a');
  type('正文');
  const button = importButton();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(source.importRuns).toHaveLength(1);
  source.importRun(0).finish();
  await waitFor(() => {
    expect(state().generating).toBe(false);
  });
});

it('reopens on a new target with focus in a fresh text input', async () => {
  const { source, state } = setup();
  chooseImport('a');
  type('旧草稿');
  // A real right-click on the canvas moves focus off the text input first; jsdom does not.
  region({ hidden: true }).focus();
  chooseImport('b');
  expect(document.activeElement).toBe(textInput());
  expect(textInput().value).toBe('');
  type('新正文');
  fireEvent.click(importButton());
  expect(source.importRun(0).input.targetId).toBe('b');
  source.importRun(0).finish();
  await waitFor(() => {
    expect(state().generating).toBe(false);
  });
});

// Design D7, text-import "The node menu imports pasted text under a node": the shared modal
// dialog names its target, keeps Tab and pointer presses inside, and every close leaves focus on
// the canvas.

const LONG = '长'.repeat(200);
const TITLED = mapOf(
  node('r', [
    node('n', [], { text: '读书笔记' }),
    node('e', [], { text: '' }),
    node('l', [], { text: LONG }),
  ]),
);
const controlLabel = (element: Element | null) =>
  element?.getAttribute('aria-label') ?? element?.textContent;
// A frame and more, so a focus move Base UI schedules after the close would have landed.
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

it.each([
  ['a target', 'n', '导入到「读书笔记」'],
  ['an empty title', 'e', '导入到「未命名节点」'],
  ['a 200-character title', 'l', `导入到「${LONG}」`],
])('names the dialog after %s with the whole title, truncated on screen', (_, id, name) => {
  setup(TITLED);
  chooseImport(id);
  const popup = screen.getByRole('dialog', { name });
  const title = within(popup).getByRole('heading', { name });
  expect(title.textContent).toBe(name);
  expect(title.className.split(' ')).toContain('truncate');
  expect(document.activeElement).toBe(textInput());
});

it('is modal: the editor outside is hidden from assistive technology until it closes', () => {
  setup();
  chooseImport('a');
  expect(screen.queryByRole('region', { name: '思维导图画布' })).toBeNull();
  expect(screen.queryByRole('button', { name: '对话' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(region()).toBeTruthy();
});

it('has no control besides the text input, 取消 and 导入', () => {
  setup();
  chooseImport('a');
  const popup = screen.getByRole('dialog');
  const controls = popup.querySelectorAll('button, input, textarea, select, a[href], [tabindex]');
  expect([...controls].map(controlLabel)).toEqual(['要导入的文本', '取消', '导入']);
});

it('keeps Tab inside the dialog', async () => {
  setup();
  chooseImport('a');
  type('正文');
  const user = userEvent.setup();
  const visited = new Set<string | null | undefined>();
  for (const shift of [false, false, false, false, true, true, true, true]) {
    await user.tab({ shift });
    await waitFor(() => {
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    });
    visited.add(controlLabel(document.activeElement));
  }
  expect([...visited].sort()).toEqual(['取消', '导入', '要导入的文本'].sort());
});

it('leaves an Escape that ends IME composition to the input method', () => {
  setup();
  chooseImport('a');
  expect(fireEvent.keyDown(textInput(), { key: 'Escape', keyCode: 229 })).toBe(true);
  expect(dialog()).not.toBeNull();
});

it('keeps the dialog, its text, the selection and the map on a press outside', async () => {
  const { source, state } = setup();
  act(() => {
    state().select('b');
  });
  const before = state().map;
  chooseImport('a');
  type('粘贴的正文');
  const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
  expect(overlay).not.toBeNull();
  const user = userEvent.setup();
  await user.click(overlay ?? document.body);
  await settle();
  expect(dialog()).not.toBeNull();
  expect(textInput().value).toBe('粘贴的正文');
  expect(state().selectedIds).toStrictEqual(['b']);
  expect(state().map).toBe(before);
  expect(source.importRuns).toHaveLength(0);
});

it.each([
  ['取消', () => fireEvent.click(screen.getByRole('button', { name: '取消' }))],
  ['Escape', () => fireEvent.keyDown(textInput(), { key: 'Escape' })],
  ['导入', () => fireEvent.click(importButton())],
])('leaves focus on the canvas after closing by %s', async (_, close) => {
  const { source, state } = setup();
  chooseImport('a');
  type('正文');
  close();
  await settle();
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(region());
  if (source.importRuns.length > 0) source.importRun(0).finish();
  await waitFor(() => {
    expect(state().generating).toBe(false);
  });
});
