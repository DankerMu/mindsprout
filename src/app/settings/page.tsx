import Link from 'next/link';
import { ProviderSettingsForm } from '../../components/account/ProviderSettingsForm';
import { SessionMenu } from '../../components/account/SessionMenu';
import styles from '../../components/list-page.module.css';

export default function SettingsPage() {
  return (
    <main className={styles.page} data-testid="settings-ready">
      <h1>模型设置</h1>
      <Link href="/">返回导图列表</Link>
      <SessionMenu />
      <ProviderSettingsForm />
    </main>
  );
}
