import type { NoticeAction, NoticeLevel } from '../../contexts/map/application/editor-store/notice';
import { textLinkClassName } from '../text-link';
import { Alert, AlertDescription } from '../ui/alert';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';

// The editor notice (design D11): an overlay at the top of its positioned container, the canvas
// area, so it takes no layout space and nothing below it moves. The wrapper lets pointer events
// through and only the narrow alert takes them, so the canvas around it stays operable.
// Placement against the canvas toolbar (React Flow's top-right panel: 188 px of buttons, 15 px
// margin, 47 px tall): the alert is centred in the band left of it, which ends 14rem (224 px) from
// the column's right edge. Below a 26.5rem (424 px) column that band cannot hold the text's
// 10rem minimum plus padding, so a container query on the canvas column moves the wrapper under
// the toolbar row (top 56 px) across the column. Either way the alert stays clear of the toolbar
// for columns of 320 px and wider, the width the e2e checks. The alert wraps: the text keeps
// 10rem and the action (重新登录 or 撤销并重试) and 关闭 drop to a row below it rather than crushing it. With 6 px vertical
// padding a two-line alert at the top ends at 62 px, above the note panel's 64 px top; every
// notice fits there while the column is 664 px or wider, and a narrower column may overlap the
// note panel (a known limit of the narrow-screen layout).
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
  onUndoRetry,
}: {
  notice: string | null;
  level: NoticeLevel | null;
  action: NoticeAction | null;
  onDismiss: () => void;
  onUndoRetry?: () => void;
}) {
  if (notice === null || level === null) return null;
  return (
    <div className="pointer-events-none absolute top-2 right-56 left-4 z-40 flex justify-center @max-[26.5rem]:top-14 @max-[26.5rem]:right-4">
      <Alert
        variant={level}
        data-level={level}
        className="pointer-events-auto flex max-w-md flex-wrap items-center gap-2 py-1.5"
      >
        <AlertDescription className="min-w-40 flex-1">{notice}</AlertDescription>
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
        {action?.kind === 'undo-retry' && (
          <Button className="shrink-0" onClick={onUndoRetry}>
            撤销并重试
          </Button>
        )}
        <Button aria-label="关闭提示" onClick={onDismiss}>
          关闭
        </Button>
      </Alert>
    </div>
  );
}
