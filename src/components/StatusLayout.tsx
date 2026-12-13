import Link from 'next/link';
import type { ReactNode } from 'react';

// Design D12 and spec page-states "Status pages share one layout": a heading, one sentence and one
// action. The heading is level 1 where it is the page's only heading (the /maps/[id] states) and
// level 2 under a page heading (/admin's 管理后台). The action is optional because on /admin the
// page's own 返回导图列表 link is the action; the layout must not add a second one.
export function StatusLayout({
  heading,
  sentence,
  action,
  headingLevel = 1,
}: {
  heading: string;
  sentence: string;
  action?: ReactNode;
  headingLevel?: 1 | 2;
}) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  return (
    <section className="flex flex-col items-center gap-3 px-4 py-16 text-center">
      <Heading className="text-xl font-semibold text-foreground">{heading}</Heading>
      <p className="text-sm text-muted-foreground">{sentence}</p>
      {action}
    </section>
  );
}

// The 返回导图列表 action: a link to the library, not a button.
export function LibraryLink() {
  return (
    <Link
      href="/"
      className="rounded-sm text-sm font-medium text-foreground underline underline-offset-4 outline-none hover:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      返回导图列表
    </Link>
  );
}
