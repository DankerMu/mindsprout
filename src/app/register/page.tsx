import type { Metadata } from 'next';
import { CredentialsForm } from '../../components/account/CredentialsForm';

export const metadata: Metadata = { title: '注册' };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; native?: string | string[] }>;
}) {
  const { next: nextParam, native } = await searchParams;
  const next = typeof nextParam === 'string' ? nextParam : null;
  return <CredentialsForm mode="register" next={next} native={native === '1'} />;
}
