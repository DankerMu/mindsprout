import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { failOnConsoleNoise, nodeWrapper } from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { GenerateError } from '../../contexts/map/domain/errors';
import { EditorSession, useEditorStoreApi } from '../editor/EditorSession';
import { EditorView } from '../editor/EditorView';

// canvas-editing "Context menu", Disabled items, through the editor and the real registry. The
// reason of each disabled item; the menu's other behaviour is ContextMenu.test.tsx's.
failOnConsoleNoise();
const MAP = mapOf(
  node('r', [node('a', [node('aa'), node('ab', [node('aba'), node('abb')])]), node('b')]),
  node('f', [node('fc')], { position: { x: 700, y: 200 } }),
);
function setup() {
  const source = new FakeAiSource();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  render(
    <EditorSession map={MAP} repository={new RecordingRepository()} generateSource={source}>
      <Probe />
      <EditorView />
    </EditorSession>,
  );
  return { source, state: () => store.getState() };
}
function open(id: string) {
  fireEvent.contextMenu(nodeWrapper(id), { clientX: 130, clientY: 100 });
}
const item = (label: string) => screen.getByRole('menuitem', { name: label });
const TEN = [
  '添加子节点',
  '添加兄弟节点',
  '重命名',
  '删除',
  '折叠子节点',
  '设置颜色',
  '编辑备注',
  '脱离为浮动节点',
  'AI 生长',
  '导入文本…',
];
// canvas-editing "Context menu", Disabled items: the reasons of the spec table.
const REASONS = [
  '根节点没有兄弟节点',
  '主根不能删除',
  '主根不能脱离',
  '已经是浮动节点',
  'AI 未配置',
  '选中了多个节点',
  '至少需要两个子节点',
];
const COLORS = ['红', '橙', '黄', '绿', '蓝', '紫', '无颜色'];
const GROW = ['展开', '换个角度', '精简', '举例'];
// Every item of the named menu, in `labels`: a disabled one with a reason shows it as visible
// secondary text and has it as its description, and its name stays the label; any other item
// shows no reason and has no description.
function expectReasons(menuName: string, labels: string[], reasons: Record<string, string> = {}) {
  const menu = within(screen.getByRole('menu', { name: menuName }));
  expect(menu.getAllByRole('menuitem')).toHaveLength(labels.length);
  for (const label of labels) {
    const reason = reasons[label];
    if (reason === undefined) {
      const element = menu.getByRole('menuitem', { name: label });
      expect([label, element.getAttribute('aria-describedby')]).toStrictEqual([label, null]);
      expect(REASONS.filter((text) => element.textContent.includes(text))).toStrictEqual([]);
      continue;
    }
    const element = menu.getByRole('menuitem', { name: label, description: reason });
    expect(element.getAttribute('aria-disabled')).toBe('true');
    const text = within(element).getByText(reason);
    expect(text.parentElement).toBe(element);
    expect(text.id).toBe(element.getAttribute('aria-describedby'));
    expect(text.getAttribute('aria-hidden')).toBe('true');
    expect([...text.classList].filter((name) => name.startsWith('text-'))).toStrictEqual([
      'text-xs',
      'text-muted-foreground',
    ]);
  }
}

describe('disabled reasons', () => {
  it.each([
    [
      'the primary root',
      'r',
      { 添加兄弟节点: '根节点没有兄弟节点', 删除: '主根不能删除', 脱离为浮动节点: '主根不能脱离' },
    ],
    [
      'a floating root',
      'f',
      { 添加兄弟节点: '根节点没有兄弟节点', 脱离为浮动节点: '已经是浮动节点' },
    ],
  ])('shows each reason on %s', (_, id, reasons) => {
    setup();
    open(id);
    expectReasons('节点菜单', TEN, reasons);
  });

  it('shows 选中了多个节点 for a multi-selection, and AI 生长 opens no submenu', async () => {
    const { state } = setup();
    act(() => {
      state().setSelection(['a', 'b']);
    });
    open('a');
    const reasons = { 'AI 生长': '选中了多个节点', '导入文本…': '选中了多个节点' };
    expectReasons('节点菜单', TEN, reasons);
    const grow = item('AI 生长');
    fireEvent.click(grow);
    act(() => {
      grow.focus();
    });
    fireEvent.keyDown(grow, { key: 'ArrowRight' });
    // A submenu opened by a key press appears a frame later in jsdom.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(grow.getAttribute('aria-expanded')).not.toBe('true');
    expect(screen.queryByRole('menu', { name: 'AI 生长' })).toBeNull();
    expect(state().map).toBe(MAP);
  });

  it('shows AI 未配置 rather than 选中了多个节点 once AI is unavailable', async () => {
    const { source, state } = setup();
    await act(async () => {
      const done = state().grow('expand', 'b');
      source.growRun(0).fail(new GenerateError('ai-unavailable'));
      await done;
    });
    act(() => {
      state().setSelection(['a', 'b']);
    });
    open('a');
    expectReasons('节点菜单', TEN, { 'AI 生长': 'AI 未配置', '导入文本…': 'AI 未配置' });
  });

  it('shows 至少需要两个子节点 on 精简 alone for a node without children', () => {
    setup();
    open('aa');
    expectReasons('节点菜单', TEN);
    fireEvent.click(item('AI 生长'));
    expectReasons('AI 生长', GROW, { 精简: '至少需要两个子节点' });
  });

  it('shows no reason in the menu or its two submenus when every item is enabled', () => {
    setup();
    open('ab');
    expectReasons('节点菜单', TEN);
    fireEvent.click(item('设置颜色'));
    expectReasons('设置颜色', COLORS);
    fireEvent.click(item('AI 生长'));
    expectReasons('AI 生长', GROW);
  });
});
