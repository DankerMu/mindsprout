import { toReadModel } from '../../contexts/export/acl/map';
import { exportFileName } from '../../contexts/export/domain/file-name';
import { toMarkdown } from '../../contexts/export/domain/markdown';
import { toOpml } from '../../contexts/export/domain/opml';
import { Button } from '../ui/button';
import * as Menu from '../ui/dropdown-menu';
import { selectMap, useEditorStore, useEditorStoreApi } from './EditorSession';
import { buildPng, buildSvg } from './image-export';

const FORMATS = [
  { label: 'PNG 图片', ext: 'png' },
  { label: 'SVG 图片', ext: 'svg', type: 'image/svg+xml' },
  { label: 'Markdown', ext: 'md', type: 'text/markdown', serialize: toMarkdown },
  { label: 'OPML', ext: 'opml', type: 'text/x-opml', serialize: toOpml },
] as const;

function download(name: string, blob: Blob): void {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}

export function ExportMenu({ submenu = false }: { submenu?: boolean }) {
  const store = useEditorStoreApi();
  const disabled = useEditorStore((state) => state.generating);
  async function choose(format: (typeof FORMATS)[number]) {
    // A save or AI session can start between opening the menu and choosing an item.
    const state = store.getState();
    if (state.generating) return;
    try {
      const map = selectMap(state);
      const name = exportFileName(map.title, format.ext);
      if (format.ext === 'png') {
        download(name, await buildPng(map));
        return;
      }
      const text =
        format.ext === 'svg' ? buildSvg(map) : format.serialize(toReadModel(map), map.title);
      download(name, new Blob([text], { type: format.type }));
    } catch {
      state.showNotice('导出失败，请重试', 'error');
    }
  }
  const items = FORMATS.map((format) => (
    <Menu.DropdownMenuItem
      key={format.ext}
      disabled={disabled}
      onClick={() => {
        void choose(format);
      }}
    >
      {format.label}
    </Menu.DropdownMenuItem>
  ));
  return submenu ? (
    <Menu.DropdownMenuSub>
      <Menu.DropdownMenuSubTrigger disabled={disabled}>导出</Menu.DropdownMenuSubTrigger>
      <Menu.DropdownMenuSubContent>{items}</Menu.DropdownMenuSubContent>
    </Menu.DropdownMenuSub>
  ) : (
    <Menu.DropdownMenu>
      <Menu.DropdownMenuTrigger disabled={disabled} render={<Button className="max-sm:hidden" />}>
        导出
      </Menu.DropdownMenuTrigger>
      <Menu.DropdownMenuContent align="end">{items}</Menu.DropdownMenuContent>
    </Menu.DropdownMenu>
  );
}
