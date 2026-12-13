// The one home of the browser tab title's suffix (design D12, spec page-states "Each page sets its
// browser tab title"). A plain module, so the server root layout, the library page's metadata and
// the client editor all read it.
export const APP_NAME = 'MindSprout';

export function tabTitle(name: string): string {
  return `${name} · ${APP_NAME}`;
}
