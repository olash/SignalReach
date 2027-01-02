'use server';
import { createCheckout, createPortalUrl, isBillingConfigured } from '@/lib/billing/polar';
import { env } from '@/lib/env';
import { effectivePlan } from '@/lib/plans';
import { rateLimit } from '@/lib/server/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, currentUser, run } from './guard';

export async function startCheckout(plan: 'pro' | 'agency') {
  return run(async () => {
    if (!isBillingConfigured()) throw new ActionError('Billing is not set up yet on this deployment.');
    const { user } = await currentUser();
    await rateLimit('checkout', user.id);
    const { data: profile } = await createAdminClient()
      .from('profiles')
      .select('email, full_name, plan, plan_status, plan_ends_at, polar_subscription_id')
      .eq('id', user.id)
      .single();
    const billingUrl = `${env.siteUrl()}/app/billing`;
    // Someone who already pays switches plan in the portal, so no one ends up paying for two subscriptions.
    if (profile?.polar_subscription_id && effectivePlan(profile) !== 'free') {
      return { url: await createPortalUrl(user.id, billingUrl) };
    }
    const url = await createCheckout({
      plan,
      userId: user.id,
      email: profile?.email ?? user.email ?? '',
      name: profile?.full_name,
      successUrl: `${billingUrl}?upgraded=1&checkout_id={CHECKOUT_ID}`,
      returnUrl: billingUrl,
    });
    return { url };
  });
}

/** Polar's customer portal: change plan, update the card, cancel, download invoices. */
export async function openBillingPortal() {
  return run(async () => {
    if (!isBillingConfigured()) throw new ActionError('Billing is not set up yet on this deployment.');
    const { user } = await currentUser();
    await rateLimit('checkout', user.id);
    const { data: profile } = await createAdminClient().from('profiles').select('polar_customer_id').eq('id', user.id).single();
    if (!profile?.polar_customer_id) throw new ActionError('There is no subscription on this account yet.');
    return { url: await createPortalUrl(user.id, `${env.siteUrl()}/app/billing`) };
  });
}
