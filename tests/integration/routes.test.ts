import { createHmac } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { effectivePlan } from '@/lib/plans';
import { adminClient, createUser, createWorkspace } from '../helpers/db';

const SECRET = 'polar_whs_test_secret';
const PRO = '11111111-1111-4111-8111-111111111111';
const AGENCY = '22222222-2222-4222-8222-222222222222';

beforeAll(() => {
  process.env.POLAR_WEBHOOK_SECRET = SECRET;
  process.env.POLAR_PRODUCT_PRO = PRO;
  process.env.POLAR_PRODUCT_AGENCY = AGENCY;
  process.env.CRON_SECRET = 'cron_test_secret';
});

function subscriptionEvent(type: string, sub: Record<string, unknown>) {
  return {
    type,
    timestamp: new Date().toISOString(),
    api_version: '2026-10',
    data: {
      status: 'active',
      product_id: PRO,
      customer_id: 'cus_test',
      cancel_at_period_end: false,
      current_period_end: '2099-02-01T00:00:00Z',
      ends_at: null,
      ended_at: null,
      created_at: '2027-01-02T00:00:00Z',
      modified_at: '2027-01-02T00:00:00Z',
      customer: { external_id: null, email: null },
      ...sub,
    },
  };
}

/** Signs like Polar does (Standard Webhooks): base64 HMAC-SHA256 of "id.timestamp.body". */
async function postWebhook(body: unknown, opts: { secret?: string; timestamp?: number } = {}) {
  const { POST } = await import('@/app/api/webhooks/polar/route');
  const raw = JSON.stringify(body);
  const id = `msg_${Math.random().toString(36).slice(2)}`;
  const ts = opts.timestamp ?? Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', opts.secret ?? SECRET).update(`${id}.${ts}.${raw}`).digest('base64');
  return POST(
    new Request('http://localhost/api/webhooks/polar', {
      method: 'POST',
      body: raw,
      headers: { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(ts), 'webhook-signature': `v1,${sig}` },
    }),
  );
}

const billingColumns = 'plan, plan_status, plan_renews_at, plan_ends_at, polar_subscription_id, polar_customer_id, polar_product_id';

describe('Polar webhook', () => {
  it('rejects a bad signature or an old timestamp and changes nothing', async () => {
    const u = await createUser();
    const event = subscriptionEvent('subscription.active', { id: `sub-${u.id}`, customer: { external_id: u.id, email: null } });
    expect((await postWebhook(event, { secret: 'wrong-secret' })).status).toBe(403);
    expect((await postWebhook(event, { timestamp: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(403);
    const { data } = await adminClient().from('profiles').select('plan').eq('id', u.id).single();
    expect(data?.plan).toBe('free');
  });

  it('upgrades on subscription.active, follows plan changes, cancel, uncancel and revoke', async () => {
    const u = await createUser();
    const db = adminClient();
    const subId = `sub-${u.id}`;
    const base = { id: subId, customer: { external_id: u.id, email: null } };

    let res = await postWebhook(subscriptionEvent('subscription.active', { ...base, modified_at: '2027-01-02T00:00:01Z' }));
    expect(res.status).toBe(202);
    let { data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single();
    expect(p).toMatchObject({ plan: 'pro', plan_status: 'active', polar_subscription_id: subId, polar_customer_id: 'cus_test', polar_product_id: PRO });

    // Switched to Agency in the portal.
    await postWebhook(subscriptionEvent('subscription.updated', { ...base, product_id: AGENCY, modified_at: '2027-01-03T00:00:00Z' }));
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p?.plan).toBe('agency');

    // A late copy of the first event doesn't undo the switch.
    res = await postWebhook(subscriptionEvent('subscription.active', { ...base, modified_at: '2027-01-02T00:00:01Z' }));
    expect(res.status).toBe(202);
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p?.plan).toBe('agency');

    // Cancelled at period end: still Agency until then.
    await postWebhook(subscriptionEvent('subscription.canceled', { ...base, product_id: AGENCY, cancel_at_period_end: true, ends_at: '2099-02-01T00:00:00Z', modified_at: '2027-01-04T00:00:00Z' }));
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p).toMatchObject({ plan: 'agency', plan_status: 'cancelled' });
    expect(effectivePlan(p!)).toBe('agency');

    await postWebhook(subscriptionEvent('subscription.uncanceled', { ...base, product_id: AGENCY, modified_at: '2027-01-05T00:00:00Z' }));
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p).toMatchObject({ plan: 'agency', plan_status: 'active' });

    // Revoked (ended): back to Free. Later events can find the user by the stored subscription id.
    await postWebhook(subscriptionEvent('subscription.revoked', { id: subId, product_id: AGENCY, status: 'canceled', ended_at: '2027-01-06T00:00:00Z', modified_at: '2027-01-06T00:00:00Z' }));
    ({ data: p } = await db.from('profiles').select(billingColumns).eq('id', u.id).single());
    expect(p?.plan_status).toBe('expired');
    expect(effectivePlan(p!)).toBe('free');
  });

  it('acknowledges events it does not act on', async () => {
    expect((await postWebhook({ type: 'order.paid', timestamp: new Date().toISOString(), api_version: '2026-10', data: { id: 'ord_1' } })).status).toBe(202);
    expect((await postWebhook({ type: 'not.a.real.event', data: {} })).status).toBe(202);
    // No matching user: acknowledged, so Polar doesn't keep retrying and disable the endpoint.
    expect((await postWebhook(subscriptionEvent('subscription.active', { id: 'sub-nobody' }))).status).toBe(202);
    // An unpaid checkout grants nothing.
    const u = await createUser();
    await postWebhook(subscriptionEvent('subscription.created', { id: `sub-${u.id}`, status: 'incomplete', customer: { external_id: u.id, email: null } }));
    const { data } = await adminClient().from('profiles').select('plan').eq('id', u.id).single();
    expect(data?.plan).toBe('free');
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
