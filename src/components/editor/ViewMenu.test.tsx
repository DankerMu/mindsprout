import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { systemScheme } from '../../../tests/support/system-scheme';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

failOnConsoleNoise();
afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(narrow = false, layout?: 'LR' | 'TB' | 'BOTH') {
  systemScheme('light', narrow);
  let store!: ReturnType<typeof useEditorStoreApi>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  const map = mapOf(node('r'));
  if (layout) map.layout = layout;
  render(
    <EditorSession map={map} repository={new RecordingRepository()}>
      <Probe />
      <EditorView overflowItems={<span>会话</span>} />
    </EditorSession>,
  );
  return { map, state: () => store.getState() };
}

const trigger = () => screen.getByRole<HTMLButtonElement>('button', { name: '视图与操作' });

async function open(narrow: boolean, active: string) {
  if (narrow) {
    expect(screen.queryByRole('button', { name: '视图与操作' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '视图与操作' }));
  } else fireEvent.click(trigger());
  const group = await screen.findByRole('group', { name: '布局' });
  const radios = within(group).getAllByRole('menuitemradio');
  expect(radios.map((item) => item.textContent)).toEqual(['从左向右', '从上向下', '左右展开']);
  const checked = within(group).getByRole('menuitemradio', { checked: true });
  expect(checked.textContent).toBe(active);
  expect(checked.querySelector('svg')).toBeTruthy();
  return within(group);
}

for (const narrow of [false, true]) {
  it.each([
    [undefined, '从左向右', 'LR', '从左向右'],
    ['LR', '从左向右', 'TB', '从上向下'],
    ['TB', '从上向下', 'BOTH', '左右展开'],
    ['BOTH', '左右展开', 'LR', '从左向右'],
  ] as const)(
    `marks %s and changes only the preference (narrow ${String(narrow)})`,
    async (initial, active, direction, name) => {
      const { state, map } = setup(narrow, initial);
      const before = state();
      const menu = await open(narrow, active);
      fireEvent.click(menu.getByRole('menuitemradio', { name }));
      expect(screen.queryByRole('group', { name: '布局' })).toBeNull();
      if (name === active) expect(state()).toBe(before);
      else expect(state().map?.layout).toBe(direction);
      expect(state().map?.roots).toBe(map.roots);
      expect(state().canUndo).toBe(false);
    },
  );
}

it('checks drag ownership again at selection, then unlocks after dragging, editing and grouping', async () => {
  const { state, map } = setup();
  const option = (await open(false, '从左向右')).getByRole('menuitemradio', { name: '从上向下' });
  let finish: (() => boolean) | undefined;
  act(() => {
    finish = state().beginNodeDrag(map);
    option.click();
  });
  expect(trigger().disabled).toBe(true);
  act(() => {
    finish?.();
    state().startEdit('r');
  });
  expect(trigger().disabled).toBe(true);
  act(() => {
    state().cancelEdit();
    state().beginGroup('editing');
  });
  expect(trigger().disabled).toBe(true);
  act(() => {
    state().endGroup();
  });
  expect(trigger().disabled).toBe(false);
  expect(state().map).toBe(map);
});

it('rejects a selection intended for the previous map', async () => {
  const { state } = setup();
  const option = (await open(false, '从左向右')).getByRole('menuitemradio', { name: '从上向下' });
  const second = { ...mapOf(node('root')), id: 'm2', layout: 'BOTH' as const };
  act(() => {
    state().load(second);
    option.click();
  });
  expect(state().map).toBe(second);
  await open(false, '左右展开');
});
