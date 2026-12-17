import { useCallback, useRef, useState } from 'react';
import { isCompositionKey } from '../canvas/selection-input';
import { Button } from '../ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from '../ui/dialog';
import { Textarea } from '../ui/textarea';
import { useEditorStore } from './EditorSession';

// The node menu's 导入文本… dialog (design D7): the shared modal dialog, mounted while open, titled
// after its target and opened with the text input focused. The title holds the whole target text
// and is only truncated on screen, so the accessible name is always whole. 导入 is disabled while
// the text is blank after trimming, an AI session runs or AI is unavailable; it hands the text
// over as typed. 取消 and Escape only close; a press outside does nothing, so pasted text survives
// a stray click. The caller owns the target, the store guards and where focus goes on close, so
// the dialog returns focus nowhere itself (`finalFocus`).
export function ImportDialog({
  targetText,
  onSubmit,
  onCancel,
}: {
  targetText: string;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  const busy = useEditorStore((state) => state.generating || state.aiUnavailable);
  const [text, setText] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  // The portal mounts the text input a commit after this component, and Base UI moves the initial
  // focus a tick later still; focusing it as it attaches puts focus there in the same commit, as
  // before. Stable, so it runs once per mount.
  const attachInput = useCallback((element: HTMLTextAreaElement | null) => {
    input.current = element;
    element?.focus();
  }, []);
  const blank = text.trim() === '';
  return (
    <Dialog
      open
      modal
      disablePointerDismissal
      onOpenChange={(_open, details) => {
        // An Escape that ends IME composition belongs to the input method, not the dialog. Base
        // UI only checks `isComposing`; WebKit reports the composing Escape as keyCode 229.
        if (details.reason === 'escape-key' && isCompositionKey(details.event)) {
          details.cancel();
          return;
        }
        onCancel();
      }}
    >
      <DialogContent initialFocus={input} finalFocus={false} className="sm:max-w-lg">
        <DialogTitle className="truncate leading-normal">
          导入到「{targetText === '' ? '未命名节点' : targetText}」
        </DialogTitle>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!blank) onSubmit(text);
          }}
        >
          <Textarea
            ref={attachInput}
            aria-label="要导入的文本"
            placeholder="粘贴一段文章或笔记，AI 提炼成这个节点下的分支"
            rows={6}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
          <DialogFooter>
            <DialogClose render={<Button />}>取消</DialogClose>
            <Button type="submit" variant="default" disabled={blank || busy}>
              导入
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
