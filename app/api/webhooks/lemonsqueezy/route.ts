import { NextResponse } from 'next/server';
import { profileUpdateFromWebhook, SUBSCRIPTION_EVENTS, verifySignature, type SubscriptionWebhook } from '@/lib/billing/lemonsqueezy';
import { env } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const secret = env.lemonWebhookSecret();
  if (!secret) return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 500 });
  const raw = await request.text();
  if (!verifySignature(raw, request.headers.get('x-signature'), secret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }
  let payload: SubscriptionWebhook;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const event = payload.meta?.event_name;
  if (!SUBSCRIPTION_EVENTS.has(event)) return NextResponse.json({ ignored: event });

  const db = createAdminClient();
  const update = profileUpdateFromWebhook(payload);
  // Prefer the user id we passed at checkout; fall back to the subscription id, then email.
  let userId = payload.meta.custom_data?.user_id ?? null;
  if (!userId) {
    const { data } = await db.from('profiles').select('id').eq('ls_subscription_id', update.ls_subscription_id).maybeSingle();
    userId = data?.id ?? null;
  }
  if (!userId && payload.data.attributes.user_email) {
    const { data } = await db.from('profiles').select('id').ilike('email', payload.data.attributes.user_email).maybeSingle();
    userId = data?.id ?? null;
  }
  if (!userId) {
    console.warn('[billing] no user for subscription', update.ls_subscription_id);
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }
  const { error } = await db.from('profiles').update(update).eq('id', userId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, event, plan: update.plan, status: update.plan_status });
}
