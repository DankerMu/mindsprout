import type { AiSource, ImportInput, ImportScope } from '../../domain/generate-source';
import type { MindMap, MindNode, NodeId } from '../../domain/types';
import { findNode } from './selection';

interface ImportHost {
  requireMap(action: string): MindMap;
  source(): AiSource | undefined;
  requireNotGenerating(action: string): void;
  requireIdle(action: string): void;
  // Generate's check: the single empty root of the map, or a not-empty refusal.
  requireEmptyRoot(map: MindMap, action: string): MindNode;
  refuse(code: 'no-source' | 'unknown-node', message: string): never;
  start(map: MindMap, source: AiSource, input: ImportInput, expandTarget: boolean): Promise<void>;
}

const ACTION = 'importText';

function nodeTarget(map: MindMap, targetId: NodeId | undefined): MindNode | undefined {
  return targetId === undefined ? undefined : findNode(map, targetId);
}

// Ordered Import admission and input construction (design D11). ai-session owns the token, group,
// lock, stream, rename and end paths; this module supplies only Import's target and expansion.
// Map scope targets the primary root and ignores `targetId`; node scope needs a known node. The
// text is sent as typed: the forms own blank-text enablement.
export function createImport(host: ImportHost) {
  return (text: string, scope: ImportScope, targetId?: NodeId): Promise<void> => {
    const map = host.requireMap(ACTION);
    const source = host.source();
    if (source === undefined) host.refuse('no-source', `${ACTION} needs a generate source`);
    host.requireNotGenerating(ACTION);
    host.requireIdle(ACTION);
    const target = scope === 'map' ? host.requireEmptyRoot(map, ACTION) : nodeTarget(map, targetId);
    if (target === undefined) {
      host.refuse('unknown-node', `node ${String(targetId)} is not in the map`);
    }

    return host.start(
      map,
      source,
      { text, scope, targetId: target.id, title: map.title, roots: map.roots },
      scope === 'node' && target.collapsed === true,
    );
  };
}
