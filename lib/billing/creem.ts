import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { env } from '@/lib/env';
import type { PlanTier } from '@/lib/plans';

// Creem is the merchant of record: it charges in USD, handles sales tax and VAT, sends invoices
// and runs the customer portal. We call its REST API directly (https://docs.creem.io/api-reference).

export type PaidPlan = Exclude<PlanTier, 'free'>;

export function isBillingConfigured(): boolean {
  return !!(env.creemApiKey() && env.creemWebhookSecret() && env.creemProductPro() && env.creemProductAgency());
}

export function productForPlan(plan: PaidPlan): string | undefined {
  return plan === 'pro' ? env.creemProductPro() : env.creemProductAgency();
}

export function planForProduct(productId: string | null | undefined): PaidPlan | null {
  if (!productId) return null;
  if (productId === env.creemProductPro()) return 'pro';
  if (productId === env.creemProductAgency()) return 'agency';
  return null;
}

export function creemBaseUrl(): string {
  return env.creemEnvironment() === 'test' ? 'https://test-api.creem.io' : 'https://api.creem.io';
}

/** One call to Creem's API. The key never reaches the browser or the error message. */
async function creemFetch(path: string, opts: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<unknown> {
  const apiKey = env.creemApiKey();
  if (!apiKey) throw new Error('CREEM_API_KEY is not set');
  const method = opts.method ?? 'POST';
  const res = await fetch(`${creemBaseUrl()}${path}`, {
    method,
    headers: { 'x-api-key': apiKey, accept: 'application/json', ...(opts.body ? { 'content-type': 'application/json' } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    console.error(`[billing] Creem ${method} ${path} failed with ${res.status}: ${detail}`);
    throw new Error(`The payment provider returned an error (${res.status}).`);
  }
  return res.json();
}

const isoDate = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => {
    if (v === null || v === undefined || v === '') return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  });

const ref = z.union([z.string(), z.object({ id: z.string() }).loose()]);

/** The parts of a Creem subscription we use. Creem sends more; the rest is ignored. */
export const creemSubscription = z.object({
  id: z.string(),
  status: z.string(),
  product: ref,
  customer: z.union([z.string(), z.object({ id: z.string(), email: z.string().nullish(), external_id: z.string().nullish() }).loose()]),
  current_period_end_date: isoDate,
  canceled_at: isoDate,
  created_at: isoDate,
  updated_at: isoDate,
  metadata: z.record(z.string(), z.unknown()).nullish(),
});
export type CreemSubscription = z.infer<typeof creemSubscription>;

/** A completed checkout. For a plan it carries the new subscription, and our user id in metadata. */
export const creemCheckout = z.object({
  id: z.string(),
  request_id: z.string().nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
  customer: z.union([z.string(), z.object({ id: z.string(), email: z.string().nullish() }).loose()]).nullish(),
  subscription: z.union([z.string(), creemSubscription]).nullish(),
});

export const webhookEnvelope = z.object({
  id: z.string().optional(),
  eventType: z.string(),
  object: z.unknown(),
});

export const idOf = (v: string | { id: string }) => (typeof v === 'string' ? v : v.id);
export const emailOf = (v: CreemSubscription['customer']) => (typeof v === 'string' ? null : (v.email ?? null));

/** A checkout session for one plan, tied to the signed-in user by their id in metadata and request_id. */
export async function createCheckout(opts: { plan: PaidPlan; userId: string; email: string; successUrl: string }): Promise<string> {
  const product = productForPlan(opts.plan);
  if (!product || !isBillingConfigured()) throw new Error('Billing is not configured');
  const data = await creemFetch('/v1/checkouts', {
    body: {
      product_id: product,
      request_id: opts.userId,
      success_url: opts.successUrl,
      metadata: { user_id: opts.userId },
      ...(opts.email ? { customer: { email: opts.email } } : {}),
    },
  });
  return z.object({ checkout_url: z.string().url() }).parse(data).checkout_url;
}

/** A short-lived link to Creem's customer portal: update the card, cancel, download invoices. */
export async function createPortalUrl(customerId: string): Promise<string> {
  const data = await creemFetch('/v1/customers/billing', { body: { customer_id: customerId } });
  return z.object({ customer_portal_link: z.string().url() }).parse(data).customer_portal_link;
}

/** Move a running subscription to the other plan, charging or crediting the difference now. */
export async function changePlan(subscriptionId: string, plan: PaidPlan): Promise<CreemSubscription> {
  const product = productForPlan(plan);
  if (!product) throw new Error('Billing is not configured');
  const data = await creemFetch(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}/upgrade`, {
    body: { product_id: product, update_behavior: 'proration-charge-immediately' },
  });
  return creemSubscription.parse(data);
}

/**
 * Cancels at the end of the paid period whatever the store's default is, so the customer keeps
 * the plan they paid for (as the pricing page promises) and isn't charged again.
 */
export async function cancelAtPeriodEnd(subscriptionId: string): Promise<CreemSubscription> {
  const data = await creemFetch(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
    body: { mode: 'scheduled', onExecute: 'cancel' },
  });
  return creemSubscription.parse(data);
}

/** Undoes a scheduled cancellation: the subscription renews as before. */
export async function resumeSubscription(subscriptionId: string): Promise<CreemSubscription> {
  const data = await creemFetch(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}/resume`);
  return creemSubscription.parse(data);
}

/** The subscription events the webhook endpoint subscribes to, besides checkout.completed. */
export const SUBSCRIPTION_EVENTS = new Set([
  'subscription.active',
  'subscription.paid',
  'subscription.update',
  'subscription.trialing',
  'subscription.scheduled_cancel',
  'subscription.canceled',
  'subscription.expired',
  'subscription.past_due',
  'subscription.unpaid',
  'subscription.paused',
]);
export const WEBHOOK_EVENTS = ['checkout.completed', ...SUBSCRIPTION_EVENTS];

/**
 * Creem's subscription status in the words `effectivePlan` (and the SQL `effective_plan`) use:
 * active, on_trial and past_due keep the plan; cancelled keeps it until plan_ends_at; the rest are Free.
 */
export function planStatus(status: string): string {
  switch (status) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'on_trial';
    case 'scheduled_cancel':
      // Cancelled by the customer, still paid up until the end of the period.
      return 'cancelled';
    case 'past_due':
      return 'past_due';
    case 'paused':
      return 'paused';
    case 'unpaid':
      return 'unpaid';
    default:
      // canceled (the period has ended or it was stopped at once), expired, or anything new.
      return 'expired';
  }
}

/** Whether a subscription in this state gives access (a new one may replace the stored one). */
export function grantsAccess(status: string): boolean {
  return ['active', 'on_trial', 'past_due', 'cancelled'].includes(status);
}

/** The profile columns a subscription event sets. */
export function profileUpdateFromSubscription(sub: CreemSubscription, eventType?: string, now = Date.now()) {
  const productId = idOf(sub.product);
  const plan = planForProduct(productId);
  const periodEnd = sub.current_period_end_date;
  let status = plan ? planStatus(sub.status) : 'expired';
  // Creem sends subscription.expired up to a day after a period ended unpaid, without changing the
  // status. Unless the subscription has since renewed, that's the end of it.
  if (eventType === 'subscription.expired' && !(periodEnd && new Date(periodEnd).getTime() > now)) status = 'expired';
  const running = ['active', 'on_trial', 'past_due'].includes(status);
  const tier: PlanTier = plan ?? 'free';
  return {
    plan: tier,
    plan_status: status,
    plan_renews_at: running ? periodEnd : null,
    plan_ends_at: status === 'cancelled' ? periodEnd : status === 'expired' ? (sub.canceled_at ?? periodEnd ?? null) : null,
    creem_customer_id: idOf(sub.customer),
    creem_subscription_id: sub.id,
    creem_product_id: productId,
    creem_synced_at: sub.updated_at ?? sub.created_at ?? new Date(now).toISOString(),
  };
}

/**
 * Whether to apply this event to a profile that already has billing state. Creem can deliver events
 * late, twice or out of order, so an older copy of the same subscription is skipped, and an ended or
 * unpaid subscription that isn't the one on file can't take the plan away from the current one.
 */
export function shouldApply(
  stored: { creem_subscription_id: string | null; creem_synced_at: string | null },
  sub: Pick<CreemSubscription, 'id' | 'updated_at' | 'created_at'>,
  status: string,
): boolean {
  const stamp = sub.updated_at ?? sub.created_at;
  if (stored.creem_subscription_id === sub.id) {
    if (!stored.creem_synced_at || !stamp) return true;
    return new Date(stamp).getTime() >= new Date(stored.creem_synced_at).getTime();
  }
  return !stored.creem_subscription_id || grantsAccess(status);
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Checks a webhook delivery's signature. Creem signs either with Standard Webhooks headers
 * (webhook-id, webhook-timestamp, webhook-signature: "v1,<base64 HMAC-SHA256 of id.timestamp.body>",
 * keyed with the base64 part of a whsec_ secret) or, on older endpoints, with a creem-signature
 * header: the hex HMAC-SHA256 of the raw body keyed with the secret.
 */
export function verifyWebhook(body: string, headers: Headers, secret: string, now = Date.now()): boolean {
  const id = headers.get('webhook-id');
  const timestamp = headers.get('webhook-timestamp');
  const signatures = headers.get('webhook-signature');
  if (id && timestamp && signatures) {
    const ts = Number.parseInt(timestamp, 10);
    if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 300) return false;
    const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret, 'base64');
    const expected = createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64');
    return signatures.split(' ').some((part) => {
      const [version, signature] = part.split(',');
      return version === 'v1' && !!signature && safeEqual(signature, expected);
    });
  }
  const legacy = headers.get('creem-signature') ?? headers.get('x-creem-signature');
  if (!legacy) return false;
  const given = legacy.trim().replace(/^sha256=/i, '').toLowerCase();
  return safeEqual(given, createHmac('sha256', secret).update(body).digest('hex'));
}
