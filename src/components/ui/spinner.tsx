import type { ReactNode } from 'react';

// shadcn's spinner (components.json name), with lucide's Loader2 path inlined because lucide-react
// is not a dependency (design D12). The one loading presentation: a status line whose text is
// exactly its children; the icon is aria-hidden and textless, and reduced motion keeps it still.
function Spinner({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      data-slot="spinner"
      className="flex items-center gap-2 text-sm text-muted-foreground"
    >
      <svg
        aria-hidden="true"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4 shrink-0 motion-safe:animate-spin"
      >
        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
      </svg>
      {children}
    </p>
  );
}

export { Spinner };
