import type { Metadata } from 'next';
import { SessionMenu } from '../components/account/SessionMenu';
import { tabTitle } from '../components/tab-title';
import { MapLibraryClient } from './MapLibraryClient';

// The root layout's template applies only to child segments, and this page shares its segment.
export const metadata: Metadata = { title: { absolute: tabTitle('导图列表') } };

export default function HomePage() {
  return (
    <main
      data-testid="app-ready"
      className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 wrap-anywhere"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold text-foreground">MindSprout</h1>
        <SessionMenu />
      </div>
      <MapLibraryClient />
    </main>
  );
}
