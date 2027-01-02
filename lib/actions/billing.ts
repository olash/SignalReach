'use server';
import { changePlan, createCheckout, createPortalUrl, isBillingConfigured, profileUpdateFromSubscription, shouldApply } from '@/lib/billing/creem';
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
        throw new ActionError('Your subscription is set to end. Resume it in Manage subscription first, then switch plans.');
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
