import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { TOPIC_MAX_LENGTH } from '../../contexts/map/application/editor-store/editor-store';
import type { MindMap } from '../../contexts/map/domain/types';
import { textLinkClassName } from '../text-link';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { selectMap, useEditorStore, useEditorStoreApi } from './EditorSession';

// The empty-canvas form ("Issue #310 Fixture Triage", 粘贴文本 mode "Issue #552 Fixture Triage"): a
// bar in normal flow, rendered only over an empty map (the store's own rule: one root, no
// children). It opens in 主题 and switches to 粘贴文本 with native radios. It never autofocuses: a
// focused input blocks the canvas shortcuts (selectionBlocked reads document.activeElement). Each
// mode keeps its own draft, and the mode and drafts survive a failed or undone session (the state
// lives above the empty check), so the user can retry. The topic draft lives in the editor store,
// where 撤销并重试 fills it (design D9). While any AI session runs, the inputs are
// read-only, the radios disabled and no action is offered. The bar takes its own height (flex: none),
// so it shrinks the canvas instead of covering the root node; the 粘贴文本 box resizes only in
// height so it never pushes 导入 out of the bar.

type Mode = 'topic' | 'paste';

const MODES: readonly { mode: Mode; label: string }[] = [
  { mode: 'topic', label: '主题' },
  { mode: 'paste', label: '粘贴文本' },
];

// Positioned so a cover (the chat drawer's backdrop) can lie over the whole bar.
const BAR = 'relative flex flex-none items-center gap-2 border-b border-border px-4 py-2';
const TEXT_BOX = 'max-w-[480px] min-w-0 flex-1';

function isEmptyMap(map: MindMap): boolean {
  const [root, ...floating] = map.roots;
  return root?.children.length === 0 && floating.length === 0;
}

function isValidTopic(draft: string): boolean {
  const length = draft.trim().length;
  return length > 0 && length <= TOPIC_MAX_LENGTH;
}

// The editor sets no length limit on pasted text; only blank text is refused.
function isValidPaste(draft: string): boolean {
  return draft.trim().length > 0;
}

interface ModeSwitchProps {
  mode: Mode;
  disabled: boolean;
  inert: boolean;
  onChange: (mode: Mode) => void;
}

function ModeSwitch({ mode, disabled, inert, onChange }: ModeSwitchProps) {
  return (
    <div className="flex flex-none gap-2" role="radiogroup" aria-label="输入方式" inert={inert}>
      {MODES.map((option) => (
        <Label key={option.mode} className="whitespace-nowrap">
          <input
            type="radio"
            className="accent-primary"
            name="topic-form-mode"
            checked={mode === option.mode}
            disabled={disabled}
            onChange={() => {
              onChange(option.mode);
            }}
          />
          {option.label}
        </Label>
      ))}
    </div>
  );
}

// The drawer's backdrop covers the bar and guide separately. Keep the covers outside
// the inert content so a press still closes the drawer without activating a control.
export function TopicForm({ inert = false, cover }: { inert?: boolean; cover?: ReactNode }) {
  const store = useEditorStoreApi();
  const empty = useEditorStore((state) => isEmptyMap(selectMap(state)));
  const generating = useEditorStore((state) => state.generating);
  const aiUnavailable = useEditorStore((state) => state.aiUnavailable);
  const [mode, setMode] = useState<Mode>('topic');
  const topic = useEditorStore((state) => state.topicDraft);
  const [paste, setPaste] = useState('');
  if (!empty) return null;
  const valid = mode === 'topic' ? isValidTopic(topic) : isValidPaste(paste);
  const bar = aiUnavailable ? (
    <p className={BAR}>
      AI 未配置
      {cover}
    </p>
  ) : (
    <form
      className={BAR}
      aria-label="生成导图"
      onSubmit={(event) => {
        event.preventDefault();
        // The store throws for a second or an invalid submit; here either is a no-op.
        const current = store.getState();
        if (current.generating || !valid) return;
        // The pasted text goes as typed; only the topic is trimmed (by the store).
        void (mode === 'topic' ? current.generate(topic) : current.importText(paste, 'map'));
      }}
    >
      <ModeSwitch mode={mode} disabled={generating} inert={inert} onChange={setMode} />
      {mode === 'topic' ? (
        <Input
          className={TEXT_BOX}
          aria-label="主题"
          placeholder="输入一个主题，AI 生成导图骨架"
          value={topic}
          readOnly={generating}
          inert={inert}
          onChange={(event) => {
            store.getState().setTopicDraft(event.target.value);
          }}
        />
      ) : (
        <Textarea
          className={`${TEXT_BOX} resize-y`}
          aria-label="粘贴文本"
          placeholder="粘贴一段文章或笔记，AI 提炼成导图"
          rows={3}
          value={paste}
          readOnly={generating}
          inert={inert}
          onChange={(event) => {
            setPaste(event.target.value);
          }}
        />
      )}
      {!generating && (
        <Button variant="default" type="submit" disabled={!valid} inert={inert}>
          {mode === 'topic' ? '生成' : '导入'}
        </Button>
      )}
      {cover}
    </form>
  );
  return (
    <>
      {bar}
      <section className="relative flex-none border-b border-border bg-muted px-4 py-2 text-sm">
        <div
          className="flex flex-wrap items-baseline gap-x-5 gap-y-1 max-sm:flex-col"
          inert={inert}
        >
          <h2 className="font-semibold">开始方式</h2>
          <ul className="flex list-disc flex-wrap gap-x-7 pl-4 text-muted-foreground max-sm:flex-col">
            {!aiUnavailable && (
              <>
                <li>输入主题，AI 生成导图骨架</li>
                <li>粘贴文本，AI 提炼成导图</li>
              </>
            )}
            <li>按 Tab 给根节点添加子节点，手动搭建</li>
          </ul>
          {aiUnavailable && (
            <Link href="/settings" className={textLinkClassName}>
              去模型设置
            </Link>
          )}
        </div>
        {cover}
      </section>
    </>
  );
}
