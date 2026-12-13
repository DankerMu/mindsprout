import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// Task 3.3 (design D12, spec page-states "Each page sets its browser tab title"): the editor's tab
// title is `<map title> · MindSprout` and follows the live map title. EditorView renders a React
// `<title>`, which React hoists into <head> and removes on unmount, so the route's own title
// returns. The root has no children, so a Generate is admitted on `新导图`.

failOnConsoleNoise();

function setup(title: string) {
  const source = new FakeAiSource();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  const view = render(
    <EditorSession
      map={{ ...mapOf(node('r', [], { text: '根' })), title }}
      repository={new RecordingRepository()}
      generateSource={source}
    >
      <Probe />
      <EditorView />
    </EditorSession>,
  );
  return { source, view, state: () => store.getState() };
}

function titleElements(): HTMLTitleElement[] {
  return [...document.querySelectorAll('title')];
}

// One title element, in <head>, and it is the document's title.
function expectTabTitle(expected: string): void {
  const titles = titleElements();
  expect(titles).toHaveLength(1);
  expect(titles[0]?.parentElement).toBe(document.head);
  expect(titles[0]?.textContent).toBe(expected);
  expect(document.title).toBe(expected);
}

describe('EditorView tab title', () => {
  it('shows the loaded map title with the app name', () => {
    setup('读书笔记');
    expectTabTitle('读书笔记 · MindSprout');
  });

  it('follows a rename', () => {
    const { state } = setup('读书笔记');
    act(() => {
      state().rename('我的计划');
    });
    expectTabTitle('我的计划 · MindSprout');
  });

  it('follows a generation that names the map', async () => {
    const { source, state } = setup('新导图');
    expectTabTitle('新导图 · MindSprout');
    let done!: Promise<void>;
    act(() => {
      done = state().generate('学习 TypeScript');
    });
    await act(() =>
      source.run(0).push({ op: 'add_children', parentId: 'r', children: [{ id: 'a', text: 'A' }] }),
    );
    expectTabTitle('学习 TypeScript · MindSprout');
    await act(async () => {
      source.run(0).finish();
      await done;
    });
    expect(state().generating).toBe(false);
    expectTabTitle('学习 TypeScript · MindSprout');
  });

  it('removes its title on unmount', () => {
    const { view } = setup('读书笔记');
    expectTabTitle('读书笔记 · MindSprout');
    view.unmount();
    expect(titleElements()).toStrictEqual([]);
    expect(document.title).toBe('');
  });
});
