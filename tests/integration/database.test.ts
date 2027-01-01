import { describe, expect, it } from 'vitest';
import { TEST_PASSWORD, adminClient, createUser, createWorkspace, signIn } from '../helpers/db';
import { totp } from '../helpers/totp';

// These run against the local Supabase stack (`supabase start`). They check the security
// model: what a signed-in user can and cannot do directly through the public API.

describe('profiles', () => {
  it('are created on signup with the name from metadata', async () => {
    const u = await createUser('Ada Lovelace');
    const { data } = await u.client.from('profiles').select('*').eq('id', u.id).single();
    expect(data).toMatchObject({ email: u.email, full_name: 'Ada Lovelace', plan: 'free' });
  });

  it('cannot be changed directly from the browser, least of all the plan', async () => {
    const u = await createUser();
    const rename = await u.client.from('profiles').update({ full_name: 'New Name' }).eq('id', u.id);
    expect(rename.error?.message).toMatch(/permission denied/i);
    const upgrade = await u.client.from('profiles').update({ plan: 'agency' } as never).eq('id', u.id);
    expect(upgrade.error?.message).toMatch(/permission denied/i);
    const { data } = await adminClient().from('profiles').select('plan, full_name').eq('id', u.id).single();
    expect(data).toEqual({ plan: 'free', full_name: 'Test User' });
  });

  it('are invisible to other users', async () => {
    const a = await createUser();
    const b = await createUser();
    const { data } = await b.client.from('profiles').select('id').eq('id', a.id);
    expect(data).toEqual([]);
  });
});

describe('workspace isolation', () => {
  it('owners are members automatically and can read their workspace', async () => {
    const u = await createUser();
    const ws = await createWorkspace(u.id);
    const { data: members } = await u.client.from('workspace_members').select('role').eq('workspace_id', ws.id);
    expect(members).toEqual([{ role: 'owner' }]);
    const { data } = await u.client.from('workspaces').select('id').eq('id', ws.id);
    expect(data).toHaveLength(1);
  });

  it("users cannot see or modify another user's workspace, signals or keywords", async () => {
    const owner = await createUser();
    const intruder = await createUser();
    const ws = await createWorkspace(owner.id);
    const admin = adminClient();
    await admin.from('keywords').insert({ workspace_id: ws.id, term: 'secret keyword' });
    const { data: sig } = await admin
      .from('signals')
      .insert({ workspace_id: ws.id, platform: 'reddit', external_id: 'x1', content: 'private lead' })
      .select('id')
      .single();

    expect((await intruder.client.from('workspaces').select('id').eq('id', ws.id)).data).toEqual([]);
    expect((await intruder.client.from('signals').select('id').eq('workspace_id', ws.id)).data).toEqual([]);
    expect((await intruder.client.from('keywords').select('id').eq('workspace_id', ws.id)).data).toEqual([]);

    // Updates silently affect zero rows under RLS.
    await intruder.client.from('signals').update({ status: 'archived' }).eq('id', sig!.id);
    await intruder.client.from('workspaces').update({ name: 'pwned' }).eq('id', ws.id);
    const { data: after } = await admin.from('signals').select('status').eq('id', sig!.id).single();
    const { data: wsAfter } = await admin.from('workspaces').select('name').eq('id', ws.id).single();
    expect(after!.status).toBe('new');
    expect(wsAfter!.name).toBe('Acme');
  });

  it('browsers cannot insert plan-limited rows directly', async () => {
    const u = await createUser();
    const ws = await createWorkspace(u.id);
    const w = await u.client.from('workspaces').insert({ owner_id: u.id, name: 'Sneaky' });
    expect(w.error).not.toBeNull();
    const k = await u.client.from('keywords').insert({ workspace_id: ws.id, term: 'extra keyword' });
    expect(k.error).not.toBeNull();
    const d = await u.client.from('signals').insert({ workspace_id: ws.id, platform: 'reddit', external_id: 'z', content: 'fake' });
    expect(d.error).not.toBeNull();
  });

  it('members cannot write anything directly: every change goes through server code', async () => {
    const u = await createUser();
    const ws = await createWorkspace(u.id);
    const admin = adminClient();
    const { data: sig } = await admin
      .from('signals')
      .insert({ workspace_id: ws.id, platform: 'hackernews', external_id: 'h1', content: 'original', score: 40 })
      .select('id')
      .single();
    const { data: kw } = await admin.from('keywords').insert({ workspace_id: ws.id, term: 'keep me' }).select('id').single();
    const denied = /permission denied/i;
    expect((await u.client.from('signals').update({ status: 'replied', notes: 'sent a DM' }).eq('id', sig!.id)).error?.message).toMatch(denied);
    expect((await u.client.from('signals').update({ score: 99 } as never).eq('id', sig!.id)).error?.message).toMatch(denied);
    expect((await u.client.from('signals').delete().eq('id', sig!.id)).error?.message).toMatch(denied);
    // An alert webhook the app would refuse, set directly, is refused too.
    expect((await u.client.from('workspaces').update({ slack_webhook_url: 'https://attacker.example/hook' }).eq('id', ws.id)).error?.message).toMatch(denied);
    expect((await u.client.from('workspaces').update({ auto_scan: true }).eq('id', ws.id)).error?.message).toMatch(denied);
    expect((await u.client.from('workspaces').delete().eq('id', ws.id)).error?.message).toMatch(denied);
    expect((await u.client.from('keywords').delete().eq('id', kw!.id)).error?.message).toMatch(denied);
    expect((await u.client.from('workspace_members').delete().eq('workspace_id', ws.id)).error?.message).toMatch(denied);
    const { data: after } = await admin.from('signals').select('status, score, notes').eq('id', sig!.id).single();
    expect(after).toEqual({ status: 'new', score: 40, notes: null });
    expect((await admin.from('keywords').select('id').eq('id', kw!.id)).data).toHaveLength(1);
  });

  it('the database enforces the alert webhook and list limits the app checks', async () => {
    const u = await createUser();
    const ws = await createWorkspace(u.id);
    const admin = adminClient();
    const set = (patch: Record<string, unknown>) => admin.from('workspaces').update(patch as never).eq('id', ws.id);
    expect((await set({ slack_webhook_url: 'https://hooks.slack.com/services/T0/B0/x' })).error).toBeNull();
    expect((await set({ slack_webhook_url: 'https://discord.com/api/webhooks/1/abc' })).error).toBeNull();
    for (const bad of ['https://attacker.example/hooks.slack.com/', 'http://hooks.slack.com/services/x', 'https://hooks.slack.com.evil.io/x']) {
      expect((await set({ slack_webhook_url: bad })).error?.message, bad).toMatch(/check constraint/i);
    }
    expect((await set({ competitors: Array.from({ length: 9 }, (_, i) => `c${i}`) })).error?.message).toMatch(/check constraint/i);
    expect((await set({ pain_points: ['x'.repeat(201)] })).error?.message).toMatch(/check constraint/i);
    expect((await set({ excluded_communities: Array.from({ length: 51 }, (_, i) => `r/${i}`) })).error?.message).toMatch(/check constraint/i);
  });

  it('anonymous visitors see nothing', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    const res = await anon.from('signals').select('id').limit(1);
    expect(res.data ?? []).toEqual([]);
  });
});

describe('invites', () => {
  it('pending invites are accepted when the invitee signs up', async () => {
    const owner = await createUser();
    const ws = await createWorkspace(owner.id);
    const admin = adminClient();
    const email = `invitee-${Date.now()}@example.com`;
    await admin.from('workspace_invites').insert({ workspace_id: ws.id, email, role: 'member', invited_by: owner.id });
    const { data: created } = await admin.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true });
    const { data: membership } = await admin.from('workspace_members').select('role').eq('workspace_id', ws.id).eq('user_id', created.user!.id);
    expect(membership).toEqual([{ role: 'member' }]);
    const { data: invite } = await admin.from('workspace_invites').select('accepted_at').eq('workspace_id', ws.id).single();
    expect(invite!.accepted_at).not.toBeNull();
  });
});

describe('metering & scheduling', () => {
  it('consume_usage enforces the monthly limit atomically', async () => {
    const u = await createUser();
    const admin = adminClient();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => admin.rpc('consume_usage', { p_user: u.id, p_kind: 'drafts', p_limit: 3 })),
    );
    expect(results.filter((r) => r.data === true)).toHaveLength(3);
    const { data } = await admin.from('usage_counters').select('drafts').eq('user_id', u.id).single();
    expect(data!.drafts).toBe(3);
  });

  it('consume_usage is not callable from the browser', async () => {
    const u = await createUser();
    const res = await u.client.rpc('consume_usage', { p_user: u.id, p_kind: 'drafts', p_limit: 1000 });
    expect(res.error).not.toBeNull();
  });

  it('claim_due_workspaces locks workspaces so parallel crons do not double-scan', async () => {
    const u = await createUser();
    const ws = await createWorkspace(u.id, { next_scan_at: new Date(Date.now() - 60_000).toISOString() });
    const admin = adminClient();
    await admin.from('keywords').insert({ workspace_id: ws.id, term: 'claim test' });
    const [a, b] = await Promise.all([
      admin.rpc('claim_due_workspaces', { p_limit: 1000 }),
      admin.rpc('claim_due_workspaces', { p_limit: 1000 }),
    ]);
    const hits = [...(a.data ?? []), ...(b.data ?? [])].filter((w) => w.id === ws.id);
    expect(hits).toHaveLength(1);
  });

  it('keeps automatic scans on when a Free owner upgrades, and leaves paid-to-paid changes alone', async () => {
    const admin = adminClient();
    const hour = 3_600_000;
    const lastScan = new Date(Date.now() - 2 * hour);
    const upgrader = await createUser();
    const ws = await createWorkspace(upgrader.id, { last_scan_at: lastScan.toISOString(), next_scan_at: new Date(lastScan.getTime() + 72 * hour).toISOString() });
    await admin.from('profiles').update({ plan: 'pro', plan_status: 'active' }).eq('id', upgrader.id);
    const { data: upgraded } = await admin.from('workspaces').select('auto_scan, next_scan_at').eq('id', ws.id).single();
    expect(upgraded!.auto_scan).toBe(true);
    // Daily from the last scan, not 3 days.
    expect(new Date(upgraded!.next_scan_at!).getTime()).toBe(lastScan.getTime() + 24 * hour);

    // Someone already paying creates a workspace (off by default), then changes plan: still off.
    const payer = await createUser();
    await admin.from('profiles').update({ plan: 'pro', plan_status: 'active' }).eq('id', payer.id);
    const paidWs = await createWorkspace(payer.id);
    await admin.from('profiles').update({ plan: 'agency' }).eq('id', payer.id);
    const { data: paid } = await admin.from('workspaces').select('auto_scan').eq('id', paidWs.id).single();
    expect(paid!.auto_scan).toBe(false);

    // Lapsing to Free and paying again switches it back on.
    await admin.from('workspaces').update({ auto_scan: false }).eq('id', ws.id);
    await admin.from('profiles').update({ plan_status: 'expired' }).eq('id', upgrader.id);
    await admin.from('profiles').update({ plan_status: 'active' }).eq('id', upgrader.id);
    const { data: again } = await admin.from('workspaces').select('auto_scan').eq('id', ws.id).single();
    expect(again!.auto_scan).toBe(true);
  });

  it('sends each operator alert at most once per period', async () => {
    const admin = adminClient();
    const key = `test:${Date.now()}`;
    expect((await admin.rpc('claim_ops_alert', { p_key: key, p_every: '24 hours' })).data).toBe(true);
    expect((await admin.rpc('claim_ops_alert', { p_key: key, p_every: '24 hours' })).data).toBe(false);
    expect((await admin.rpc('claim_ops_alert', { p_key: key, p_every: '0 seconds' })).data).toBe(true);
    await admin.rpc('release_ops_alert', { p_key: key });
    expect((await admin.rpc('claim_ops_alert', { p_key: key, p_every: '24 hours' })).data).toBe(true);
    // Not callable by signed-in users.
    const u = await createUser();
    expect((await u.client.rpc('claim_ops_alert', { p_key: key, p_every: '0 seconds' })).error).not.toBeNull();
    await admin.rpc('release_ops_alert', { p_key: key });
  });

  it('claim_due_workspaces always schedules Free, and paid plans only when their setting is on', async () => {
    const admin = adminClient();
    const due = { next_scan_at: new Date(Date.now() - 60_000).toISOString() };
    const users = {
      free: await createUser(),
      lapsed: await createUser(),
      proOff: await createUser(),
      proOn: await createUser(),
      endingOff: await createUser(),
      endingOn: await createUser(),
    };
    const ending = { plan: 'agency' as const, plan_status: 'cancelled', plan_ends_at: new Date(Date.now() + 86_400_000).toISOString() };
    await admin.from('profiles').update({ plan: 'pro', plan_status: 'expired' }).eq('id', users.lapsed.id);
    await admin.from('profiles').update({ plan: 'pro', plan_status: 'active' }).in('id', [users.proOff.id, users.proOn.id]);
    await admin.from('profiles').update(ending).in('id', [users.endingOff.id, users.endingOn.id]);
    const ids: Record<string, string> = {};
    for (const [name, u] of Object.entries(users)) {
      const ws = await createWorkspace(u.id, due);
      await admin.from('keywords').insert({ workspace_id: ws.id, term: 'claim test' });
      ids[name] = ws.id;
    }
    // Owners switch it on in Settings (a server action, which writes with the service role).
    for (const name of ['proOn', 'endingOn'] as const) {
      const { error } = await admin.from('workspaces').update({ auto_scan: true }).eq('id', ids[name]);
      expect(error).toBeNull();
    }
    const { data, error } = await admin.rpc('claim_due_workspaces', { p_limit: 1000 });
    expect(error).toBeNull();
    const claimed = new Set((data ?? []).map((w) => w.id));
    expect(Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, claimed.has(id)]))).toEqual({
      free: true,
      lapsed: true,
      proOff: false,
      proOn: true,
      endingOff: false,
      endingOn: true,
    });
  });
});

describe('rate limits, spend caps and the shared cache', () => {
  it('consume_rate allows p_max uses per window, atomically', async () => {
    const admin = adminClient();
    const key = `rate:${Date.now()}`;
    const results = await Promise.all(Array.from({ length: 6 }, () => admin.rpc('consume_rate', { p_key: key, p_max: 4, p_window: '1 hour' })));
    expect(results.filter((r) => r.data === true)).toHaveLength(4);
    // A window that has passed starts over.
    expect((await admin.rpc('consume_rate', { p_key: key, p_max: 4, p_window: '0 seconds' })).data).toBe(true);
  });

  it('reserve_provider_spend stops at the daily cap', async () => {
    const admin = adminClient();
    const provider = `test-provider-${Date.now()}`;
    const take = (n: number) => admin.rpc('reserve_provider_spend', { p_provider: provider, p_amount: n, p_cap: 5 });
    const results = await Promise.all(Array.from({ length: 8 }, () => take(1)));
    expect(results.filter((r) => r.data === true)).toHaveLength(5);
    expect((await take(1)).data).toBe(false);
    await admin.rpc('record_cache_hits', { p_provider: provider, p_hits: 3 });
    const { data } = await admin.rpc('provider_spend_since', { p_from: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) });
    expect(data?.find((r) => r.provider === provider)).toEqual({ provider, spent: 5, cached: 3 });
  });

  it('source cache entries expire', async () => {
    const admin = adminClient();
    const key = `cache:${Date.now()}`;
    await admin.rpc('source_cache_put', { p_key: key, p_provider: 'test', p_body: { posts: [1, 2] }, p_ttl: '1 hour' });
    expect((await admin.rpc('source_cache_get', { p_key: key })).data).toEqual({ posts: [1, 2] });
    await admin.rpc('source_cache_put', { p_key: key, p_provider: 'test', p_body: { posts: [] }, p_ttl: '-1 second' });
    expect((await admin.rpc('source_cache_get', { p_key: key })).data).toBeNull();
    expect((await admin.rpc('purge_expired')).error).toBeNull();
  });

  it('none of the service functions are callable from the browser', async () => {
    const u = await createUser();
    const calls = [
      u.client.rpc('consume_rate', { p_key: 'x', p_max: 1000, p_window: '1 hour' }),
      u.client.rpc('reserve_provider_spend', { p_provider: 'x', p_amount: 1, p_cap: 1000 }),
      u.client.rpc('record_cache_hits', { p_provider: 'x', p_hits: 1 }),
      u.client.rpc('provider_spend_since', { p_from: '2026-01-01' }),
      u.client.rpc('source_cache_get', { p_key: 'x' }),
      u.client.rpc('source_cache_put', { p_key: 'x', p_provider: 'x', p_body: {}, p_ttl: '1 hour' }),
      u.client.rpc('purge_expired'),
      u.client.rpc('reserve_searches', { p_user: u.id, p_want: 1, p_limit: 1000 }),
      u.client.rpc('claim_due_workspaces', { p_limit: 10 }),
    ];
    for (const res of await Promise.all(calls)) expect(res.error).not.toBeNull();
  });
});

describe('two-step sign-in', () => {
  it('a password-only session sees and changes nothing once an authenticator is on', async () => {
    const u = await createUser();
    const ws = await createWorkspace(u.id);
    const { data: factor, error } = await u.client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Phone' });
    expect(error).toBeNull();
    // Before it's verified, nothing changes.
    expect((await u.client.from('workspaces').select('id').eq('id', ws.id)).data).toHaveLength(1);
    expect((await u.client.auth.mfa.challengeAndVerify({ factorId: factor!.id, code: totp(factor!.totp.secret) })).error).toBeNull();
    // The session that passed the second step still sees everything.
    expect((await u.client.from('workspaces').select('id').eq('id', ws.id)).data).toHaveLength(1);

    // Someone with only the password gets nothing, even calling the API directly.
    const phished = await signIn(u.email);
    expect((await phished.from('workspaces').select('id')).data).toEqual([]);
    expect((await phished.from('profiles').select('id')).data).toEqual([]);
    expect((await phished.from('workspace_members').select('user_id')).data).toEqual([]);
    expect((await phished.rpc('workspace_status_counts', { p_workspace: ws.id, p_days: 30 })).data ?? []).toEqual([]);

    // After the second step, the same session sees its data again.
    expect((await phished.auth.mfa.challengeAndVerify({ factorId: factor!.id, code: totp(factor!.totp.secret, Date.now() + 30_000) })).error).toBeNull();
    expect((await phished.from('workspaces').select('id')).data).toHaveLength(1);
  });
});
