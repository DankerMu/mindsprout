import { expect, type Page } from '@playwright/test';
import type { MindMap } from '../../src/contexts/map/domain/types';
import { item, nodeAt, open } from '../support/context-menu';
import { envelopeOf, seedRecords } from '../support/seed';

// One mock way to raise an editor notice of each level (notices spec): a refused Generate on the
// empty map's topic form (error), Delete on the selected primary root (warning) and a 精简 that keeps
// every child (info). Shared by e2e/notice-overlay.spec.ts and e2e/notice-probe.spec.ts.

export const NOTICE_LEVELS = ['error', 'warning', 'info'] as const;
type NoticeLevel = (typeof NOTICE_LEVELS)[number];

export const NOTICE_TEXT: Record<NoticeLevel, string> = {
  error: '生成失败：AI 拒绝了这个主题，请换一个主题',
  warning: '主根不能删除',
  info: '精简完成：没有可精简的内容',
};

// The globals.css token whose colour each level takes (design D11).
export const NOTICE_TOKEN: Record<NoticeLevel, string> = {
  error: 'destructive',
  warning: 'warning',
  info: 'info',
};

const leaf = (id: string, text: string) => ({ id, text, children: [] });
const mapOf = (level: NoticeLevel, root: MindMap['roots'][number]): MindMap => ({
  id: `notice-${level}`,
  title: level === 'error' ? '新导图' : `提示 ${level}`,
  createdAt: '2026-12-13T09:00:00.000Z',
  updatedAt: '2026-12-13T09:00:00.000Z',
  roots: [root],
});

export const NOTICE_MAPS: Record<NoticeLevel, MindMap> = {
  error: mapOf('error', leaf('root', '新导图')),
  warning: mapOf('warning', {
    id: 'root',
    text: '中心主题',
    children: [leaf('a', '分支 A'), leaf('b', '分支 B'), leaf('c', '分支 C')],
  }),
  info: mapOf('info', {
    id: 'root',
    text: 'mock:keep-all',
    children: [leaf('a', 'A'), leaf('b', 'B')],
  }),
};

// The editor alert, by the role and the control every notice holds.
export const editorNotice = (page: Page) =>
  page.getByRole('alert').filter({ has: page.getByRole('button', { name: '关闭提示' }) });

export async function openNoticeMap(page: Page, level: NoticeLevel): Promise<void> {
  const map = NOTICE_MAPS[level];
  await seedRecords(page, [envelopeOf(map)]);
  await page.goto(`/maps/${map.id}`);
  await expect(page.getByTestId('map-editor-ready')).toBeVisible();
  await expect(nodeAt(page, 'root')).toBeVisible();
}

export async function raiseNotice(page: Page, level: NoticeLevel): Promise<void> {
  if (level === 'error') {
    await page.getByRole('textbox', { name: '主题', exact: true }).fill('mock:refused');
    await page.getByRole('button', { name: '生成', exact: true }).click();
  } else if (level === 'warning') {
    await nodeAt(page, 'root').click();
    await page.keyboard.press('Delete');
  } else {
    await open(page, 'root');
    await item(page, 'AI 生长').click();
    await item(page, '精简').click();
  }
  await expect(editorNotice(page)).toHaveAttribute('data-level', level);
  await expect(editorNotice(page).getByText(NOTICE_TEXT[level], { exact: true })).toBeVisible();
}
