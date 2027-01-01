'use server';
import { createCheckout, isBillingConfigured } from '@/lib/billing/lemonsqueezy';
import { env } from '@/lib/env';
import { rateLimit } from '@/lib/server/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, currentUser, run } from './guard';

export async function startCheckout(plan: 'pro' | 'agency') {
  return run(async () => {
    if (!isBillingConfigured()) throw new ActionError('Billing is not set up yet on this deployment.');
    const { user } = await currentUser();
    await rateLimit('checkout', user.id);
    const { data: profile } = await createAdminClient().from('profiles').select('email, full_name').eq('id', user.id).single();
    const url = await createCheckout({
      plan,
      userId: user.id,
      email: profile?.email ?? user.email ?? '',
      name: profile?.full_name,
      redirectUrl: `${env.siteUrl()}/app/billing?upgraded=1`,
    });
    return { url };
  });
}
