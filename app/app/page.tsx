import { redirect } from 'next/navigation';
import { getAccount } from '@/lib/auth';

export default async function AppIndex() {
  const { workspaces } = await getAccount();
  redirect(workspaces[0] ? `/app/${workspaces[0].id}/inbox` : '/onboarding');
}
