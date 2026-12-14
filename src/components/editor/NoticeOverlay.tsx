import type { NoticeAction, NoticeLevel } from '../../contexts/map/application/editor-store/notice';
import { textLinkClassName } from '../text-link';
import { Alert, AlertDescription } from '../ui/alert';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';

// The editor notice (design D11): an overlay at the top of its positioned container, the canvas
// area, so it takes no layout space and nothing below it moves. The wrapper lets pointer events
// through and only the narrow, centred alert takes them, so the canvas around it stays operable.
// z-40 sits above the canvas, its toolbar and the note panel, below the z-50 dialogs. The text has
// its own element; the action and 关闭提示 are its siblings. It stays until dismissed, replaced or
// cleared, with no timer, and is unmounted when there is no notice: never hidden in place, so the
// live specs' probe and the alert role see exactly what is shown. The store raises a text and its
// level together (notice.ts).
export function NoticeOverlay({
  notice,
  level,
  action,
  onDismiss,
}: {
  notice: string | null;
  level: NoticeLevel | null;
  action: NoticeAction | null;
  onDismiss: () => void;
}) {
  if (notice === null || level === null) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-40 flex justify-center px-4">
      <Alert
        variant={level}
        data-level={level}
        className="pointer-events-auto flex max-w-md items-center gap-2"
      >
        <AlertDescription className="min-w-0 flex-1">{notice}</AlertDescription>
        {action?.kind === 'relogin' && (
          <a
            href="/login?next=%2F"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(textLinkClassName, 'shrink-0 whitespace-nowrap')}
          >
            重新登录
          </a>
        )}
        <Button aria-label="关闭提示" onClick={onDismiss}>
          关闭
        </Button>
      </Alert>
    </div>
  );
}
