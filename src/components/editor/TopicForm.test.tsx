import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { failOnConsoleNoise, nodeWrapper } from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { GenerateError } from '../../contexts/map/domain/errors';
import type { TreeOp } from '../../contexts/map/domain/tree-op';
import type { MindMap } from '../../contexts/map/domain/types';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// "Issue #310 Fixture Triage": the topic form, Stop and generation notices, rendered through
// EditorSession and EditorView over a real store and the #308 fake source. The store's own
// refusals throw synchronously, so a missing form guard shows only as a console or window error:
// failOnConsoleNoise plus the window error listener below must both stay empty.

failOnConsoleNoise();

const NEW_MAP: MindMap = { ...mapOf(node('r', [], { text: '中心主题' })), title: '新导图' };
const GROW: TreeOp = {
  op: 'add_children',
  parentId: 'r',
  children: [
    { id: 'a', text: 'A' },
    { id: 'b', text: 'B' },
  ],
};

const errors: unknown[] = [];
function recordError(event: ErrorEvent): void {
  errors.push(event.error);
}
beforeEach(() => {
  errors.length = 0;
  window.addEventListener('error', recordError);
});
// Unmount first: unmount-time errors count too, and a failure here must not skip the cleanup.
afterEach(() => {
  cleanup();
  window.removeEventListener('error', recordError);
  expect(errors).toStrictEqual([]);
});

function editor(map: MindMap = NEW_MAP) {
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
  const state = () => store.getState();
  return {
    source,
    state,
    async submit(topic: string) {
      fireEvent.change(topicInput(), { target: { value: topic } });
      await act(async () => {
        fireEvent.click(generateButton());
        await Promise.resolve();
      });
      expect(state().generating).toBe(true);
    },
    async push(op: TreeOp = GROW) {
      await act(() => source.run(0).push(op));
    },
    async ended() {
      await waitFor(() => {
        expect(state().generating).toBe(false);
      });
    },
  };
}

function topicInput(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('textbox', { name: '主题' });
}

function generateButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: '生成' });
}

function topicForm(): HTMLFormElement {
  const form = topicInput().form;
  if (form === null) throw new Error('the topic input is not inside a form');
  return form;
}

function formShown(): boolean {
  return (
    screen.queryByRole('textbox', { name: '主题' }) !== null ||
    screen.queryByRole('button', { name: '生成' }) !== null
  );
}

function stopShown(): boolean {
  return screen.queryByRole('button', { name: '停止生成' }) !== null;
}

describe('topic form on a new map', () => {
  it('shows the input and a 生成 enabled by valid text, as a bar between header and canvas', () => {
    editor();

    expect(topicInput().value).toBe('');
    expect(generateButton().disabled).toBe(true);
    fireEvent.change(topicInput(), { target: { value: '学习 TypeScript' } });
    expect(generateButton().disabled).toBe(false);
    expect(generateButton().type).toBe('submit');
    expect(stopShown()).toBe(false);
    const region = screen.getByRole('region', { name: '思维导图画布' });
    expect(screen.getByRole('banner').nextElementSibling).toBe(topicForm());
    expect(region.contains(topicForm())).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it.each([
    ['a root with a child', mapOf(node('r', [node('c')]))],
    ['a floating root', mapOf(node('r'), node('f', [], { position: { x: 300, y: 40 } }))],
  ])('renders no input and no 生成 on %s', (_label, map) => {
    editor({ ...map, title: '新导图' });

    expect(formShown()).toBe(false);
  });
});

describe('topic validity', () => {
  it.each([
    ['blank', ''],
    ['only spaces', '   '],
    ['201 ASCII characters', 'a'.repeat(201)],
    ['101 astral characters (202 code units)', '𐀀'.repeat(101)],
  ])('keeps 生成 disabled for %s and a form submit makes no request', (_label, topic) => {
    const { source, state } = editor();
    fireEvent.change(topicInput(), { target: { value: topic } });

    expect(generateButton().disabled).toBe(true);
    fireEvent.submit(topicForm());
    expect(source.runs).toHaveLength(0);
    expect(state().generating).toBe(false);
  });

  it.each([
    ['200 ASCII characters', 'a'.repeat(200), 'a'.repeat(200)],
    ['a padded topic trimming to 200', `  ${'b'.repeat(200)}  `, 'b'.repeat(200)],
  ])('enables 生成 for %s and submits the trimmed topic', async (_label, topic, trimmed) => {
    const form = editor();
    fireEvent.change(topicInput(), { target: { value: topic } });

    expect(generateButton().disabled).toBe(false);
    await act(async () => {
      fireEvent.submit(topicForm());
      await Promise.resolve();
    });
    expect(form.source.runs.map((run) => run.input)).toStrictEqual([
      { topic: trimmed, rootId: 'r' },
    ]);
    form.source.run(0).finish();
    await form.ended();
  });
});

describe('Grow on an empty root', () => {
  it('makes the input read-only, hides 生成 before the first op, then removes the form', async () => {
    const lock = editor();
    fireEvent.change(topicInput(), { target: { value: '保留的主题草稿' } });
    let done!: Promise<void>;
    await act(async () => {
      done = lock.state().grow('expand', 'r');
      await Promise.resolve();
    });

    expect(lock.state().generating).toBe(true);
    expect(topicInput().readOnly).toBe(true);
    expect(topicInput().value).toBe('保留的主题草稿');
    expect(screen.queryByRole('button', { name: '生成' })).toBeNull();
    expect(lock.source.growRuns).toHaveLength(1);

    await act(() =>
      lock.source.growRun(0).push({
        op: 'add_children',
        parentId: 'r',
        children: [{ id: 'grown', text: '第一个子节点' }],
      }),
    );
    expect(formShown()).toBe(false);
    lock.source.growRun(0).finish();
    await lock.ended();
    await done;
  });
});

describe('a running generation', () => {
  it('ignores a second submit: one request, no error', async () => {
    const lock = editor();
    await lock.submit('主题');

    fireEvent.submit(topicForm());
    expect(lock.source.runs).toHaveLength(1);
    lock.source.run(0).finish();
    await lock.ended();
  });

  it('makes the input read-only and hides 生成 before the first op', async () => {
    const lock = editor();
    await lock.submit('主题');

    expect(topicInput().readOnly).toBe(true);
    expect(topicInput().value).toBe('主题');
    expect(screen.queryByRole('button', { name: '生成' })).toBeNull();
    lock.source.run(0).finish();
    await lock.ended();
    expect(topicInput().readOnly).toBe(false);
    expect(generateButton().disabled).toBe(false);
  });

  it('grows the root text and the title, hides the form and keeps Stop after the first op', async () => {
    const lock = editor();
    await lock.submit('学习 TypeScript');
    expect(screen.getByTestId('editor-title').textContent).toBe('新导图');

    await lock.push();
    expect(formShown()).toBe(false);
    expect(stopShown()).toBe(true);
    expect(screen.getByTestId('editor-title').textContent).toBe('学习 TypeScript');
    expect(nodeWrapper('r').textContent).toBe('学习 TypeScript');
    lock.source.run(0).finish();
    await lock.ended();
    expect(stopShown()).toBe(false);
  });
});

describe('Stop', () => {
  it('shows from submit, before and after the first op, and ends the generation keeping nodes', async () => {
    const lock = editor();
    expect(stopShown()).toBe(false);
    await lock.submit('主题');
    expect(stopShown()).toBe(true);
    await lock.push();
    expect(stopShown()).toBe(true);

    const stop = screen.getByRole<HTMLButtonElement>('button', { name: '停止生成' });
    expect(stop.type).toBe('button');
    fireEvent.click(stop);
    expect(lock.state().generating).toBe(false);
    expect(stopShown()).toBe(false);
    expect(lock.source.run(0).signal.aborted).toBe(true);
    expect(['a', 'b'].map((id) => nodeWrapper(id).textContent)).toEqual(['A', 'B']);
    lock.source.run(0).finish();
  });
});

describe('manual editing while the form shows', () => {
  it('selects the root by click and creates a child with Tab, which hides the form', () => {
    const { state } = editor();
    const region = screen.getByRole('region', { name: '思维导图画布' });

    fireEvent.click(nodeWrapper('r'));
    expect(state().selectedIds).toEqual(['r']);
    expect(fireEvent.keyDown(region, { key: 'Tab' })).toBe(false);
    expect(state().map?.roots[0]?.children).toHaveLength(1);
    expect(state().editing?.created).toBe(true);
    expect(formShown()).toBe(false);
  });
});

describe('generation outcomes', () => {
  it('shows AI 未配置 in place of the input when AI is unavailable, the map unchanged', async () => {
    const lock = editor();
    const before = lock.state().map;
    await lock.submit('主题');

    lock.source.run(0).fail(new GenerateError('ai-unavailable'));
    await lock.ended();
    expect(screen.getByText('AI 未配置')).toBeTruthy();
    expect(formShown()).toBe(false);
    expect(lock.state().map).toBe(before);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the network failure notice and keeps the draft for a retry', async () => {
    const lock = editor();
    await lock.submit('主题');

    lock.source.run(0).fail(new GenerateError('network'));
    await lock.ended();
    expect(screen.getByRole('alert').textContent).toContain(
      '生成失败：网络连接失败，请检查网络后重试',
    );
    expect(topicInput().value).toBe('主题');
    expect(generateButton().disabled).toBe(false);
  });

  it('shows the session-expiry notice and the 重新登录 link without navigating', async () => {
    const lock = editor();
    const href = window.location.href;
    await lock.submit('主题');

    lock.source.run(0).fail(new GenerateError('unauthenticated'));
    await lock.ended();
    expect(screen.getByRole('alert').textContent).toContain(
      '登录已过期，请在新标签页重新登录后继续编辑',
    );
    expect(screen.getByRole('link', { name: '重新登录' }).getAttribute('href')).toBe(
      '/login?next=%2F',
    );
    expect(window.location.href).toBe(href);
  });
});

describe('a note draft when 生成 is clicked', () => {
  it('commits the draft before the generate group, so undo keeps the note', async () => {
    const lock = editor();
    act(() => {
      lock.state().setSelection(['r']);
    });
    const note = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '节点备注' });
    note.focus();
    fireEvent.change(note, { target: { value: '先写的备注' } });
    fireEvent.change(topicInput(), { target: { value: '主题' } });

    // fireEvent.click moves no focus; a browser focuses the button first, which blurs the note.
    act(() => {
      generateButton().focus();
    });
    await act(async () => {
      fireEvent.click(generateButton());
      await Promise.resolve();
    });
    expect(lock.state().map?.roots[0]?.note).toBe('先写的备注');
    await lock.push();
    lock.source.run(0).finish();
    await lock.ended();
    act(() => {
      lock.state().undo();
    });
    expect(lock.state().map?.roots).toStrictEqual([
      { id: 'r', text: '中心主题', note: '先写的备注', children: [] },
    ]);
  });
});

// "Issue #343 Fixture Triage": a generation that ends with focus on body hands it to the canvas,
// so the canvas-scoped Cmd/Ctrl+Z works at once. Keys go to document.activeElement, as a browser
// delivers them; fireEvent.click moves no focus, so each click focuses its button first.
describe('focus when a generation ends', () => {
  const DEEPEN: TreeOp = { op: 'add_children', parentId: 'a', children: [{ id: 'c', text: 'C' }] };

  function region(): HTMLElement {
    return screen.getByRole('region', { name: '思维导图画布' });
  }

  async function press(button: HTMLButtonElement) {
    act(() => {
      button.focus();
    });
    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });
  }

  async function clickGenerate(topic: string) {
    fireEvent.change(topicInput(), { target: { value: topic } });
    await press(generateButton());
  }

  async function submitWithEnter(topic: string) {
    fireEvent.change(topicInput(), { target: { value: topic } });
    act(() => {
      topicInput().focus();
    });
    await act(async () => {
      fireEvent.submit(topicForm());
      await Promise.resolve();
    });
  }

  function undoKey() {
    act(() => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'z', ctrlKey: true });
    });
  }

  it('moves focus to the canvas after a 生成 click completes', async () => {
    const lock = editor();
    await clickGenerate('主题');
    await lock.push();
    lock.source.run(0).finish();
    await lock.ended();

    expect(document.activeElement).toBe(region());
  });

  it('moves focus to the canvas after an Enter submit completes, and Ctrl+Z leaves the root', async () => {
    const lock = editor();
    await submitWithEnter('学习 TypeScript');
    await lock.push();
    expect(formShown()).toBe(false);
    lock.source.run(0).finish();
    await lock.ended();

    expect(document.activeElement).toBe(region());
    undoKey();
    expect(lock.state().map?.roots).toStrictEqual([{ id: 'r', text: '中心主题', children: [] }]);
  });

  it('moves focus to the canvas after Stop following two ops, and Ctrl+Z restores the map', async () => {
    const lock = editor();
    await clickGenerate('主题');
    await lock.push();
    await lock.push(DEEPEN);
    await press(screen.getByRole<HTMLButtonElement>('button', { name: '停止生成' }));
    lock.source.run(0).finish();
    await lock.ended();

    expect(document.activeElement).toBe(region());
    undoKey();
    expect(lock.state().map?.roots).toStrictEqual([{ id: 'r', text: '中心主题', children: [] }]);
  });

  it('moves focus to the canvas after a failure following one op', async () => {
    const lock = editor();
    await clickGenerate('主题');
    await lock.push();
    lock.source.run(0).fail(new GenerateError('network'));
    await lock.ended();

    expect(document.activeElement).toBe(region());
  });

  it('keeps focus and the draft on 主题 after an Enter submit fails before any op', async () => {
    const lock = editor();
    await submitWithEnter('主题');
    lock.source.run(0).fail(new GenerateError('network'));
    await lock.ended();

    expect(document.activeElement).toBe(topicInput());
    expect(topicInput().value).toBe('主题');
  });

  it.each([
    ['the note field', () => screen.getByRole('textbox', { name: '节点备注' })],
    ['the library link', () => screen.getByRole('link', { name: '返回导图列表' })],
  ])(
    'leaves focus on %s when the user moved it there during the generation',
    async (_label, target) => {
      const lock = editor();
      act(() => {
        lock.state().setSelection(['r']);
      });
      await clickGenerate('主题');
      await lock.push();
      act(() => {
        target().focus();
      });
      lock.source.run(0).finish();
      await lock.ended();

      expect(document.activeElement).toBe(target());
    },
  );
});

// "Issue #552 Fixture Triage" (Revision 1): the 粘贴文本 mode beside 主题. Expected texts and the
// import input come from the text-import spec and the Import notice table, not from the form.
describe('粘贴文本 mode', () => {
  const PASTED = '  第一段笔记\n第二段笔记  ';
  const IMPORTED: TreeOp = {
    op: 'add_children',
    parentId: 'r',
    children: [{ id: 'i', text: '导入的要点' }],
  };

  function modeRadio(name: '主题' | '粘贴文本'): HTMLInputElement {
    return within(screen.getByRole('radiogroup', { name: '输入方式' })).getByRole<HTMLInputElement>(
      'radio',
      { name },
    );
  }

  function pasteInput(): HTMLTextAreaElement {
    return screen.getByRole<HTMLTextAreaElement>('textbox', { name: '粘贴文本' });
  }

  function pasteForm(): HTMLFormElement {
    const form = pasteInput().form;
    if (form === null) throw new Error('the 粘贴文本 input is not inside a form');
    return form;
  }

  function importButton(): HTMLButtonElement {
    return screen.getByRole<HTMLButtonElement>('button', { name: '导入' });
  }

  function choosePaste(): void {
    fireEvent.click(modeRadio('粘贴文本'));
  }

  function shown(): boolean {
    return screen.queryByRole('form', { name: '生成导图' }) !== null;
  }

  async function startImport(text = PASTED) {
    const lock = editor();
    choosePaste();
    fireEvent.change(pasteInput(), { target: { value: text } });
    await act(async () => {
      fireEvent.click(importButton());
      await Promise.resolve();
    });
    expect(lock.state().generating).toBe(true);
    return lock;
  }

  it('opens in 主题 with native radios in a 输入方式 group', () => {
    editor();

    expect(modeRadio('主题').checked).toBe(true);
    expect(modeRadio('粘贴文本').checked).toBe(false);
    expect(modeRadio('主题').type).toBe('radio');
    expect(topicInput().value).toBe('');
    expect(generateButton().disabled).toBe(true);
    expect(screen.queryByRole('textbox', { name: '粘贴文本' })).toBeNull();
    expect(screen.queryByRole('button', { name: '导入' })).toBeNull();
  });

  it('switches both ways, keeping each draft, as the bar after the header with no autofocus', () => {
    editor();
    fireEvent.change(topicInput(), { target: { value: '主题草稿' } });

    choosePaste();
    expect(modeRadio('粘贴文本').checked).toBe(true);
    expect(screen.queryByRole('textbox', { name: '主题' })).toBeNull();
    expect(screen.queryByRole('button', { name: '生成' })).toBeNull();
    expect(pasteInput().tagName).toBe('TEXTAREA');
    expect(pasteInput().placeholder).toBe('粘贴一段文章或笔记，AI 提炼成导图');
    expect(pasteInput().value).toBe('');
    expect(importButton().type).toBe('submit');
    expect(screen.getByRole('banner').nextElementSibling).toBe(pasteForm());
    expect(document.activeElement).toBe(document.body);
    fireEvent.change(pasteInput(), { target: { value: '粘贴草稿' } });

    fireEvent.click(modeRadio('主题'));
    expect(topicInput().value).toBe('主题草稿');
    expect(screen.getByRole('banner').nextElementSibling).toBe(topicForm());
    choosePaste();
    expect(pasteInput().value).toBe('粘贴草稿');
  });

  it.each([
    ['empty', ''],
    ['only whitespace', ' \n\t '],
  ])('keeps 导入 disabled for %s text and a form submit makes no request', (_label, text) => {
    const { source, state } = editor();
    choosePaste();
    fireEvent.change(pasteInput(), { target: { value: text } });

    expect(importButton().disabled).toBe(true);
    fireEvent.submit(pasteForm());
    expect(source.importRuns).toHaveLength(0);
    expect(source.runs).toHaveLength(0);
    expect(state().generating).toBe(false);
  });

  it('enables 导入 for 10 000 characters: the editor has no length limit', () => {
    editor();
    choosePaste();
    fireEvent.change(pasteInput(), { target: { value: '文'.repeat(10_000) } });

    expect(importButton().disabled).toBe(false);
    expect(pasteInput().maxLength).toBe(-1);
  });

  it('submits one map-scope import with the text as typed, and a second submit sends nothing', async () => {
    const lock = await startImport();

    expect(lock.source.importRuns.map((run) => run.input)).toStrictEqual([
      {
        text: PASTED,
        scope: 'map',
        targetId: 'r',
        title: '新导图',
        roots: [{ id: 'r', text: '中心主题', children: [] }],
      },
    ]);
    expect(lock.source.runs).toHaveLength(0);
    fireEvent.submit(pasteForm());
    expect(lock.source.importRuns).toHaveLength(1);
    lock.source.importRun(0).finish();
    await lock.ended();
  });

  it.each(['主题', '粘贴文本'] as const)(
    'during Import, Grow, Generate and Chat the inputs are read-only, radios disabled, no action (%s mode)',
    async (mode) => {
      const lock = editor();
      if (mode === '粘贴文本') choosePaste();
      const field = () => (mode === '主题' ? topicInput() : pasteInput());
      const sessions = [
        () => lock.state().importText('文本', 'map'),
        () => lock.state().grow('expand', 'r'),
        () => lock.state().generate('主题'),
        // topic-generation "Chat on an empty map".
        () => {
          lock.state().setChatDraft('你好');
          return lock.state().sendChat();
        },
      ];
      const finishers = [
        () => {
          lock.source.importRun(0).finish();
        },
        () => {
          lock.source.growRun(0).finish();
        },
        () => {
          lock.source.run(0).finish();
        },
        () => {
          lock.source.chatRun(0).finish();
        },
      ];
      for (const [index, begin] of sessions.entries()) {
        let done!: Promise<void>;
        await act(async () => {
          done = begin();
          await Promise.resolve();
        });

        expect(field().readOnly).toBe(true);
        expect(modeRadio('主题').disabled).toBe(true);
        expect(modeRadio('粘贴文本').disabled).toBe(true);
        expect(screen.queryByRole('button', { name: '生成' })).toBeNull();
        expect(screen.queryByRole('button', { name: '导入' })).toBeNull();
        finishers[index]?.();
        await lock.ended();
        await done;
        expect(field().readOnly).toBe(false);
        expect(modeRadio('粘贴文本').disabled).toBe(false);
      }
    },
  );

  it('disappears after the first import op and keeps Stop', async () => {
    const lock = await startImport();
    expect(shown()).toBe(true);

    await act(() => lock.source.importRun(0).push(IMPORTED));
    expect(shown()).toBe(false);
    expect(stopShown()).toBe(true);
    lock.source.importRun(0).finish();
    await lock.ended();
  });

  it('disappears after a manual child is added in 粘贴文本 mode', () => {
    const { state } = editor();
    choosePaste();
    expect(shown()).toBe(true);

    fireEvent.click(nodeWrapper('r'));
    fireEvent.keyDown(screen.getByRole('region', { name: '思维导图画布' }), { key: 'Tab' });
    expect(state().map?.roots[0]?.children).toHaveLength(1);
    expect(shown()).toBe(false);
  });

  it('keeps the mode, the text and the notice after a network failure before any op', async () => {
    const lock = await startImport();

    lock.source.importRun(0).fail(new GenerateError('network'));
    await lock.ended();
    expect(screen.getByRole('alert').textContent).toContain(
      '导入失败：网络连接失败，请检查网络后重试',
    );
    expect(modeRadio('粘贴文本').checked).toBe(true);
    expect(pasteInput().value).toBe(PASTED);
    expect(importButton().disabled).toBe(false);
  });

  it('shows AI 未配置 in place of the whole form after an ai-unavailable import', async () => {
    const lock = await startImport();

    lock.source.importRun(0).fail(new GenerateError('ai-unavailable'));
    await lock.ended();
    expect(screen.getByText('AI 未配置')).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('textbox', { name: '粘贴文本' })).toBeNull();
    expect(screen.queryByRole('button', { name: '导入' })).toBeNull();
    expect(shown()).toBe(false);
  });

  it('returns in 粘贴文本 with its text when the completed import is undone', async () => {
    const lock = await startImport();
    await act(() => lock.source.importRun(0).push(IMPORTED));
    lock.source.importRun(0).finish();
    await lock.ended();
    expect(shown()).toBe(false);

    act(() => {
      lock.state().undo();
    });
    expect(lock.state().map?.roots).toStrictEqual([{ id: 'r', text: '中心主题', children: [] }]);
    expect(modeRadio('粘贴文本').checked).toBe(true);
    expect(pasteInput().value).toBe(PASTED);
    expect(importButton().disabled).toBe(false);
  });
});

// Task 6.6 (fixture #682): the form is built on the shared input, text area and button. The
// native elements, their rules and the bar layout stay; only the styling system changes.
describe('the shared controls', () => {
  const BAR = ['flex', 'flex-none', 'items-center', 'gap-2', 'border-b', 'border-border'];

  function classesOf(element: Element): string[] {
    return element.className.split(' ');
  }

  function radios(): HTMLInputElement[] {
    return within(screen.getByRole('radiogroup', { name: '输入方式' })).getAllByRole('radio');
  }

  it('builds the topic mode on the shared input and a filled submit button', () => {
    editor();
    fireEvent.change(topicInput(), { target: { value: '学习 TypeScript' } });

    expect(classesOf(topicForm())).toEqual(expect.arrayContaining(BAR));
    expect(topicInput().tagName).toBe('INPUT');
    expect(topicInput().dataset.slot).toBe('input');
    expect(classesOf(topicInput())).toEqual(
      expect.arrayContaining(['flex-1', 'min-w-0', 'max-w-[480px]']),
    );
    expect(generateButton().tagName).toBe('BUTTON');
    expect(generateButton().dataset.slot).toBe('button');
    expect(classesOf(generateButton())).toEqual(expect.arrayContaining(['bg-primary']));
    expect(generateButton().hasAttribute('aria-disabled')).toBe(false);
    expect(radios().map((radio) => radio.type)).toStrictEqual(['radio', 'radio']);
    for (const radio of radios()) expect(classesOf(radio)).toContain('accent-primary');
  });

  it('builds the 粘贴文本 mode on the shared text area: three rows, resizable in height only', () => {
    editor();
    fireEvent.click(
      within(screen.getByRole('radiogroup')).getByRole('radio', { name: '粘贴文本' }),
    );
    const paste = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '粘贴文本' });
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: '导入' });

    expect(paste.dataset.slot).toBe('textarea');
    expect(paste.rows).toBe(3);
    expect(classesOf(paste)).toEqual(
      expect.arrayContaining(['resize-y', 'flex-1', 'min-w-0', 'max-w-[480px]']),
    );
    expect(submit.dataset.slot).toBe('button');
    expect(submit.disabled).toBe(true);
    expect(submit.hasAttribute('disabled')).toBe(true);
    expect(submit.hasAttribute('aria-disabled')).toBe(false);
  });

  it('gives AI 未配置 the same bar as the form', async () => {
    const lock = editor();
    await lock.submit('主题');

    lock.source.run(0).fail(new GenerateError('ai-unavailable'));
    await lock.ended();
    const notConfigured = screen.getByText('AI 未配置');
    expect(notConfigured.tagName).toBe('P');
    expect(classesOf(notConfigured)).toEqual(expect.arrayContaining(BAR));
  });
});
