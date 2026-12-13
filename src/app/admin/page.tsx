import type { Metadata } from 'next';
import { AdminUserList } from '../../components/account/AdminUserList';
import { SessionMenu } from '../../components/account/SessionMenu';
import { LibraryLink } from '../../components/StatusLayout';

export const metadata: Metadata = { title: '管理后台' };

export default function AdminPage() {
  return (
    <main
      data-testid="admin-ready"
      className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 wrap-anywhere"
    >
      <h1 className="text-xl font-semibold text-foreground">管理后台</h1>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <LibraryLink />
        <SessionMenu />
      </div>
      <AdminUserList />
    </main>
  );
}
