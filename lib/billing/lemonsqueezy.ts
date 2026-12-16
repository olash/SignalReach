import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env';
import type { PlanTier } from '@/lib/plans';

// Lemon Squeezy is the merchant of record (handles VAT/sales tax). Docs: https://docs.lemonsqueezy.com/api

export function isBillingConfigured(): boolean {
  return !!(env.lemonApiKey() && env.lemonStoreId() && env.lemonVariantPro() && env.lemonVariantAgency());
}

export function variantForPlan(plan: Exclude<PlanTier, 'free'>): string | undefined {
  return plan === 'pro' ? env.lemonVariantPro() : env.lemonVariantAgency();
}

export function planForVariant(variantId: string | number | null | undefined): PlanTier | null {
  if (variantId === null || variantId === undefined) return null;
  const v = String(variantId);
  if (v === env.lemonVariantPro()) return 'pro';
  if (v === env.lemonVariantAgency()) return 'agency';
  return null;
}

export async function createCheckout(opts: {
  plan: Exclude<PlanTier, 'free'>;
  userId: string;
  email: string;
  name?: string | null;
  redirectUrl: string;
}): Promise<string> {
  const variant = variantForPlan(opts.plan);
  if (!variant || !isBillingConfigured()) throw new Error('Billing is not configured');
  const res = await fetch('https://api.lemonsqueezy.com/v1/checkouts', {
    method: 'POST',
    headers: {
      accept: 'application/vnd.api+json',
      'content-type': 'application/vnd.api+json',
      authorization: `Bearer ${env.lemonApiKey()}`,
    },
    body: JSON.stringify({
      data: {
        type: 'checkouts',
        attributes: {
          checkout_data: { email: opts.email, name: opts.name ?? undefined, custom: { user_id: opts.userId } },
          product_options: { redirect_url: opts.redirectUrl },
          checkout_options: { embed: false },
        },
        relationships: {
          store: { data: { type: 'stores', id: String(env.lemonStoreId()) } },
          variant: { data: { type: 'variants', id: String(variant) } },
        },
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Lemon Squeezy responded ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { data?: { attributes?: { url?: string } } };
  const url = json.data?.attributes?.url;
  if (!url) throw new Error('Lemon Squeezy did not return a checkout URL');
  return url;
}

export function verifySignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const digest = createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(digest, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface SubscriptionWebhook {
  meta: { event_name: string; custom_data?: { user_id?: string } | null };
  data: {
    id: string;
    type: string;
    attributes: {
      status?: string;
      variant_id?: number | string;
      customer_id?: number | string;
      user_email?: string;
      renews_at?: string | null;
      ends_at?: string | null;
      urls?: { customer_portal?: string; update_payment_method?: string };
    };
  };
}

export const SUBSCRIPTION_EVENTS = new Set([
  'subscription_created',
  'subscription_updated',
  'subscription_cancelled',
  'subscription_resumed',
  'subscription_expired',
  'subscription_paused',
  'subscription_unpaused',
  'subscription_payment_failed',
  'subscription_payment_success',
  'subscription_payment_recovered',
]);

/** Translate a subscription webhook into the profile columns it should set. */
export function profileUpdateFromWebhook(payload: SubscriptionWebhook) {
  const a = payload.data.attributes;
  const plan = planForVariant(a.variant_id);
  const status = a.status ?? 'active';
  return {
    plan: plan ?? 'free',
    plan_status: plan ? status : 'expired',
    plan_renews_at: a.renews_at ?? null,
    plan_ends_at: a.ends_at ?? null,
    ls_subscription_id: String(payload.data.id),
    ls_customer_id: a.customer_id !== undefined ? String(a.customer_id) : null,
    ls_variant_id: a.variant_id !== undefined ? String(a.variant_id) : null,
    ls_portal_url: a.urls?.customer_portal ?? null,
  } as const;
}
