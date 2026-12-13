import { LibraryLink, StatusLayout } from '../../../components/StatusLayout';
import { Spinner } from '../../../components/ui/spinner';

// The /maps/[id] states other than the editor itself (design "Fixture — issue #16"): specs
// map-library "Stale link" / "Unreadable map" and map-persistence "Future version". error.tsx
// reuses the error state for render-time throws. Every state but loading is a row of the status
// layout; loading is the shared loading presentation (design D12).

export type MapStatusKind = 'loading' | 'not-found' | 'future-version' | 'error';

const ROWS: Record<Exclude<MapStatusKind, 'loading'>, { heading: string; sentence: string }> = {
  'not-found': { heading: '找不到这张导图', sentence: '它可能已被删除，或链接有误。' },
  'future-version': { heading: '此导图由更新版本创建', sentence: '请刷新页面后重试。' },
  error: { heading: '无法打开这张导图', sentence: '导图数据无法读取。' },
};

export function MapStatus({ kind }: { kind: MapStatusKind }) {
  if (kind === 'loading') {
    return (
      <main>
        <Spinner>正在打开…</Spinner>
      </main>
    );
  }
  const { heading, sentence } = ROWS[kind];
  return (
    <main>
      <StatusLayout heading={heading} sentence={sentence} action={<LibraryLink />} />
    </main>
  );
}
