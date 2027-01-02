'use server';
import {
  cancelAtPeriodEnd,
  changePlan,
  createCheckout,
  createPortalUrl,
  isBillingConfigured,
  profileUpdateFromSubscription,
  resumeSubscription,
  shouldApply,
  type CreemSubscription,
} from '@/lib/billing/creem';
import { env } from '@/lib/env';
import { effectivePlan } from '@/lib/plans';
import { rateLimit } from '@/lib/server/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, currentUser, run } from './guard';

/**
 * Free (or lapsed) accounts get a Creem checkout link. Someone who already pays is moved to the
 * other plan on the same subscription, so no one ends up paying for two.
 */
export async function startCheckout(plan: 'pro' | 'agency') {
  return run(async (): Promise<{ url: string } | { changed: true }> => {
    if (!isBillingConfigured()) throw new ActionError('Billing is not set up yet on this deployment.');
    const { user } = await currentUser();
    await rateLimit('checkout', user.id);
    const db = createAdminClient();
    const { data: profile } = await db
      .from('profiles')
      .select('email, plan, plan_status, plan_ends_at, creem_subscription_id, creem_synced_at')
      .eq('id', user.id)
      .single();

    if (profile?.creem_subscription_id && effectivePlan(profile) !== 'free') {
      if (effectivePlan(profile) === plan) throw new ActionError('You are already on this plan.');
      if (profile.plan_status === 'cancelled') {
        throw new ActionError('Your plan is set to end. Resume it first, then switch plans.');
      }
      const sub = await changePlan(profile.creem_subscription_id, plan);
      // Show the new plan straight away; the webhook that follows says the same thing.
      const update = profileUpdateFromSubscription(sub);
      if (shouldApply(profile, sub, update.plan_status)) await db.from('profiles').update(update).eq('id', user.id);
      return { changed: true };
    }

    const url = await createCheckout({
      plan,
      userId: user.id,
      email: profile?.email ?? user.email ?? '',
      successUrl: `${env.siteUrl()}/app/billing?upgraded=1`,
    });
    return { url };
  });
}

/** Creem's customer portal: update the card, cancel, download invoices. */
export async function openBillingPortal() {
  return run(async () => {
    if (!isBillingConfigured()) throw new ActionError('Billing is not set up yet on this deployment.');
    const { user } = await currentUser();
    await rateLimit('checkout', user.id);
    const { data: profile } = await createAdminClient().from('profiles').select('creem_customer_id').eq('id', user.id).single();
    if (!profile?.creem_customer_id) throw new ActionError('There is no subscription on this account yet.');
    return { url: await createPortalUrl(profile.creem_customer_id) };
  });
}

const SUBSCRIPTION_COLUMNS = 'plan, plan_status, plan_ends_at, creem_subscription_id, creem_synced_at';

/** Runs a change on the caller's paid subscription and shows the result straight away. */
async function changeSubscription(
  act: (subscriptionId: string) => Promise<CreemSubscription>,
  check: (status: string) => string | null,
) {
  if (!isBillingConfigured()) throw new ActionError('Billing is not set up yet on this deployment.');
  const { user } = await currentUser();
  await rateLimit('checkout', user.id);
  const db = createAdminClient();
  const { data: profile } = await db.from('profiles').select(SUBSCRIPTION_COLUMNS).eq('id', user.id).single();
  if (!profile?.creem_subscription_id || effectivePlan(profile) === 'free') throw new ActionError('There is no active subscription on this account.');
  const problem = check(profile.plan_status);
  if (problem) throw new ActionError(problem);
  const sub = await act(profile.creem_subscription_id);
  // The webhook that follows says the same thing; this just saves the customer a refresh.
  const update = profileUpdateFromSubscription(sub);
  if (shouldApply(profile, sub, update.plan_status)) await db.from('profiles').update(update).eq('id', user.id);
  return { status: update.plan_status, endsAt: update.plan_ends_at };
}

/** Cancels at the end of the paid period: the plan stays until then and nothing more is charged. */
export async function cancelPlan() {
  return run(() => changeSubscription(cancelAtPeriodEnd, (status) => (status === 'cancelled' ? 'Your plan is already set to end.' : null)));
}

/** Takes back a cancellation before the period ends. */
export async function resumePlan() {
  return run(() => changeSubscription(resumeSubscription, (status) => (status === 'cancelled' ? null : 'Your plan is not set to end.')));
}
