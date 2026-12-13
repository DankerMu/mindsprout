import { describe, expect, it } from 'vitest';
import { APP_NAME, tabTitle } from './tab-title';

// Spec page-states "Each page sets its browser tab title": the expected strings are the spec's
// table, so the one home of the suffix cannot drift from it.
describe('tabTitle', () => {
  it('names the app MindSprout', () => {
    expect(APP_NAME).toBe('MindSprout');
  });

  it.each([
    ['登录', '登录 · MindSprout'],
    ['导图列表', '导图列表 · MindSprout'],
    ['读书笔记', '读书笔记 · MindSprout'],
    ['%s', '%s · MindSprout'],
  ])('suffixes %s with the app name', (name, expected) => {
    expect(tabTitle(name)).toBe(expected);
  });
});
