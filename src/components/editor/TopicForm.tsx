import { useState } from 'react';
import { TOPIC_MAX_LENGTH } from '../../contexts/map/application/editor-store/editor-store';
import type { MindMap } from '../../contexts/map/domain/types';
import { selectMap, useEditorStore, useEditorStoreApi } from './EditorSession';
import styles from './TopicForm.module.css';

// The empty-canvas form ("Issue #310 Fixture Triage", 粘贴文本 mode "Issue #552 Fixture Triage"): a
// bar in normal flow, rendered only over an empty map (the store's own rule: one root, no
// children). It opens in 主题 and switches to 粘贴文本 with native radios. It never autofocuses: a
// focused input blocks the canvas shortcuts (selectionBlocked reads document.activeElement). Each
// mode keeps its own draft, and the mode and drafts survive a failed or undone session (the state
// lives above the empty check), so the user can retry. While any AI session runs, the inputs are
// read-only, the radios disabled and no action is offered.

type Mode = 'topic' | 'paste';

const MODES: readonly { mode: Mode; label: string }[] = [
  { mode: 'topic', label: '主题' },
  { mode: 'paste', label: '粘贴文本' },
];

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
  onChange: (mode: Mode) => void;
}

function ModeSwitch({ mode, disabled, onChange }: ModeSwitchProps) {
  return (
    <div className={styles.modes} role="radiogroup" aria-label="输入方式">
      {MODES.map((option) => (
        <label key={option.mode}>
          <input
            type="radio"
            name="topic-form-mode"
            checked={mode === option.mode}
            disabled={disabled}
            onChange={() => {
              onChange(option.mode);
            }}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

export function TopicForm() {
  const store = useEditorStoreApi();
  const empty = useEditorStore((state) => isEmptyMap(selectMap(state)));
  const generating = useEditorStore((state) => state.generating);
  const aiUnavailable = useEditorStore((state) => state.aiUnavailable);
  const [mode, setMode] = useState<Mode>('topic');
  const [topic, setTopic] = useState('');
  const [paste, setPaste] = useState('');
  if (!empty) return null;
  if (aiUnavailable) return <p className={styles.bar}>AI 未配置</p>;
  const valid = mode === 'topic' ? isValidTopic(topic) : isValidPaste(paste);
  return (
    <form
      className={styles.bar}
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
      <ModeSwitch mode={mode} disabled={generating} onChange={setMode} />
      {mode === 'topic' ? (
        <input
          className={styles.input}
          aria-label="主题"
          placeholder="输入一个主题，AI 生成导图骨架"
          value={topic}
          readOnly={generating}
          onChange={(event) => {
            setTopic(event.target.value);
          }}
        />
      ) : (
        <textarea
          className={styles.paste}
          aria-label="粘贴文本"
          placeholder="粘贴一段文章或笔记，AI 提炼成导图"
          rows={3}
          value={paste}
          readOnly={generating}
          onChange={(event) => {
            setPaste(event.target.value);
          }}
        />
      )}
      {!generating && (
        <button type="submit" disabled={!valid}>
          {mode === 'topic' ? '生成' : '导入'}
        </button>
      )}
    </form>
  );
}
