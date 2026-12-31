import { createHmac } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { effectivePlan } from '@/lib/plans';
import { adminClient, createUser, createWorkspace } from '../helpers/db';

const SECRET = 'whsec_test_secret';

beforeAll(() => {
  process.env.LEMONSQUEEZY_WEBHOOK_SECRET = SECRET;
  process.env.LEMONSQUEEZY_VARIANT_PRO = '111';
  process.env.LEMONSQUEEZY_VARIANT_AGENCY = '222';
  process.env.CRON_SECRET = 'cron_test_secret';
});

function lsEvent(event: string, attrs: Record<string, unknown>, opts: { userId?: string; subId?: string } = {}) {
  return {
    meta: { event_name: event, custom_data: opts.userId ? { user_id: opts.userId } : null },
    data: { id: opts.subId ?? '9001', type: 'subscriptions', attributes: attrs },
  };
}

async function postWebhook(body: unknown, secret = SECRET) {
  const { POST } = await import('@/app/api/webhooks/lemonsqueezy/route');
  const raw = JSON.stringify(body);
  const sig = createHmac('sha256', secret).update(raw).digest('hex');
  return POST(new Request('http://localhost/api/webhooks/lemonsqueezy', { method: 'POST', body: raw, headers: { 'x-signature': sig } }));
}

describe('Lemon Squeezy webhook', () => {
  it('rejects a bad signature and changes nothing', async () => {
    const u = await createUser();
    const res = await postWebhook(lsEvent('subscription_created', { status: 'active', variant_id: 111 }, { userId: u.id }), 'wrong-secret');
    expect(res.status).toBe(401);
    const { data } = await adminClient().from('profiles').select('plan').eq('id', u.id).single();
    expect(data?.plan).toBe('free');
  });

  it('upgrades on subscription_created, follows cancel and expiry', async () => {
    const u = await createUser();
    const subId = `sub-${u.id.slice(0, 8)}`;
    const db = adminClient();
    let res = await postWebhook(
      lsEvent('subscription_created', { status: 'active', variant_id: 111, customer_id: 55, renews_at: '2027-01-16T00:00:00Z', urls: { customer_portal: 'https://example.lemonsqueezy.com/billing' } }, { userId: u.id, subId }),
    );
    expect(res.status).toBe(200);
    let { data: p } = await db.from('profiles').select('plan, plan_status, ls_subscription_id, ls_portal_url').eq('id', u.id).single();
    expect(p).toMatchObject({ plan: 'pro', plan_status: 'active', ls_subscription_id: subId, ls_portal_url: 'https://example.lemonsqueezy.com/billing' });

    // Later events may omit custom_data: the subscription id is enough to find the user.
    res = await postWebhook(lsEvent('subscription_updated', { status: 'active', variant_id: 222 }, { subId }));
    expect(res.status).toBe(200);
    ({ data: p } = await db.from('profiles').select('plan, plan_status, ls_subscription_id, ls_portal_url').eq('id', u.id).single());
    expect(p?.plan).toBe('agency');

    res = await postWebhook(lsEvent('subscription_cancelled', { status: 'cancelled', variant_id: 222, ends_at: '2099-01-01T00:00:00Z' }, { subId }));
    const { data: cancelled } = await db.from('profiles').select('plan, plan_status, plan_ends_at').eq('id', u.id).single();
    expect(cancelled).toMatchObject({ plan: 'agency', plan_status: 'cancelled' });
    // Still agency until the period ends.
    expect(effectivePlan(cancelled!)).toBe('agency');

    await postWebhook(lsEvent('subscription_expired', { status: 'expired', variant_id: 222, ends_at: '2020-01-01T00:00:00Z' }, { subId }));
    const { data: expired } = await db.from('profiles').select('plan, plan_status, plan_ends_at').eq('id', u.id).single();
    expect(effectivePlan(expired!)).toBe('free');
  });

  it('ignores unrelated events and 404s unknown subscriptions', async () => {
    expect((await postWebhook({ meta: { event_name: 'order_created' }, data: { id: '1', type: 'orders', attributes: {} } })).status).toBe(200);
    expect((await postWebhook(lsEvent('subscription_updated', { status: 'active', variant_id: 111 }, { subId: 'nope-404' }))).status).toBe(404);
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
