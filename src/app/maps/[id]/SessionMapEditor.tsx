'use client';

import {
  SessionMenuView,
  SignOutAlert,
  useSessionMenu,
} from '../../../components/account/SessionMenu';
import { SessionMenuItems } from '../../../components/account/SessionMenuItems';
import { MapEditor } from './MapEditor';

// The editor page's client composition (design D13, task 10.2). It reads the session once and
// presents it twice: inline in the header from 640 px, and as the overflow menu's entries below
// it. Both share one state, so a refused 退出登录 from either shows one alert, in the header's alert
// slot, which every width shows.
export function SessionMapEditor({ id }: { id: string }) {
  const sessionMenu = useSessionMenu();
  return (
    <MapEditor
      id={id}
      header={<SessionMenuView {...sessionMenu} showAlert={false} />}
      overflowItems={<SessionMenuItems {...sessionMenu} />}
      headerAlert={sessionMenu.failed ? <SignOutAlert /> : undefined}
    />
  );
}
