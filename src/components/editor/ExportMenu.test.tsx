import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { systemScheme } from '../../../tests/support/system-scheme';
import { Markdown } from '../Markdown';
import { SessionMenuItems } from '../account/SessionMenuItems';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

failOnConsoleNoise();
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('style');
});

function setup(narrow = false, isAdmin = false, child = 'A', note = '') {
  systemScheme('light', narrow);
  let store!: ReturnType<typeof useEditorStoreApi>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  const source = new FakeAiSource();
  const session = { username: 'alice', isAdmin };
  const overflow = <SessionMenuItems session={session} signOut={vi.fn()} failed={false} />;
  render(
    <EditorSession
      map={mapOf(node('r', [node('a', [], { text: child })], { collapsed: true, note }))}
      repository={new RecordingRepository()}
      generateSource={source}
    >
      <Probe />
      <EditorView overflowItems={overflow} />
    </EditorSession>,
  );
  const create = vi.fn<(blob: Blob) => string>(() => 'blob:test');
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }),
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  return { source, store, create, revoke, click };
}

async function openExport(trigger = screen.getByRole('button', { name: '导出' })) {
  fireEvent.click(trigger);
  const menu = await screen.findByRole('menu', { name: '导出' });
  const items = within(menu).getAllByRole('menuitem');
  expect(items.map((item) => item.textContent)).toEqual([
    'PNG 图片',
    'SVG 图片',
    'Markdown',
    'OPML',
  ]);
  return menu;
}

it.each([true, false])('lists 导出 before 版本 in 更多 (admin %s)', async (admin) => {
  setup(true, admin);
  expect(screen.queryByRole('button', { name: '导出' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '更多' }));
  const menu = await screen.findByRole('menu', { name: '更多' });
  expect([...menu.querySelectorAll('[role^=menuitem]')].map((el) => el.textContent)).toEqual([
    '对话',
    '备注',
    ...(admin ? ['管理后台'] : []),
    '模型设置',
    '浅色',
    '深色',
    '跟随系统',
    '退出登录',
    '视图与操作',
    '导出',
    '版本',
  ]);
  await openExport(within(menu).getByRole('menuitem', { name: '导出' }));
});

it.each([
  ['Markdown', 'md', 'text/markdown', '# 新标题\n\n- A\n'],
  ['OPML', 'opml', 'text/x-opml', '<?xml version="1.0" encoding="UTF-8"?>\n'],
])('downloads %s once with no BOM, notice, edit or undo step', async (label, ext, type, prefix) => {
  const { store, create, revoke, click } = setup();
  const menu = await openExport();
  act(() => {
    store.getState().dispatch({ op: 'update_node', id: 'r', text: '新标题' });
  });
  const before = store.getState();
  const changed = vi.fn();
  const unsubscribe = store.subscribe(changed);
  fireEvent.click(within(menu).getByRole('menuitem', { name: label }));
  unsubscribe();
  expect(changed).not.toHaveBeenCalled();
  expect(store.getState()).toBe(before);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(click).toHaveBeenCalledTimes(1);
  expect(click.mock.contexts[0]).toMatchObject({ download: '导图.' + ext, href: 'blob:test' });
  expect(document.querySelector('a[download]')).toBeNull();
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:test');
  const blob = create.mock.calls[0]?.[0];
  if (!blob) throw Error('no downloaded Blob');
  expect(blob.type).toBe(type);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const expected = new TextEncoder().encode(prefix);
  expect([...bytes.slice(0, expected.length)]).toEqual([...expected]);
  act(() => {
    store.getState().undo();
  });
  expect(store.getState().map?.roots[0]).toMatchObject({ text: 'R', collapsed: true });
  expect(store.getState().canUndo).toBe(false);
});

it('reports a missing canvas context without creating an SVG download', async () => {
  const { create, click } = setup();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  fireEvent.click(within(await openExport()).getByRole('menuitem', { name: 'SVG 图片' }));
  expect(create).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
  const alert = await screen.findByRole('alert');
  expect(alert.getAttribute('data-level')).toBe('error');
  expect(within(alert).getByText('导出失败，请重试')).toBeTruthy();
});

function pngBrowser() {
  for (const name of ['background', 'foreground', 'edge', 'border'])
    document.documentElement.style.setProperty('--export-' + name, '#ffffff');
  const drawImage = vi.fn();
  const context = {
    measureText: () => ({ width: 30.75 }),
    drawImage,
  } as unknown as CanvasRenderingContext2D;
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  const decode = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal(
    'Image',
    class {
      decode = decode;
    },
  );
  const bitmap = new Blob(['bitmap'], { type: 'image/png' });
  const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => {
    done(bitmap);
  });
  return { drawImage, decode, encode, getContext, context, bitmap };
}

it('rasterises the current SVG, rounding only after scaling and preserving undo', async () => {
  const { create, revoke, click, store } = setup();
  const { encode, drawImage, bitmap, decode } = pngBrowser();
  act(() => {
    store.getState().dispatch({ op: 'update_node', id: 'r', text: '新标题' });
  });
  const before = store.getState();
  fireEvent.click(within(await openExport()).getByRole('menuitem', { name: 'PNG 图片' }));
  await waitFor(() => {
    expect(click).toHaveBeenCalledTimes(1);
  });
  const image = decode.mock.contexts[0] as HTMLImageElement;
  expect(image.src).toMatch(/^data:image\/svg\+xml,/);
  const svg = decodeURIComponent(image.src);
  expect(svg).toContain('新标题');
  expect(svg).toContain('width="189.5"');
  expect(drawImage).toHaveBeenCalledExactlyOnceWith(image, 0, 0, 379, 160);
  expect(encode.mock.contexts[0]).toMatchObject({ width: 379, height: 160 });
  expect(create).toHaveBeenCalledExactlyOnceWith(bitmap);
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:test');
  expect(click.mock.contexts[0]).toMatchObject({ download: '导图.png' });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(store.getState()).toBe(before);
  act(() => {
    store.getState().undo();
  });
  expect(store.getState().map?.roots[0]).toMatchObject({ text: 'R', collapsed: true });
  expect(store.getState().canUndo).toBe(false);
});

it.each([
  ['BOTH', 'M110.75 72 C94.75 72 94.75 72 78.75 72', 726, 288],
  ['TB', 'M138.125 120 C138.125 136 138.125 136 138.125 152', 552, 416],
] as const)(
  'rasterises the unsaved %s SVG with the hidden child expanded',
  async (layout, path, width, height) => {
    const { store, click, create } = setup();
    const { decode, drawImage } = pngBrowser();
    const menu = await openExport();
    act(() => {
      store.getState().dispatch({
        op: 'add_children',
        parentId: 'r',
        children: [
          {
            id: 'b',
            text: 'B',
            collapsed: true,
            note: 'private',
            children: [{ id: 'd', text: 'D' }],
          },
          { id: 'c', text: 'C' },
        ],
      });
      store.getState().setLayout(layout);
    });
    const before = store.getState().map;
    expect(store.getState().saveState).toBe('saving');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'PNG 图片' }));
    await waitFor(() => {
      expect(click).toHaveBeenCalledTimes(1);
    });
    const image = decode.mock.contexts[0] as HTMLImageElement;
    const svg = decodeURIComponent(image.src.slice('data:image/svg+xml,'.length));
    expect(svg).toContain(`<path d="${path}"`);
    expect(svg).toContain('>D</tspan>');
    expect(svg).not.toContain('private');
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(image, 0, 0, width, height);
    fireEvent.click(within(await openExport()).getByRole('menuitem', { name: 'SVG 图片' }));
    expect(await create.mock.calls[1]?.[0].text()).toBe(svg);
    expect(store.getState().map).toBe(before);
  },
);

it('sizes the raster canvas from the full map including a distant floating root', async () => {
  const { store, click } = setup();
  const { encode, drawImage } = pngBrowser();
  act(() => {
    store.getState().dispatch({
      op: 'add_root',
      node: { id: 'far', text: '远处' },
      // The floating box is 54.75 × 32; with the two margins the SVG is 30000 × 30000.
      position: { x: 29897.25, y: 29920 },
    });
  });
  fireEvent.click(within(await openExport()).getByRole('menuitem', { name: 'PNG 图片' }));
  await waitFor(() => {
    expect(click).toHaveBeenCalledTimes(1);
  });
  expect(encode.mock.contexts[0]).toMatchObject({ width: 4096, height: 4096 });
  expect(drawImage).toHaveBeenCalledExactlyOnceWith(expect.any(Image), 0, 0, 4096, 4096);
});

it.each(['decode', 'canvas', 'draw', 'null', 'empty', 'wrong type'])(
  'reports PNG %s failure with no download or object URL',
  async (failure) => {
    const { create, click, revoke } = setup();
    const { decode, drawImage, encode, getContext, context } = pngBrowser();
    if (failure === 'decode') decode.mockRejectedValue(Error('bad image'));
    if (failure === 'canvas') getContext.mockReturnValueOnce(context).mockReturnValue(null);
    if (failure === 'draw')
      drawImage.mockImplementation(() => {
        throw Error('drawing failed');
      });
    if (failure === 'null')
      encode.mockImplementation((done) => {
        done(null);
      });
    if (failure === 'empty')
      encode.mockImplementation((done) => {
        done(new Blob([], { type: 'image/png' }));
      });
    if (failure === 'wrong type')
      encode.mockImplementation((done) => {
        done(new Blob(['wrong']));
      });
    fireEvent.click(within(await openExport()).getByRole('menuitem', { name: 'PNG 图片' }));
    const alert = await screen.findByRole('alert');
    expect(alert.getAttribute('data-level')).toBe('error');
    expect(within(alert).getByText('导出失败，请重试')).toBeTruthy();
    expect(click).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(revoke).not.toHaveBeenCalled();
    expect(encode.mock.calls.length).toBeLessThanOrEqual(1);
  },
);

it('shows a levelled error and downloads nothing if the browser cannot create a URL', async () => {
  const { create, click } = setup();
  create.mockImplementation(() => {
    throw Error('no URL');
  });
  fireEvent.click(within(await openExport()).getByRole('menuitem', { name: 'Markdown' }));
  expect(click).not.toHaveBeenCalled();
  const alert = await screen.findByRole('alert');
  expect(alert.getAttribute('data-level')).toBe('error');
  expect(within(alert).getByText('导出失败，请重试')).toBeTruthy();
});

it.each(['~~~', '说明\n==='])(
  'keeps the note %j as text before a list in CommonMark',
  async (note) => {
    const address = 'https://www.example.com/a_b?x=1&y=%20';
    const { create } = setup(false, false, address, note);
    fireEvent.click(within(await openExport()).getByRole('menuitem', { name: 'Markdown' }));
    const text = await create.mock.calls[0]?.[0].text();
    if (!text) throw Error('missing Markdown');
    const { container } = render(<Markdown text={text} />);
    const output = within(container);
    expect(output.getAllByRole('heading')).toHaveLength(1);
    expect(container.querySelector('p')?.textContent).toBe(note);
    expect(container.querySelector('code')).toBeNull();
    expect(output.getByRole('listitem').textContent).toBe(address);
  },
);

it('checks the session again when a format is chosen before the menu rerenders', async () => {
  const { store, source, create } = setup();
  const item = within(await openExport()).getByRole('menuitem', { name: 'Markdown' });
  let done!: Promise<void>;
  act(() => {
    done = store.getState().grow('expand', 'r');
    item.click();
  });
  expect(store.getState().generating).toBe(true);
  await act(async () => {
    source.growRun(0).finish();
    await done;
  });
  expect(create).not.toHaveBeenCalled();
});

it('removes the transient link and releases the URL when the download fails', async () => {
  const { click, revoke } = setup();
  click.mockImplementation(() => {
    throw Error('failed click');
  });
  fireEvent.click(within(await openExport()).getByRole('menuitem', { name: 'OPML' }));
  expect(document.querySelector('a[download]')).toBeNull();
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:test');
  expect((await screen.findByRole('alert')).getAttribute('data-level')).toBe('error');
});
