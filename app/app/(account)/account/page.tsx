import type { Metadata } from 'next';
import { AccountScreen } from '@/components/account/account-screen';
import { getAccount } from '@/lib/auth';

export const metadata: Metadata = { title: 'Account' };

export default async function AccountPage() {
  const { profile, user } = await getAccount();
  const providers = (user.app_metadata?.providers as string[] | undefined) ?? ['email'];
  return <AccountScreen name={profile.full_name ?? ''} email={profile.email} hasPassword={providers.includes('email')} />;
}
