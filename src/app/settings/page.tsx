import type { Metadata } from 'next';
import { ProviderSettingsForm } from '../../components/account/ProviderSettingsForm';
import { SessionMenu } from '../../components/account/SessionMenu';
import { LibraryLink } from '../../components/StatusLayout';

export const metadata: Metadata = { title: '模型设置' };

export default function SettingsPage() {
  return (
    <main data-testid="settings-ready" className="mx-auto flex max-w-xl flex-col gap-6 px-4 py-8">
      <h1 className="text-xl font-semibold text-foreground">模型设置</h1>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <LibraryLink />
        <SessionMenu />
      </div>
      <ProviderSettingsForm />
    </main>
  );
}
