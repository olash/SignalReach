import { NextResponse } from 'next/server';
import { webhooks } from '@polar-sh/sdk/2026-10';
import { profileUpdateFromSubscription, shouldApply, SUBSCRIPTION_EVENTS, type PolarSubscription } from '@/lib/billing/polar';
import { env } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

// Polar signs each delivery (Standard Webhooks) and gives up on an endpoint after 10 events in a row
// fail, so anything we can't act on is acknowledged with a 202 rather than an error.
export async function POST(request: Request) {
  const secret = env.polarWebhookSecret();
  if (!secret) return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 500 });

  const raw = await request.text();
  let event: webhooks.WebhookPayload;
  try {
    event = await webhooks.validateEvent(raw, Object.fromEntries(request.headers), secret);
  } catch (err) {
    if (err instanceof webhooks.PolarWebhookVerificationError) return NextResponse.json({ received: false }, { status: 403 });
    if (err instanceof webhooks.PolarWebhookUnknownTypeError) return NextResponse.json({ received: true, ignored: true }, { status: 202 });
    if (err instanceof webhooks.PolarWebhookError) return NextResponse.json({ received: false }, { status: 400 });
    throw err;
  }

  if (!SUBSCRIPTION_EVENTS.has(event.type) || !('data' in event)) {
    return NextResponse.json({ received: true, ignored: event.type }, { status: 202 });
  }
  const sub = event.data as PolarSubscription;
  // A checkout that was never paid doesn't change anything.
  if (sub.status === 'incomplete' || sub.status === 'incomplete_expired') {
    return NextResponse.json({ received: true, ignored: sub.status }, { status: 202 });
  }

  const db = createAdminClient();
  const columns = 'id, polar_subscription_id, polar_synced_at';
  // The user id we set as the external customer id at checkout; then what we stored; then the email.
  let profile = null;
  const externalId = sub.customer?.external_id;
  if (externalId && /^[0-9a-f-]{36}$/i.test(externalId)) {
    ({ data: profile } = await db.from('profiles').select(columns).eq('id', externalId).maybeSingle());
  }
  if (!profile) ({ data: profile } = await db.from('profiles').select(columns).eq('polar_subscription_id', sub.id).maybeSingle());
  if (!profile && sub.customer_id) ({ data: profile } = await db.from('profiles').select(columns).eq('polar_customer_id', sub.customer_id).maybeSingle());
  if (!profile && sub.customer?.email) {
    ({ data: profile } = await db.from('profiles').select(columns).eq('email', sub.customer.email.trim().toLowerCase()).maybeSingle());
  }
  if (!profile) {
    console.warn('[billing] no user for Polar subscription', sub.id);
    return NextResponse.json({ received: true, ignored: 'no matching user' }, { status: 202 });
  }

  const update = profileUpdateFromSubscription(sub);
  if (!shouldApply(profile, sub, update.plan_status)) {
    return NextResponse.json({ received: true, ignored: 'stale' }, { status: 202 });
  }
  const { error } = await db.from('profiles').update(update).eq('id', profile.id);
  // A database error is worth a retry, which Polar does on any non-2xx.
  if (error) return NextResponse.json({ error: 'Could not save the subscription' }, { status: 500 });
  return NextResponse.json({ received: true, event: event.type, plan: update.plan, status: update.plan_status }, { status: 202 });
}
