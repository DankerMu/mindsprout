'use client';

import { useRouter } from 'next/navigation';
import { MapLibrary } from '../components/library/MapLibrary';
import { useMapRepository } from './providers/MapRepositoryProvider';

export function MapLibraryClient() {
  const state = useMapRepository();
  const router = useRouter();
  if (state.status === 'opening')
    return (
      <p role="status" className="text-sm text-muted-foreground">
        正在加载导图…
      </p>
    );
  if (state.status === 'failed')
    return (
      <p role="alert" className="text-sm text-destructive">
        无法读取导图列表
      </p>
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
