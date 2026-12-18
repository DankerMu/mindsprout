'use client';

import { useRouter } from 'next/navigation';
import { ListFailure } from '../components/library/ListFailure';
import { MapLibrary } from '../components/library/MapLibrary';
import { Spinner } from '../components/ui/spinner';
import { useMapRepository } from './providers/MapRepositoryProvider';

export function MapLibraryClient() {
  const state = useMapRepository();
  const router = useRouter();
  if (state.status === 'opening') return <Spinner>正在加载导图…</Spinner>;
  // A failed open stays cached for the document (MapRepositoryProvider), so 重试 reloads it.
  if (state.status === 'failed')
    return (
      <ListFailure
        onRetry={() => {
          window.location.reload();
        }}
      />
    );
  return (
    <MapLibrary
      repository={state.repository}
      navigate={(href) => {
        router.push(href);
      }}
    />
  );
}
