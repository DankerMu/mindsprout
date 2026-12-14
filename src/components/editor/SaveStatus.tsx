import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { Button } from '../ui/button';

const LABELS: Record<EditorState['saveState'], string> = {
  saved: '已保存',
  saving: '保存中…',
  failed: '保存失败',
};

// The header's save status (design D10, task 6.3): it renders the store's save state and derives
// nothing. Each label is the exact text of its own element; 保存失败 adds 重试 beside it. The box
// keeps one size in every state, wide enough for 保存失败 with 重试, so nothing else in the header
// moves when the state changes. aria-live announces changes; it has no role, so it never competes
// with the spinner's role="status".
export function SaveStatus({
  state,
  onRetry,
}: {
  state: EditorState['saveState'];
  onRetry: () => void;
}) {
  const failed = state === 'failed';
  return (
    <div
      data-testid="save-status"
      aria-live="polite"
      className="flex h-8 w-32 shrink-0 items-center gap-2 text-sm whitespace-nowrap"
    >
      <span className={failed ? 'text-destructive' : 'text-muted-foreground'}>{LABELS[state]}</span>
      {failed && <Button onClick={onRetry}>重试</Button>}
    </div>
  );
}
