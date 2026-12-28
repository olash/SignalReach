import { describe, expect, it } from 'vitest';
import { runScan } from '@/lib/pipeline/scan';
import type { SourceAdapter, SourcePost } from '@/lib/sources';
import { adminClient, createUser, createWorkspace } from '../helpers/db';

function post(platform: SourcePost['platform'], id: string, content: string, extra: Partial<SourcePost> = {}): SourcePost {
  return {
    platform, externalId: id, url: `https://example.com/${id}`, title: null, content,
    authorHandle: 'someone', authorName: 'Someone', authorUrl: null, authorAvatar: null,
    community: null, postedAt: new Date().toISOString(), engagement: {}, ...extra,
  };
}

describe('scan pipeline (demo AI, stub sources)', () => {
  it('fetches, filters, scores, stores, dedupes and schedules the next scan', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['reddit', 'twitter', 'linkedin'], excluded_communities: ['r/hiring'] });
    const kw = await db.from('keywords').insert([
      { workspace_id: ws.id, term: 'invoicing software', kind: 'include' },
      { workspace_id: ws.id, term: 'for hire', kind: 'exclude' },
    ]);
    expect(kw.error).toBeNull();

    const reddit: SourceAdapter = {
      platform: 'reddit',
      provider: 'stub',
      async search() {
        return [
          post('reddit', 'r1', 'Can anyone recommend invoicing software? Budget $40/mo', { community: 'r/smallbusiness' }),
          post('reddit', 'r2', 'Designer for hire, I also know invoicing software'),
          post('reddit', 'r3', 'invoicing software thread', { community: 'r/hiring' }),
          post('reddit', 'r4', 'Totally unrelated post about cats'),
          post('reddit', 'r5', 'old invoicing software post', { postedAt: '2020-01-01T00:00:00Z' }),
        ];
      },
    };
    const twitter: SourceAdapter = {
      platform: 'twitter',
      provider: 'stub-broken',
      async search() {
        throw new Error('rate limited');
      },
    };
    const getAdapter = (p: string) => (p === 'reddit' ? reddit : p === 'twitter' ? twitter : null);

    const first = await runScan(db, ws.id, { trigger: 'manual', getAdapter: getAdapter as never });
    expect(first.fetched).toBe(5);
    expect(first.inserted).toBe(1);
    expect(first.status).toBe('partial');
    expect(first.errors.map((e) => e.provider)).toEqual(['stub-broken']); // LinkedIn is skipped on Free, not an error

    const { data: signals } = await db.from('signals').select('*').eq('workspace_id', ws.id);
    expect(signals).toHaveLength(1);
    expect(signals![0]).toMatchObject({ external_id: 'r1', matched_keywords: ['invoicing software'], status: 'new' });
    expect(signals![0].score).toBeGreaterThanOrEqual(60);
    expect(signals![0].intent).toBe('recommendation');

    const { data: run } = await db.from('scan_runs').select('*').eq('id', first.scanRunId).single();
    expect(run).toMatchObject({ status: 'partial', inserted: 1, fetched: 5 });

    const { data: after } = await db.from('workspaces').select('last_scan_at, next_scan_at, scan_lock_until').eq('id', ws.id).single();
    expect(after!.scan_lock_until).toBeNull();
    // Free plan → daily scans.
    const gapHours = (new Date(after!.next_scan_at!).getTime() - new Date(after!.last_scan_at!).getTime()) / 36e5;
    expect(Math.round(gapHours)).toBe(24);

    // Second scan returns the same post: nothing new is inserted.
    const second = await runScan(db, ws.id, { trigger: 'schedule', getAdapter: getAdapter as never });
    expect(second.inserted).toBe(0);
    expect(second.matched).toBe(0);
  });

  it('skips LinkedIn on the free plan and includes it on Pro', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['linkedin'] });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'crm' });
    let calls = 0;
    const li: SourceAdapter = { platform: 'linkedin', provider: 'stub', async search() { calls++; return [post('linkedin', 'l1', 'Need a CRM for our team')]; } };
    await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => li });
    expect(calls).toBe(0);
    await db.from('profiles').update({ plan: 'pro', plan_status: 'active' }).eq('id', u.id);
    const res = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => li });
    expect(calls).toBe(1);
    expect(res.inserted).toBe(1);
  });

  it('keeps late-indexed posts from providers that look back further than the last scan', async () => {
    const u = await createUser();
    const db = adminClient();
    await db.from('profiles').update({ plan: 'pro', plan_status: 'active' }).eq('id', u.id);
    const ws = await createWorkspace(u.id, { platforms: ['linkedin'] });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'crm' });
    await db.from('workspaces').update({ last_scan_at: new Date(Date.now() - 3600 * 1000).toISOString() }).eq('id', ws.id);
    const fiveDaysAgo = new Date(Date.now() - 5 * 864e5).toISOString();
    const seen: Date[] = [];
    const late = (minLookbackMs?: number): SourceAdapter => ({
      platform: 'linkedin',
      provider: 'stub',
      minLookbackMs,
      async search({ since }) {
        seen.push(since);
        return [post('linkedin', minLookbackMs ? 'late-kept' : 'late-dropped', 'Can anyone recommend a CRM for a small agency?', { postedAt: fiveDaysAgo })];
      },
    });
    // Without a look-back, a 5-day-old post is outside "since the last scan" and is dropped.
    const plain = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => late() });
    expect(plain.inserted).toBe(0);
    await db.from('workspaces').update({ last_scan_at: new Date(Date.now() - 3600 * 1000).toISOString() }).eq('id', ws.id);
    const wide = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => late(7 * 864e5) });
    expect(wide.inserted).toBe(1);
    expect(Date.now() - seen[1].getTime()).toBeGreaterThanOrEqual(7 * 864e5 - 60_000);
  });

  it('works end to end with the built-in demo sources', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['reddit', 'hackernews', 'bluesky'] });
    await db.from('keywords').insert([{ workspace_id: ws.id, term: 'project management tool' }]);
    const res = await runScan(db, ws.id, { trigger: 'onboarding' });
    expect(res.status).toBe('succeeded');
    expect(res.inserted).toBeGreaterThanOrEqual(6);
    const { data } = await db.from('signals').select('platform, score').eq('workspace_id', ws.id);
    expect(new Set(data!.map((d) => d.platform))).toEqual(new Set(['reddit', 'hackernews', 'bluesky']));
    expect(data!.every((d) => d.score !== null)).toBe(true);
  });
});
