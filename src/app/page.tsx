import { SessionMenu } from '../components/account/SessionMenu';
import { MapLibraryClient } from './MapLibraryClient';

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
