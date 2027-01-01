import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { Button } from '../ui/button';
import * as Menu from '../ui/dropdown-menu';
import { selectMap, useEditorStore, useEditorStoreApi } from './EditorSession';

const LAYOUTS = [
  ['LR', '从左向右'],
  ['TB', '从上向下'],
  ['BOTH', '左右展开'],
] as const;

function busy(state: EditorState) {
  return (
    state.generating ||
    state.restoring ||
    state.editing !== null ||
    state.dragOwner !== null ||
    state.groupOpen
  );
}

export function ViewMenu({ submenu, modalOpen }: { submenu: boolean; modalOpen: boolean }) {
  const store = useEditorStoreApi();
  const map = useEditorStore(selectMap);
  const blocked = useEditorStore(busy);
  const disabled = modalOpen || blocked;
  const items = (
    <Menu.DropdownMenuRadioGroup
      aria-label="布局"
      value={map.layout ?? 'LR'}
      onValueChange={(layout: (typeof LAYOUTS)[number][0]) => {
        // The open menu can outlive its map or lose ownership before React disables it.
        const state = store.getState();
        if (!modalOpen && state.map?.id === map.id && !busy(state)) state.setLayout(layout);
      }}
    >
      {LAYOUTS.map(([value, label]) => (
        <Menu.DropdownMenuRadioItem key={value} value={value} disabled={disabled} closeOnClick>
          {label}
        </Menu.DropdownMenuRadioItem>
      ))}
    </Menu.DropdownMenuRadioGroup>
  );
  return submenu ? (
    <Menu.DropdownMenuSub>
      <Menu.DropdownMenuSubTrigger disabled={disabled}>视图与操作</Menu.DropdownMenuSubTrigger>
      <Menu.DropdownMenuSubContent>{items}</Menu.DropdownMenuSubContent>
    </Menu.DropdownMenuSub>
  ) : (
    <Menu.DropdownMenu>
      <Menu.DropdownMenuTrigger
        disabled={disabled}
        render={<Button className="max-sm:hidden disabled:pointer-events-auto" />}
      >
        视图与操作
      </Menu.DropdownMenuTrigger>
      <Menu.DropdownMenuContent align="end">{items}</Menu.DropdownMenuContent>
    </Menu.DropdownMenu>
  );
}
