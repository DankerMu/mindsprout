import { StatusLayout } from '../StatusLayout';
import { Button } from '../ui/button';

// Design D12 and spec page-states "Status pages share one layout": the 无法读取导图列表 row, shown
// wherever the library cannot list the maps. Level 2 because / already has the page heading.
export function ListFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <StatusLayout
      headingLevel={2}
      heading="无法读取导图列表"
      sentence="请检查网络后重试。"
      action={<Button onClick={onRetry}>重试</Button>}
    />
  );
}
