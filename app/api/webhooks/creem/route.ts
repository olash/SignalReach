import { NextResponse } from 'next/server';
import {
  creemCheckout,
  creemSubscription,
  emailOf,
  idOf,
  profileUpdateFromSubscription,
  shouldApply,
  SUBSCRIPTION_EVENTS,
  verifyWebhook,
  webhookEnvelope,
  type CreemSubscription,
} from '@/lib/billing/creem';
import { env } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asUserId = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null);

// Creem signs each delivery and retries anything but a 2xx a few times, so events we can't act on
// are acknowledged with a 202; only a database error asks for a retry.
export async function POST(request: Request) {
  const secret = env.creemWebhookSecret();
  if (!secret) return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 500 });

  const raw = await request.text();
  if (!verifyWebhook(raw, request.headers, secret)) return NextResponse.json({ received: false }, { status: 403 });

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ received: false }, { status: 400 });
  }
  const envelope = webhookEnvelope.safeParse(json);
  if (!envelope.success) return NextResponse.json({ received: false }, { status: 400 });
  const { eventType, object } = envelope.data;

  let sub: CreemSubscription;
  // The user id we put on the checkout (metadata and request_id).
  let userId: string | null = null;
  if (eventType === 'checkout.completed') {
    const checkout = creemCheckout.safeParse(object);
    if (!checkout.success) return NextResponse.json({ received: false }, { status: 400 });
    // A one-time purchase, or a checkout that doesn't embed its subscription: the subscription events cover it.
    if (!checkout.data.subscription || typeof checkout.data.subscription === 'string') {
      return NextResponse.json({ received: true, ignored: 'no subscription' }, { status: 202 });
    }
    sub = checkout.data.subscription;
    userId = asUserId(checkout.data.metadata?.user_id) ?? asUserId(checkout.data.request_id);
  } else if (SUBSCRIPTION_EVENTS.has(eventType)) {
    const parsed = creemSubscription.safeParse(object);
    if (!parsed.success) return NextResponse.json({ received: false }, { status: 400 });
    sub = parsed.data;
  } else {
    return NextResponse.json({ received: true, ignored: eventType }, { status: 202 });
  }
  userId ??= asUserId(sub.metadata?.user_id);

  const db = createAdminClient();
  const columns = 'id, creem_subscription_id, creem_synced_at';
  // Our user id; then the subscription or customer we stored; then the email.
  let profile = null;
  if (userId) ({ data: profile } = await db.from('profiles').select(columns).eq('id', userId).maybeSingle());
  if (!profile) ({ data: profile } = await db.from('profiles').select(columns).eq('creem_subscription_id', sub.id).maybeSingle());
  if (!profile) ({ data: profile } = await db.from('profiles').select(columns).eq('creem_customer_id', idOf(sub.customer)).maybeSingle());
  const email = emailOf(sub.customer);
  if (!profile && email) ({ data: profile } = await db.from('profiles').select(columns).eq('email', email.trim().toLowerCase()).maybeSingle());
  if (!profile) {
    console.warn('[billing] no user for Creem subscription', sub.id);
    return NextResponse.json({ received: true, ignored: 'no matching user' }, { status: 202 });
  }

  const update = profileUpdateFromSubscription(sub, eventType);
  if (!shouldApply(profile, sub, update.plan_status)) {
    return NextResponse.json({ received: true, ignored: 'stale' }, { status: 202 });
  }
  const { error } = await db.from('profiles').update(update).eq('id', profile.id);
  if (error) return NextResponse.json({ error: 'Could not save the subscription' }, { status: 500 });
  return NextResponse.json({ received: true, event: eventType, plan: update.plan, status: update.plan_status }, { status: 202 });
}
