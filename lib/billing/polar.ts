import { createPolar, type models } from '@polar-sh/sdk/2026-10';
import { env } from '@/lib/env';
import type { PlanTier } from '@/lib/plans';

// Polar is the merchant of record: it charges in USD, handles sales tax and VAT, sends invoices
// and runs the customer portal. Docs: https://polar.sh/docs

export type PaidPlan = Exclude<PlanTier, 'free'>;

export function isBillingConfigured(): boolean {
  return !!(env.polarAccessToken() && env.polarWebhookSecret() && env.polarProductPro() && env.polarProductAgency());
}

let client: ReturnType<typeof createPolar> | null = null;

/** The server-side Polar client. The access token never reaches the browser. */
export function polar() {
  const accessToken = env.polarAccessToken();
  if (!accessToken) throw new Error('POLAR_ACCESS_TOKEN is not set');
  client ??= createPolar({ accessToken, environment: env.polarEnvironment(), timeout: 15 });
  return client;
}

export function productForPlan(plan: PaidPlan): string | undefined {
  return plan === 'pro' ? env.polarProductPro() : env.polarProductAgency();
}

export function planForProduct(productId: string | null | undefined): PaidPlan | null {
  if (!productId) return null;
  if (productId === env.polarProductPro()) return 'pro';
  if (productId === env.polarProductAgency()) return 'agency';
  return null;
}

/** A checkout session for one plan, tied to the signed-in user by their id (Polar's external customer id). */
export async function createCheckout(opts: {
  plan: PaidPlan;
  userId: string;
  email: string;
  name?: string | null;
  successUrl: string;
  returnUrl: string;
}): Promise<string> {
  const product = productForPlan(opts.plan);
  if (!product || !isBillingConfigured()) throw new Error('Billing is not configured');
  const checkout = await polar().checkouts.create({
    products: [product],
    external_customer_id: opts.userId,
    customer_email: opts.email || null,
    customer_name: opts.name || null,
    success_url: opts.successUrl,
    return_url: opts.returnUrl,
    metadata: { user_id: opts.userId },
  });
  return checkout.url;
}

/** A short-lived link to Polar's customer portal: change plan, update the card, cancel, download invoices. */
export async function createPortalUrl(userId: string, returnUrl: string): Promise<string> {
  const session = await polar().customerSessions.create({ external_customer_id: userId, return_url: returnUrl });
  return session.customer_portal_url;
}

/** The subscription events the webhook endpoint subscribes to. Each carries the whole subscription. */
export const SUBSCRIPTION_EVENTS = new Set([
  'subscription.created',
  'subscription.updated',
  'subscription.active',
  'subscription.canceled',
  'subscription.uncanceled',
  'subscription.revoked',
  'subscription.past_due',
  'subscription.cycled',
]);

export type PolarSubscription = Pick<
  models.Subscription,
  'id' | 'status' | 'product_id' | 'customer_id' | 'cancel_at_period_end' | 'current_period_end' | 'ends_at' | 'ended_at' | 'created_at' | 'modified_at'
> & { customer: Pick<models.SubscriptionCustomer, 'external_id' | 'email'> };

/**
 * Polar's subscription status in the words `effectivePlan` (and the SQL `effective_plan`) use:
 * active, on_trial and past_due keep the plan; cancelled keeps it until plan_ends_at; the rest are Free.
 */
export function planStatus(sub: Pick<PolarSubscription, 'status' | 'cancel_at_period_end'>): string {
  switch (sub.status) {
    case 'active':
      return sub.cancel_at_period_end ? 'cancelled' : 'active';
    case 'trialing':
      return sub.cancel_at_period_end ? 'cancelled' : 'on_trial';
    case 'past_due':
      return 'past_due';
    case 'paused':
      return 'paused';
    case 'unpaid':
      return 'unpaid';
    default:
      // canceled, incomplete_expired, trial_ended: it's over.
      return 'expired';
  }
}

/** Whether a subscription in this state gives access (a new one may replace the stored one). */
export function grantsAccess(status: string): boolean {
  return ['active', 'on_trial', 'past_due', 'cancelled'].includes(status);
}

/** The profile columns a subscription webhook sets. */
export function profileUpdateFromSubscription(sub: PolarSubscription) {
  const plan = planForProduct(sub.product_id);
  const status = plan ? planStatus(sub) : 'expired';
  const running = ['active', 'on_trial', 'past_due'].includes(status);
  const tier: PlanTier = plan ?? 'free';
  return {
    plan: tier,
    plan_status: status,
    plan_renews_at: running ? sub.current_period_end : null,
    plan_ends_at: status === 'cancelled' ? (sub.ends_at ?? sub.current_period_end) : (sub.ended_at ?? sub.ends_at ?? null),
    polar_customer_id: sub.customer_id,
    polar_subscription_id: sub.id,
    polar_product_id: sub.product_id,
    polar_synced_at: sub.modified_at ?? sub.created_at,
  };
}

/**
 * Whether to apply this event to a profile that already has billing state. Polar can deliver events
 * late or out of order, so an older copy of the same subscription is skipped, and an ended or unpaid
 * subscription that isn't the one on file can't take the plan away from the current one.
 */
export function shouldApply(
  stored: { polar_subscription_id: string | null; polar_synced_at: string | null },
  sub: Pick<PolarSubscription, 'id' | 'modified_at' | 'created_at'>,
  status: string,
): boolean {
  const at = new Date(sub.modified_at ?? sub.created_at).getTime();
  if (stored.polar_subscription_id === sub.id) {
    return !stored.polar_synced_at || at >= new Date(stored.polar_synced_at).getTime();
  }
  return !stored.polar_subscription_id || grantsAccess(status);
}
