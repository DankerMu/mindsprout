import type { StoreApi } from 'zustand/vanilla';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import {
  createEditorStore,
  type EditorState,
} from '../../contexts/map/application/editor-store/editor-store';
import { GenerateError } from '../../contexts/map/domain/errors';
import type { MindMap } from '../../contexts/map/domain/types';
import {
  handleCreationKey,
  handleDeletionKey,
  handleGrowKey,
  handleHistoryKey,
  handleSelectionKey,
} from './selection-input';

const MAP = mapOf(
  node('r', [node('a'), node('b', [node('hidden')], { collapsed: true }), node('c')]),
  node('f'),
);

failOnConsoleNoise();

afterEach(() => {
  document.body.replaceChildren();
});

function loaded() {
  const store = createEditorStore();
  store.getState().load(MAP);
  return store;
}

function press(store: StoreApi<EditorState>, key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, cancelable: true, ...options });
  handleSelectionKey(event, MAP, store.getState());
  return event;
}

describe('canvas selection keyboard', () => {
  it('selects exactly visible nodes with Control+A without changing map or history', () => {
    const store = loaded();
    const event = press(store, 'a', { ctrlKey: true });
    expect(store.getState().selectedIds).toEqual(['r', 'a', 'b', 'c', 'f']);
    expect(event.defaultPrevented).toBe(true);
    expect(store.getState().map).toBe(MAP);
    expect(store.getState().canUndo).toBe(false);
  });
  it('moves from the last clicked primary to its parent and replaces multi-selection', () => {
    const store = loaded();
    store.getState().select('f');
    store.getState().toggleSelect('b');
    expect(press(store, 'ArrowLeft').defaultPrevented).toBe(true);
    expect(store.getState().selectedIds).toEqual(['r']);
    expect(store.getState().primaryId).toBe('r');
  });
  it('navigates children and siblings from the primary without wrapping, then clears', () => {
    const store = loaded();
    store.getState().select('r');
    press(store, 'ArrowRight');
    expect(store.getState().selectedIds).toEqual(['a']);
    store.getState().select('f');
    store.getState().toggleSelect('b');
    press(store, 'ArrowDown');
    expect(store.getState().selectedIds).toEqual(['c']);
    press(store, 'ArrowDown');
    expect(store.getState().selectedIds).toEqual(['c']);
    store.getState().select('f');
    store.getState().toggleSelect('b');
    press(store, 'ArrowUp');
    expect(store.getState().selectedIds).toEqual(['a']);
    press(store, 'ArrowUp');
    expect(store.getState().selectedIds).toEqual(['a']);
    expect(press(store, 'Escape').defaultPrevented).toBe(true);
    expect(store.getState().selectedIds).toEqual([]);
    expect(store.getState().primaryId).toBeNull();
  });
  it('leaves native text input shortcuts and the selection alone', () => {
    const store = loaded();
    store.getState().select('b');
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    const before = store.getState();
    expect(press(store, 'a', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(store.getState()).toBe(before);
    input.remove();
  });

  it.each([
    ['r', 'ArrowLeft'],
    ['r', 'ArrowUp'],
    ['r', 'ArrowDown'],
    ['f', 'ArrowLeft'],
    ['f', 'ArrowUp'],
    ['f', 'ArrowDown'],
    ['b', 'ArrowRight'],
    ['a', 'ArrowRight'],
  ])('keeps %s selected for boundary key %s', (id, key) => {
    const store = loaded();
    store.getState().select(id);
    const before = store.getState();
    expect(press(store, key).defaultPrevented).toBe(true);
    expect(store.getState()).toBe(before);
  });

  it('handles empty selection and missing navigation targets without dispatch', () => {
    const store = loaded();
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      const before = store.getState();
      press(store, key);
      expect(store.getState()).toBe(before);
    }
    store.getState().select('b');
    const before = store.getState();
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      handleSelectionKey(new KeyboardEvent('keydown', { key }), mapOf(), before);
      expect(store.getState()).toBe(before);
    }
  });

  it('selects all with Meta+A and retains the click primary', () => {
    const store = loaded();
    store.getState().select('b');
    expect(press(store, 'A', { metaKey: true }).defaultPrevented).toBe(true);
    expect(store.getState().selectedIds).toEqual(['r', 'a', 'b', 'c', 'f']);
    expect(store.getState().primaryId).toBe('b');
  });

  it.each(['input', 'textarea', 'select', 'div'])('ignores %s focus and event targets', (tag) => {
    const store = loaded();
    store.getState().select('b');
    const field = document.createElement(tag);
    if (tag === 'div') field.setAttribute('contenteditable', 'true');
    field.tabIndex = 0;
    document.body.append(field);
    const child = tag === 'div' ? field.appendChild(document.createElement('span')) : field;
    const before = store.getState();
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', 'a']) {
      const event = new KeyboardEvent('keydown', {
        key,
        ctrlKey: key === 'a',
        cancelable: true,
        bubbles: true,
      });
      field.addEventListener(
        'keydown',
        (received) => {
          handleSelectionKey(received, MAP, store.getState());
        },
        { once: true },
      );
      child.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      field.focus();
      expect(press(store, key, { ctrlKey: key === 'a' }).defaultPrevented).toBe(false);
      field.blur();
      expect(store.getState()).toBe(before);
    }
  });

  it('ignores editing and IME without swallowing native defaults', () => {
    const store = loaded();
    store.getState().select('b');
    store.getState().startEdit('a');
    const before = store.getState();
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', 'a']) {
      expect(press(store, key, { ctrlKey: key === 'a' }).defaultPrevented).toBe(false);
      expect(store.getState()).toBe(before);
    }
    store.getState().cancelEdit();
    const idle = store.getState();
    expect(press(store, 'a', { ctrlKey: true, isComposing: true }).defaultPrevented).toBe(false);
    expect(store.getState()).toBe(idle);
  });

  it.each([
    ['Delete', {}],
    ['Backspace', {}],
    ['Tab', {}],
    ['Enter', {}],
    ['F2', {}],
    ['a', {}],
    ['z', { ctrlKey: true }],
    ['ArrowLeft', { metaKey: true }],
    ['ArrowRight', { shiftKey: true }],
    ['a', { ctrlKey: true, altKey: true }],
  ])('retains browser behavior for %s with %j', (key, options) => {
    const store = loaded();
    store.getState().select('b');
    const before = store.getState();
    expect(press(store, key, options).defaultPrevented).toBe(false);
    expect(store.getState()).toBe(before);
  });

  it('navigates nested nodes to their actual parent', () => {
    const store = loaded();
    store.getState().dispatch({ op: 'update_node', id: 'b', collapsed: false });
    store.getState().select('hidden');
    const event = new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true });
    handleSelectionKey(event, MAP, store.getState());
    expect(store.getState().selectedIds).toEqual(['b']);
  });
});

describe('canvas creation controls', () => {
  it('ignores unavailable controls and unrelated keys without stealing browser defaults', () => {
    const store = loaded();
    store.getState().select('a');
    const before = store.getState();
    const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    handleCreationKey(event, MAP, before, undefined);
    expect(event.defaultPrevented).toBe(false);
    const unrelated = new KeyboardEvent('keydown', { key: 'Delete', cancelable: true });
    handleCreationKey(unrelated, MAP, before, before);
    expect(unrelated.defaultPrevented).toBe(false);
    expect(store.getState()).toBe(before);
  });

  it('rejects a stale selection when its node is hidden or missing from the displayed map', () => {
    const store = loaded();
    store.getState().dispatch({ op: 'update_node', id: 'b', collapsed: false });
    store.getState().select('hidden');
    const before = store.getState();
    for (const map of [MAP, mapOf(node('r'))]) {
      for (const key of ['Tab', 'Enter']) {
        const event = new KeyboardEvent('keydown', { key, cancelable: true });
        handleCreationKey(event, map, before, before);
        expect(event.defaultPrevented).toBe(false);
        expect(store.getState()).toBe(before);
      }
    }
  });

  it('refuses creation while editing even when no text element is focused', () => {
    const store = loaded();
    store.getState().select('a');
    store.getState().startEdit('a');
    const before = store.getState();
    for (const key of ['Tab', 'Enter']) {
      const event = new KeyboardEvent('keydown', { key, cancelable: true });
      handleCreationKey(event, MAP, before, before);
      expect(event.defaultPrevented).toBe(false);
      expect(store.getState()).toBe(before);
    }
  });
});

describe('canvas history controls', () => {
  it('leaves keys native without history controls, then uses the supplied store actions', () => {
    const store = loaded();
    store.getState().dispatch({ op: 'update_node', id: 'a', text: '改名' });
    const before = store.getState();
    const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
    handleHistoryKey(event, before, undefined);
    expect(event.defaultPrevented).toBe(false);
    expect(store.getState()).toBe(before);
    handleHistoryKey(event, before, before);
    expect(event.defaultPrevented).toBe(true);
    expect(store.getState().map).toEqual(MAP);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().canRedo).toBe(true);
  });
});

describe('canvas deletion controls', () => {
  it.each(['Delete', 'Backspace'])(
    'leaves %s native without controls or while editing without text focus',
    (key) => {
      const store = loaded();
      store.getState().select('a');
      const before = store.getState();
      const unavailable = new KeyboardEvent('keydown', { key, cancelable: true });
      handleDeletionKey(unavailable, before, undefined);
      expect(unavailable.defaultPrevented).toBe(false);
      expect(store.getState()).toBe(before);
      store.getState().startEdit('a');
      const editing = store.getState();
      const native = new KeyboardEvent('keydown', { key, cancelable: true });
      handleDeletionKey(native, editing, editing);
      expect(native.defaultPrevented).toBe(false);
      expect(store.getState()).toBe(editing);
      store.getState().cancelEdit();
      const deletion = new KeyboardEvent('keydown', { key, cancelable: true });
      handleDeletionKey(deletion, store.getState(), store.getState());
      expect(deletion.defaultPrevented).toBe(true);
      expect(store.getState().map).toStrictEqual(
        mapOf(node('r', [node('b', [node('hidden')], { collapsed: true }), node('c')]), node('f')),
      );
    },
  );
});

function growLoaded(map: MindMap = MAP) {
  const source = new FakeAiSource();
  const store = createEditorStore({ generateSource: source });
  store.getState().load(map);
  return { store, source };
}

function growPress(
  store: StoreApi<EditorState>,
  options: KeyboardEventInit = { ctrlKey: true },
  map: MindMap = MAP,
) {
  const event = new KeyboardEvent('keydown', {
    key: 'Enter',
    cancelable: true,
    ...options,
  });
  handleGrowKey(event, map, store.getState(), store.getState());
  return event;
}

function expectGrowRefused(
  event: KeyboardEvent,
  before: EditorState,
  store: StoreApi<EditorState>,
  source: FakeAiSource,
  expectedRuns = 0,
) {
  expect(event.defaultPrevented).toBe(false);
  expect(store.getState()).toBe(before);
  expect(source.growRuns).toHaveLength(expectedRuns);
}

describe('canvas Grow controls', () => {
  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Meta', { metaKey: true }],
  ] as const)('%s+Enter expands exactly one selected visible node', async (_name, options) => {
    const { store, source } = growLoaded();
    store.getState().select('a');
    const event = growPress(store, options);
    expect(event.defaultPrevented).toBe(true);
    const run = source.growRun(0);
    expect(run.input).toStrictEqual({
      action: 'expand',
      targetId: 'a',
      title: MAP.title,
      roots: MAP.roots,
    });
    expect(store.getState()).toMatchObject({ generating: true, canUndo: false });
    expect(store.getState().map).toBe(MAP);
    run.finish();
    await vi.waitFor(() => {
      expect(store.getState().generating).toBe(false);
    });
  });

  it.each([
    { label: 'zero', selectedIds: [] },
    { label: 'two', selectedIds: ['a', 'b'] },
  ])('leaves Ctrl+Enter native with $label selection and sends no request', ({ selectedIds }) => {
    const { store, source } = growLoaded();
    store.getState().setSelection(selectedIds);
    const before = store.getState();
    expectGrowRefused(growPress(store), before, store, source);
  });

  it('leaves Ctrl+Enter native during inline editing', () => {
    const { store, source } = growLoaded();
    store.getState().select('a');
    store.getState().startEdit('a');
    const before = store.getState();
    expectGrowRefused(growPress(store), before, store, source);
  });

  it('rejects a stale selection when its node is hidden or missing from the displayed map', () => {
    const hidden = growLoaded();
    hidden.store.getState().dispatch({ op: 'update_node', id: 'b', collapsed: false });
    hidden.store.getState().select('hidden');
    const missing = growLoaded();
    missing.store.getState().select('a');
    for (const [{ store, source }, map] of [
      [hidden, MAP],
      [missing, mapOf(node('r'))],
    ] as const) {
      const before = store.getState();
      expectGrowRefused(growPress(store, undefined, map), before, store, source);
    }
  });

  it.each(['isComposing', 'keyCode'])('leaves Ctrl+Enter native during IME %s', (ime) => {
    const { store, source } = growLoaded();
    store.getState().select('a');
    const before = store.getState();
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      cancelable: true,
      isComposing: ime === 'isComposing',
    });
    if (ime === 'keyCode') Object.defineProperty(event, 'keyCode', { value: 229 });
    handleGrowKey(event, MAP, before, before);
    expectGrowRefused(event, before, store, source);
  });

  it.each(['input', 'textarea', 'select', 'div'])(
    'leaves Ctrl+Enter native for %s event targets and focus',
    (tag) => {
      const { store, source } = growLoaded();
      store.getState().select('a');
      const before = store.getState();
      const field = document.createElement(tag);
      if (tag === 'div') field.setAttribute('contenteditable', 'true');
      field.tabIndex = 0;
      document.body.append(field);
      const target = tag === 'div' ? field.appendChild(document.createElement('span')) : field;
      const targeted = new KeyboardEvent('keydown', {
        key: 'Enter',
        ctrlKey: true,
        cancelable: true,
        bubbles: true,
      });
      field.addEventListener(
        'keydown',
        (event) => {
          handleGrowKey(event, MAP, before, before);
        },
        { once: true },
      );
      target.dispatchEvent(targeted);
      expectGrowRefused(targeted, before, store, source);
      field.focus();
      expectGrowRefused(growPress(store), before, store, source);
      field.remove();
    },
  );

  it.each([
    ['Alt', { ctrlKey: true, altKey: true }],
    ['Shift', { ctrlKey: true, shiftKey: true }],
    ['repeat', { ctrlKey: true, repeat: true }],
    ['no modifier', {}],
    ['another key', { key: 'a', ctrlKey: true }],
  ])('leaves %s Enter/native key behavior unchanged', (_name, options) => {
    const { store, source } = growLoaded();
    store.getState().select('a');
    const before = store.getState();
    expectGrowRefused(growPress(store, options), before, store, source);
  });

  it('leaves Ctrl+Enter native without Grow controls', () => {
    const { store, source } = growLoaded();
    store.getState().select('a');
    const before = store.getState();
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      cancelable: true,
    });
    handleGrowKey(event, MAP, before, undefined);
    expectGrowRefused(event, before, store, source);
  });

  it.each(['generate', 'grow'] as const)(
    'leaves Ctrl+Enter native during an active %s session',
    async (mode) => {
      const generating = mode === 'generate';
      const { store, source } = growLoaded(generating ? mapOf(node('r')) : MAP);
      store.getState().select('r');
      const done = generating
        ? store.getState().generate('主题')
        : store.getState().grow('expand', 'r');
      const before = store.getState();
      if (before.map === null) throw new Error('missing map');
      expectGrowRefused(
        growPress(store, undefined, before.map),
        before,
        store,
        source,
        generating ? 0 : 1,
      );
      if (generating) source.run(0).finish();
      else source.growRun(0).finish();
      await done;
    },
  );

  it('leaves Ctrl+Enter native after AI becomes unavailable', async () => {
    const { store, source } = growLoaded();
    store.getState().select('a');
    const done = store.getState().grow('expand', 'a');
    source.growRun(0).fail(new GenerateError('ai-unavailable'));
    await done;
    const before = store.getState();
    expect(before.aiUnavailable).toBe(true);
    expectGrowRefused(growPress(store), before, store, source, 1);
  });
});
