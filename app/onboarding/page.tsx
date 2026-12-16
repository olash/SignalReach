import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getAccount } from '@/lib/auth';
import { availablePlatforms } from '@/lib/sources';
import { OnboardingWizard } from './wizard';

export const metadata: Metadata = { title: 'Set up your workspace' };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ new?: string; plan?: string }> }) {
  const { new: isNew, plan } = await searchParams;
  const { profile, limits, workspaces } = await getAccount();
  if (workspaces.length > 0 && !isNew) redirect('/app');
  const atLimit = workspaces.filter((w) => w.owner_id === profile.id).length >= limits.workspaces;
  return (
    <OnboardingWizard
      firstName={profile.full_name?.split(' ')[0] ?? null}
      limits={{ keywords: limits.keywordsPerWorkspace, platforms: limits.platforms, planName: limits.name }}
      available={availablePlatforms()}
      upgradePlan={plan === 'pro' || plan === 'agency' ? plan : null}
      hasWorkspaces={workspaces.length > 0}
      atLimit={atLimit}
    />
  );
}
