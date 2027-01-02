import { createHmac } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { effectivePlan } from '@/lib/plans';
import { adminClient, createUser, createWorkspace } from '../helpers/db';

const KEY = Buffer.from('creem-test-signing-key-0123456789');
const SECRET = `whsec_${KEY.toString('base64')}`;
const PRO = 'prod_test_pro';
const AGENCY = 'prod_test_agency';

beforeAll(() => {
  process.env.CREEM_WEBHOOK_SECRET = SECRET;
  process.env.CREEM_PRODUCT_PRO = PRO;
  process.env.CREEM_PRODUCT_AGENCY = AGENCY;
  process.env.CRON_SECRET = 'cron_test_secret';
});

function subscription(over: Record<string, unknown>) {
  return {
    object: 'subscription',
    status: 'active',
    product: { id: PRO, name: 'SignalReach Pro' },
    customer: { id: 'cust_test', email: 'nobody@example.com' },
    collection_method: 'charge_automatically',
    current_period_start_date: '2027-01-02T00:00:00.000Z',
    current_period_end_date: '2099-02-01T00:00:00.000Z',
    canceled_at: null,
    created_at: '2027-01-02T00:00:00.000Z',
    updated_at: '2027-01-02T00:00:00.000Z',
    ...over,
  };
}

const event = (eventType: string, object: unknown) => ({ id: `evt_${Math.random().toString(36).slice(2)}`, eventType, created_at: Date.now(), object });

/** Signs like Creem does: Standard Webhooks by default, or the older creem-signature header. */
async function postWebhook(body: unknown, opts: { key?: Buffer; timestamp?: number; legacy?: string } = {}) {
  const { POST } = await import('@/app/api/webhooks/creem/route');
  const raw = JSON.stringify(body);
  let headers: Record<string, string>;
  if (opts.legacy) {
    headers = { 'creem-signature': createHmac('sha256', opts.legacy).update(raw).digest('hex') };
  } else {
    const id = `msg_${Math.random().toString(36).slice(2)}`;
    const ts = opts.timestamp ?? Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', opts.key ?? KEY).update(`${id}.${ts}.${raw}`).digest('base64');
    headers = { 'webhook-id': id, 'webhook-timestamp': String(ts), 'webhook-signature': `v1,${sig}` };
  }
  return POST(new Request('http://localhost/api/webhooks/creem', { method: 'POST', body: raw, headers: { 'content-type': 'application/json', ...headers } }));
}

const billingColumns = 'plan, plan_status, plan_renews_at, plan_ends_at, creem_subscription_id, creem_customer_id, creem_product_id';

describe('Creem webhook', () => {
  it('rejects a bad signature or an old timestamp and changes nothing', async () => {
    const u = await createUser();
    const e = event('subscription.active', subscription({ id: `sub-${u.id}`, metadata: { user_id: u.id } }));
    expect((await postWebhook(e, { key: Buffer.from('wrong-key') })).status).toBe(403);
    expect((await postWebhook(e, { timestamp: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(403);
    expect((await postWebhook(e, { legacy: 'not-the-secret' })).status).toBe(403);
    const { data } = await adminClient().from('profiles').select('plan').eq('id', u.id).single();
    expect(data?.plan).toBe('free');
  });

  it('upgrades on checkout, follows plan changes, scheduled cancel and the end of the subscription', async () => {
    const u = await createUser();
    const db = adminClient();
    const subId = `sub-${u.id}`;

    // The checkout carries our user id; its embedded subscription may not.
    let res = await postWebhook(
      event('checkout.completed', {
        id: 'ch_1',
        object: 'checkout',
        status: 'completed',
        request_id: u.id,
        metadata: { user_id: u.id },
        customer: { id: 'cust_test', email: 'someone-else@example.com' },
        subscription: subscription({ id: subId, updated_at: '2027-01-02T00:00:01.000Z' }),
      }),
    );
    expect(res.status).toBe(202);
    let { data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single();
    expect(p).toMatchObject({ plan: 'pro', plan_status: 'active', creem_subscription_id: subId, creem_customer_id: 'cust_test', creem_product_id: PRO });

    // Later events find the user by the stored subscription id.
    await postWebhook(event('subscription.update', subscription({ id: subId, product: { id: AGENCY }, updated_at: '2027-01-03T00:00:00.000Z' })));
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p?.plan).toBe('agency');

    // A late copy of an earlier event doesn't undo the switch (and the older header still works).
    res = await postWebhook(event('subscription.active', subscription({ id: subId, updated_at: '2027-01-02T00:00:01.000Z' })), { legacy: SECRET });
    expect(res.status).toBe(202);
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p?.plan).toBe('agency');

    // Cancelled at period end: still Agency until then.
    await postWebhook(event('subscription.scheduled_cancel', subscription({ id: subId, product: { id: AGENCY }, status: 'scheduled_cancel', updated_at: '2027-01-04T00:00:00.000Z' })));
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p).toMatchObject({ plan: 'agency', plan_status: 'cancelled', plan_ends_at: '2099-02-01T00:00:00+00:00' });
    expect(effectivePlan(p!)).toBe('agency');

    // Resumed.
    await postWebhook(event('subscription.active', subscription({ id: subId, product: { id: AGENCY }, updated_at: '2027-01-05T00:00:00.000Z' })));
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p).toMatchObject({ plan: 'agency', plan_status: 'active' });

    // Ended: back to Free.
    await postWebhook(
      event('subscription.canceled', subscription({ id: subId, product: { id: AGENCY }, status: 'canceled', canceled_at: '2027-01-06T00:00:00.000Z', updated_at: '2027-01-06T00:00:00.000Z' })),
    );
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p?.plan_status).toBe('expired');
    expect(effectivePlan(p!)).toBe('free');
  });

  it('finds the user by the email on the subscription when nothing else matches', async () => {
    const u = await createUser();
    const db = adminClient();
    const { data: profile } = await db.from('profiles').select('email').eq('id', u.id).single();
    await postWebhook(event('subscription.active', subscription({ id: `sub-mail-${u.id}`, customer: { id: `cust-${u.id}`, email: profile!.email.toUpperCase() } })));
    const { data } = await db.from('profiles').select('plan, creem_customer_id').eq('id', u.id).single();
    expect(data).toMatchObject({ plan: 'pro', creem_customer_id: `cust-${u.id}` });
  });

  it('acknowledges events it does not act on and refuses malformed ones', async () => {
    expect((await postWebhook(event('refund.created', { id: 'ref_1' }))).status).toBe(202);
    expect((await postWebhook(event('not.a.real.event', {}))).status).toBe(202);
    // A one-time checkout without a subscription.
    expect((await postWebhook(event('checkout.completed', { id: 'ch_2', subscription: null }))).status).toBe(202);
    // No matching user: acknowledged, so Creem doesn't keep retrying.
    expect((await postWebhook(event('subscription.active', subscription({ id: 'sub-nobody' })))).status).toBe(202);
    expect((await postWebhook(event('subscription.active', { id: 'sub-broken' }))).status).toBe(400);
    expect((await postWebhook({ hello: 'world' })).status).toBe(400);
  });

  it('refuses everything while no secret is configured', async () => {
    const saved = process.env.CREEM_WEBHOOK_SECRET;
    delete process.env.CREEM_WEBHOOK_SECRET;
    try {
      expect((await postWebhook(event('subscription.active', subscription({ id: 'sub-x' })))).status).toBe(500);
    } finally {
      process.env.CREEM_WEBHOOK_SECRET = saved;
    }
  });
});

describe('cron scan route', () => {
  it('requires the cron secret', async () => {
    const { GET } = await import('@/app/api/cron/scan/route');
    expect((await GET(new Request('http://localhost/api/cron/scan'))).status).toBe(401);
    expect((await GET(new Request('http://localhost/api/cron/scan', { headers: { authorization: 'Bearer wrong' } }))).status).toBe(401);
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_AUTOMATIC_SCANS;
  });

  it('scans nothing while automatic scans are switched off for everyone', async () => {
    process.env.NEXT_PUBLIC_AUTOMATIC_SCANS = 'off';
    const { GET } = await import('@/app/api/cron/scan/route');
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['hackernews'] });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'invoice software', kind: 'include' });
    const res = await GET(new Request('http://localhost/api/cron/scan', { headers: { authorization: 'Bearer cron_test_secret' } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ claimed: 0, paused: true });
    const { data } = await db.from('workspaces').select('last_scan_at, scan_lock_until').eq('id', ws.id).single();
    expect(data).toEqual({ last_scan_at: null, scan_lock_until: null });
    const { count } = await db.from('scan_runs').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    expect(count).toBe(0);
  });

  it('claims due workspaces and scans them (demo sources)', async () => {
    const { GET } = await import('@/app/api/cron/scan/route');
    const u = await createUser();
    const db = adminClient();
    // Pro scans on its own once the workspace's setting is on. Due long ago, so it is claimed first.
    await db.from('profiles').update({ plan: 'pro', plan_status: 'active' }).eq('id', u.id);
    const ws = await createWorkspace(u.id, { platforms: ['reddit', 'hackernews'], auto_scan: true, next_scan_at: '2000-01-01T00:00:00Z' });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'invoice software', kind: 'include' });
    for (let i = 0; i < 10; i++) {
      const res = await GET(new Request('http://localhost/api/cron/scan', { headers: { authorization: 'Bearer cron_test_secret' } }));
      expect(res.status).toBe(200);
      const { data } = await db.from('workspaces').select('last_scan_at').eq('id', ws.id).single();
      if (data?.last_scan_at) break;
    }
    const { data: after } = await db.from('workspaces').select('last_scan_at, next_scan_at, scan_lock_until').eq('id', ws.id).single();
    expect(after?.last_scan_at).toBeTruthy();
    expect(after?.scan_lock_until).toBeNull();
    // Pro: next scan a day later.
    expect(new Date(after!.next_scan_at!).getTime() - new Date(after!.last_scan_at!).getTime()).toBeGreaterThan(23 * 3600 * 1000);
    const { count } = await db.from('signals').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    expect(count).toBeGreaterThan(0);
    const { data: runs } = await db.from('scan_runs').select('trigger, status').eq('workspace_id', ws.id);
    expect(runs).toEqual([{ trigger: 'schedule', status: 'succeeded' }]);
  });
});

describe('analytics RPCs', () => {
  it('bucket signals by the day they were posted, for members only', async () => {
    const u = await createUser();
    const outsider = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id);
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000);
    // Every row lists the same keys: supabase-js sends missing keys in a bulk insert as NULL.
    const ins = await db.from('signals').insert([
      { workspace_id: ws.id, platform: 'reddit', external_id: 'a1', content: 'x', score: 90, status: 'won', posted_at: threeDaysAgo.toISOString(), matched_keywords: ['crm'] },
      { workspace_id: ws.id, platform: 'reddit', external_id: 'a2', content: 'y', score: 40, status: 'new', posted_at: threeDaysAgo.toISOString(), matched_keywords: ['crm'] },
      { workspace_id: ws.id, platform: 'hackernews', external_id: 'a3', content: 'z', score: 75, status: 'replied', posted_at: new Date(Date.now() - 60 * 86_400_000).toISOString(), matched_keywords: [] },
    ]);
    expect(ins.error).toBeNull();
    const { data: daily, error } = await u.client.rpc('workspace_daily_stats', { p_workspace: ws.id, p_days: 7 });
    expect(error).toBeNull();
    expect(daily).toEqual([{ day: threeDaysAgo.toISOString().slice(0, 10), platform: 'reddit', total: 2, high_intent: 1 }]);
    const { data: status } = await u.client.rpc('workspace_status_counts', { p_workspace: ws.id, p_days: 7 });
    expect(status?.sort((a, b) => a.status.localeCompare(b.status))).toEqual([
      { status: 'new', total: 1 },
      { status: 'won', total: 1 },
    ]);
    const { data: kw } = await u.client.rpc('workspace_keyword_stats', { p_workspace: ws.id, p_days: 7 });
    expect(kw).toEqual([{ keyword: 'crm', total: 2, high_intent: 1, engaged: 1 }]);
    // RLS applies inside security-invoker functions: outsiders see nothing.
    const { data: leak } = await outsider.client.rpc('workspace_daily_stats', { p_workspace: ws.id, p_days: 7 });
    expect(leak).toEqual([]);
  });
});
