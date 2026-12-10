import { useEffect, useRef, useState } from 'react';
import { useEditorStore } from './EditorSession';
import styles from './ImportDialog.module.css';

// The node menu's 导入文本… dialog ("Issue #553 triage, Revision 1"): non-modal like the library's
// dialogs, opened with the text input focused. 导入 is disabled while the text is blank after
// trimming or an AI session runs; it hands the text over as typed. 取消 and Escape only close.
// The caller owns the target, the store guards and where focus goes on close.
export function ImportDialog({
  onSubmit,
  onCancel,
}: {
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  const generating = useEditorStore((state) => state.generating);
  const [text, setText] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const blank = text.trim() === '';
  return (
    <dialog
      open
      aria-label="导入文本"
      className={styles.dialog}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!blank) onSubmit(text);
        }}
      >
        <textarea
          ref={input}
          className={styles.input}
          aria-label="要导入的文本"
          placeholder="粘贴一段文章或笔记，AI 提炼成这个节点下的分支"
          rows={6}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
        <div className={styles.actions}>
          <button type="submit" disabled={blank || generating}>
            导入
          </button>
          <button type="button" onClick={onCancel}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}
