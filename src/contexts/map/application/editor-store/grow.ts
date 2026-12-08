import type { AiSource, GrowAction, GrowInput } from '../../domain/generate-source';
import type { MindMap, NodeId } from '../../domain/types';
import type { GrowSessionBehavior } from './ai-session';
import { GROW_KEEP_ALL } from './grow-notice';
import { findNode } from './selection';

interface GrowHost {
  requireMap(action: string): MindMap;
  source(): AiSource | undefined;
  requireNotGenerating(action: string): void;
  requireIdle(action: string): void;
  refuse(code: 'no-source' | 'unknown-node' | 'not-condensable', message: string): never;
  start(
    map: MindMap,
    source: AiSource,
    input: GrowInput,
    behavior: GrowSessionBehavior,
  ): Promise<void>;
}

// Ordered Grow admission and input construction. ai-session owns the token, group, lock, stream,
// rejection/failure/end paths and stale checks; this module supplies only Grow's distinct behavior.
export function createGrow(host: GrowHost) {
  return (action: GrowAction, targetId: NodeId): Promise<void> => {
    const map = host.requireMap('grow');
    const source = host.source();
    if (source === undefined) host.refuse('no-source', 'grow needs a generate source');
    host.requireNotGenerating('grow');
    host.requireIdle('grow');
    const target = findNode(map, targetId);
    if (target === undefined) host.refuse('unknown-node', `node ${targetId} is not in the map`);
    if (action === 'condense' && target.children.length < 2) {
      host.refuse('not-condensable', 'condense needs a target with at least two children');
    }

    return host.start(
      map,
      source,
      { action, targetId, title: map.title, roots: map.roots },
      {
        expandTarget: target.collapsed === true,
        emptyNotice: action === 'condense' ? GROW_KEEP_ALL : null,
      },
    );
  };
}
