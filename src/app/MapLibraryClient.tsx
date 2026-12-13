'use client';

import { useRouter } from 'next/navigation';
import { MapLibrary } from '../components/library/MapLibrary';
import { Spinner } from '../components/ui/spinner';
import { useMapRepository } from './providers/MapRepositoryProvider';

export function MapLibraryClient() {
  const state = useMapRepository();
  const router = useRouter();
  if (state.status === 'opening') return <Spinner>正在加载导图…</Spinner>;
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
