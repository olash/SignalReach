import type { Metadata } from 'next';
import { BillingScreen } from '@/components/account/billing-screen';
import { getAccount } from '@/lib/auth';
import { isBillingConfigured } from '@/lib/billing/polar';
import { getUsage } from '@/lib/usage';

export const metadata: Metadata = { title: 'Billing' };

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ plan?: string; upgraded?: string }> }) {
  const sp = await searchParams;
  const { supabase, user, profile, plan, limits, workspaces } = await getAccount();
  const usage = await getUsage(supabase, user.id);
  return (
    <BillingScreen
      plan={plan}
      status={profile.plan_status}
      storedPlan={profile.plan}
      renewsAt={profile.plan_renews_at}
      endsAt={profile.plan_ends_at}
      hasSubscription={!!profile.polar_customer_id}
      usage={{ ...usage, workspaces: workspaces.filter((w) => w.owner_id === user.id).length }}
      limits={{ drafts: limits.draftsPerMonth, manualScans: limits.manualScansPerMonth, searches: limits.searchesPerMonth, workspaces: limits.workspaces }}
      billingConfigured={isBillingConfigured()}
      intent={sp.plan === 'pro' || sp.plan === 'agency' ? sp.plan : null}
      upgraded={sp.upgraded === '1'}
    />
  );
}
