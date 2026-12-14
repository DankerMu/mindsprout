import type { MindMap } from '../domain/types';

// The title and primary-root text MapLibrary gives a new map (design D14).
export const NEW_MAP_TITLE = '新导图';

/**
 * Whether a stored map is still exactly what 新建导图 created: title 新导图, a single primary root
 * with the default text and no children, note or colour, and no floating roots. A cleared note or
 * colour is a missing key. Chat history is not an input (design D14 "Chat history does not count").
 */
export function isUntouchedMap(map: MindMap): boolean {
  const [root, ...floating] = map.roots;
  return (
    map.title === NEW_MAP_TITLE &&
    root !== undefined &&
    floating.length === 0 &&
    root.text === NEW_MAP_TITLE &&
    root.children.length === 0 &&
    root.note === undefined &&
    root.color === undefined
  );
}
