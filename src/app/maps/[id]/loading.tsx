import { MapStatus } from './MapStatus';

// Segment loading fallback for /maps/[id] (loading.md; spec page-states "Map opening"): the same
// markup as the editor's own loading state. No root or /admin loading file: a root one would wrap
// /login, /register, /settings and /admin with the library's text, and /admin keeps its h1 and its
// one 返回导图列表 link while the list loads in-page (spec account-admin).
export default function MapEditorLoading() {
  return <MapStatus kind="loading" />;
}
