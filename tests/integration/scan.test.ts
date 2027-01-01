import { afterEach, describe, expect, it, vi } from 'vitest';
import { setModelTransport } from '@/lib/ai/gemini';
import { nextSearchAt, runScan } from '@/lib/pipeline/scan';
import { withFallback, type SourceAdapter, type SourcePost } from '@/lib/sources';
import { redditScrapeCreatorsAdapter } from '@/lib/sources/reddit';
import { SourceError } from '@/lib/sources/types';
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
    // LinkedIn has no stub here: that is reported, but only the broken source makes the scan partial.
    expect(first.errors.map((e) => e.provider).sort()).toEqual(['none', 'stub-broken']);

    const { data: signals } = await db.from('signals').select('*').eq('workspace_id', ws.id);
    expect(signals).toHaveLength(1);
    expect(signals![0]).toMatchObject({ external_id: 'r1', matched_keywords: ['invoicing software'], status: 'new' });
    expect(signals![0].score).toBeGreaterThanOrEqual(60);
    expect(signals![0].intent).toBe('recommendation');

    const { data: run } = await db.from('scan_runs').select('*').eq('id', first.scanRunId).single();
    expect(run).toMatchObject({ status: 'partial', inserted: 1, fetched: 5 });

    const { data: after } = await db.from('workspaces').select('last_scan_at, next_scan_at, scan_lock_until').eq('id', ws.id).single();
    expect(after!.scan_lock_until).toBeNull();
    // Free plan → every 3 days.
    const gapHours = (new Date(after!.next_scan_at!).getTime() - new Date(after!.last_scan_at!).getTime()) / 36e5;
    expect(Math.round(gapHours)).toBe(72);

    // Second scan returns the same post: nothing new is inserted.
    const second = await runScan(db, ws.id, { trigger: 'schedule', getAdapter: getAdapter as never });
    expect(second.inserted).toBe(0);
    expect(second.matched).toBe(0);
  });

  it('searches LinkedIn on the free plan', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['linkedin'] });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'crm' });
    let calls = 0;
    const li: SourceAdapter = { platform: 'linkedin', provider: 'stub', cost: 1, async search() { calls++; return [post('linkedin', 'l1', 'Need a CRM for our team')]; } };
    const res = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => li });
    expect(calls).toBe(1);
    expect(res.inserted).toBe(1);
    const { data: usage } = await db.from('usage_counters').select('searches').eq('user_id', u.id).single();
    expect(usage!.searches).toBe(1);
  });

  it('stops paid searches when the monthly allowance runs out, keeps free sources, and refunds failed searches', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['reddit', 'hackernews'] });
    await db.from('keywords').insert([{ workspace_id: ws.id, term: 'quiet one' }, { workspace_id: ws.id, term: 'good one' }]);
    // "quiet one" has found nothing for a while, so it is the one left out when only one search is left.
    await db.from('search_stats').insert({ workspace_id: ws.id, platform: 'reddit', term: 'quiet one', searches: 3, empty_streak: 3 });
    const period = `${new Date().toISOString().slice(0, 7)}-01`;
    await db.from('usage_counters').insert({ user_id: u.id, period, searches: 299 }); // Free allows 300
    const calls: string[] = [];
    const reddit: SourceAdapter = { platform: 'reddit', provider: 'stub', cost: 1, async search({ query }) { calls.push(`reddit:${query}`); return []; } };
    const hn: SourceAdapter = { platform: 'hackernews', provider: 'stub-free', async search({ query }) { calls.push(`hn:${query}`); return []; } };
    const getAdapter = (p: string) => (p === 'reddit' ? reddit : hn);

    const res = await runScan(db, ws.id, { trigger: 'manual', getAdapter: getAdapter as never });
    expect(calls.sort()).toEqual(['hn:good one', 'hn:quiet one', 'reddit:good one']);
    expect(res.status).toBe('succeeded');
    expect(res.errors).toEqual([expect.objectContaining({ provider: 'allowance', platform: 'reddit', message: expect.stringContaining('300 searches') })]);
    let { data: usage } = await db.from('usage_counters').select('searches').eq('user_id', u.id).eq('period', period).single();
    expect(usage!.searches).toBe(300);

    // Used up: no paid searches at all, free sources still run.
    calls.length = 0;
    await runScan(db, ws.id, { trigger: 'manual', getAdapter: getAdapter as never });
    expect(calls.sort()).toEqual(['hn:good one', 'hn:quiet one']);

    // A search that fails doesn't count.
    await db.from('usage_counters').update({ searches: 0 }).eq('user_id', u.id).eq('period', period);
    const broken: SourceAdapter = { platform: 'reddit', provider: 'stub-broken', cost: 1, async search() { throw new Error('rate limited'); } };
    await runScan(db, ws.id, { trigger: 'manual', getAdapter: ((p: string) => (p === 'reddit' ? broken : hn)) as never });
    ({ data: usage } = await db.from('usage_counters').select('searches').eq('user_id', u.id).eq('period', period).single());
    expect(usage!.searches).toBe(0);
  });

  it('keeps never-seen posts up to the persona\'s max age, searching deep on the first scan', async () => {
    const u = await createUser();
    const db = adminClient();
    await db.from('profiles').update({ plan: 'pro', plan_status: 'active' }).eq('id', u.id);
    const ws = await createWorkspace(u.id, { platforms: ['linkedin'], persona: 'freelancer' });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'crm' });
    const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
    const seen: { since: Date; deep?: boolean }[] = [];
    const adapter: SourceAdapter = {
      platform: 'linkedin',
      provider: 'stub',
      async search({ since, deep }) {
        seen.push({ since, deep });
        return [
          post('linkedin', 'five-days', 'Can anyone recommend a CRM for a small agency?', { postedAt: daysAgo(5), authorHandle: 'a' }),
          post('linkedin', 'sixteen-days', 'Can anyone recommend a CRM for my studio?', { postedAt: daysAgo(16), authorHandle: 'b' }),
        ];
      },
    };
    const first = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => adapter });
    // A freelancer's leads go stale after 14 days.
    expect(first.inserted).toBe(1);
    expect(first.filtered.old).toBe(1);
    expect(seen[0].deep).toBe(true);
    expect(Date.now() - seen[0].since.getTime()).toBeGreaterThanOrEqual(14 * 864e5 - 60_000);

    // Later scans search from the last one, and a post found late is still kept if it is new.
    adapter.search = async ({ since, deep }) => {
      seen.push({ since, deep });
      return [post('linkedin', 'late', 'Need a CRM recommendation for a design agency, any ideas?', { postedAt: daysAgo(4), authorHandle: 'c' })];
    };
    const second = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => adapter });
    expect(seen[1].deep).toBe(false);
    expect(Date.now() - seen[1].since.getTime()).toBeLessThan(864e5);
    expect(second.inserted).toBe(1);
  });

  it('drops sellers, job ads and non-requests before scoring, and records why', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['reddit'] });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'need a website developer' });
    const reddit: SourceAdapter = {
      platform: 'reddit',
      provider: 'stub',
      async search() {
        return [
          post('reddit', 'lead', 'Can anyone recommend a website developer for our bakery? Budget around $800.', { title: 'Need a web developer' }),
          post('reddit', 'seller', "Hey everyone, I'm currently offering affordable website development. DM me if you need a site."),
          post('reddit', 'job', 'We are hiring a full-time website developer. Salary $60k-$80k per year. Apply now.'),
          post('reddit', 'talk', 'Website developer salaries went up this year according to a new survey.'),
          post('reddit', 'scattered', `My website broke. ${'Lots of unrelated text here. '.repeat(10)} My cousin is a developer.`),
        ];
      },
    };
    const res = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => reddit });
    expect(res.inserted).toBe(1);
    expect(res.filtered).toEqual({ seller: 1, job_ad: 1, no_request: 1, no_match: 1 });
    const { data: run } = await db.from('scan_runs').select('filtered, skipped, matched').eq('id', res.scanRunId).single();
    expect(run).toMatchObject({ filtered: { seller: 1, job_ad: 1, no_request: 1, no_match: 1 }, skipped: 0, matched: 1 });
    const { data: stats } = await db.from('search_stats').select('*').eq('workspace_id', ws.id);
    expect(stats).toEqual([expect.objectContaining({ platform: 'reddit', term: 'need a website developer', searches: 1, returned: 5, kept: 1, useful: 1, empty_streak: 0, next_search_at: null })]);
  });

  it('waits longer between scheduled paid searches that keep finding nothing, but never skips manual scans or free sources', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['reddit', 'hackernews'] });
    await db.from('keywords').insert([{ workspace_id: ws.id, term: 'quiet keyword' }, { workspace_id: ws.id, term: 'busy keyword' }]);
    const calls: string[] = [];
    let fresh = 0;
    const reddit: SourceAdapter = {
      platform: 'reddit',
      provider: 'stub',
      cost: 1,
      async search({ query }) {
        calls.push(`reddit:${query}`);
        // "busy keyword" finds a new request every time; "quiet keyword" never does.
        // Each from a different buyer, so the cross-post merge keeps them apart.
        return query === 'busy keyword'
          ? [post('reddit', `busy-${++fresh}`, 'Can anyone recommend a busy keyword service? Budget $500.', { authorHandle: `buyer${fresh}` })]
          : [];
      },
    };
    const hn: SourceAdapter = { platform: 'hackernews', provider: 'stub-free', async search({ query }) { calls.push(`hn:${query}`); return []; } };
    const getAdapter = (p: string) => (p === 'reddit' ? reddit : hn);
    const scan = (trigger: 'schedule' | 'manual') => runScan(db, ws.id, { trigger, getAdapter: getAdapter as never });

    await scan('schedule');
    await scan('schedule');
    let { data: quiet } = await db.from('search_stats').select('*').eq('workspace_id', ws.id).eq('platform', 'reddit').eq('term', 'quiet keyword').single();
    expect(quiet!.empty_streak).toBe(2);
    // Free plan scans every 3 days, so the second empty search waits two intervals: six days.
    expect(Math.round((new Date(quiet!.next_search_at!).getTime() - new Date(quiet!.last_searched_at!).getTime()) / 36e5)).toBe(144);

    calls.length = 0;
    const third = await scan('schedule');
    expect(third.skipped).toBe(1);
    expect(calls.sort()).toEqual(['hn:busy keyword', 'hn:quiet keyword', 'reddit:busy keyword']);
    const { data: run } = await db.from('scan_runs').select('skipped').eq('id', third.scanRunId).single();
    expect(run!.skipped).toBe(1);

    calls.length = 0;
    const manual = await scan('manual');
    expect(manual.skipped).toBe(0);
    expect(calls).toContain('reddit:quiet keyword');
    ({ data: quiet } = await db.from('search_stats').select('*').eq('workspace_id', ws.id).eq('platform', 'reddit').eq('term', 'quiet keyword').single());
    expect(quiet!.empty_streak).toBe(3);
    const { data: busy } = await db.from('search_stats').select('*').eq('workspace_id', ws.id).eq('platform', 'reddit').eq('term', 'busy keyword').single();
    expect(busy).toMatchObject({ empty_streak: 0, next_search_at: null, searches: 4, useful: 4 });

    // Removing a keyword forgets its history.
    await db.from('keywords').delete().eq('workspace_id', ws.id).eq('term', 'quiet keyword');
    await scan('manual');
    const { data: left } = await db.from('search_stats').select('term').eq('workspace_id', ws.id).eq('term', 'quiet keyword');
    expect(left).toEqual([]);
  });

  it('backs off 2, 4, 8 scan intervals, up to six days', () => {
    const now = new Date('2026-12-28T00:00:00Z');
    const hours = (streak: number, interval: number) => {
      const at = nextSearchAt(streak, interval, now);
      return at ? (at.getTime() - now.getTime()) / 36e5 : null;
    };
    expect(hours(1, 1440)).toBeNull();
    expect(hours(2, 1440)).toBe(48);
    expect(hours(3, 1440)).toBe(96);
    expect(hours(4, 1440)).toBe(144);
    expect(hours(3, 60)).toBe(4);
  });

  it('works end to end with the built-in demo sources', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['reddit', 'hackernews', 'bluesky'] });
    await db.from('keywords').insert([{ workspace_id: ws.id, term: 'project management tool' }]);
    const res = await runScan(db, ws.id, { trigger: 'onboarding' });
    expect(res.status).toBe('succeeded');
    // The demo data posts one request on two networks; it is stored once.
    expect(res.inserted).toBeGreaterThanOrEqual(5);
    expect(res.filtered.duplicate).toBe(1);
    const { data } = await db.from('signals').select('platform, score').eq('workspace_id', ws.id);
    expect(new Set(data!.map((d) => d.platform))).toEqual(new Set(['reddit', 'hackernews', 'bluesky']));
    expect(data!.every((d) => d.score !== null)).toBe(true);
  });

  it('stores a cross-posted request once, noting where else it was posted', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['reddit'] });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'need a logo designer' });
    const body = 'We are opening a bakery in March and need a logo designer for the sign, menus and packaging. Budget around $600.';
    const reddit: SourceAdapter = {
      platform: 'reddit',
      provider: 'stub',
      async search() {
        return [
          post('reddit', 'x1', body, { title: 'Need a logo designer for my bakery', community: 'r/smallbusiness' }),
          post('reddit', 'x2', body, { title: 'Need a logo designer for a new bakery', community: 'r/logodesign' }),
          post('reddit', 'x3', '', { title: 'Need a logo designer for my bakery', community: 'r/Entrepreneur' }),
        ];
      },
    };
    const res = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => reddit });
    expect(res.inserted).toBe(1);
    expect(res.filtered.duplicate).toBe(2);
    const { data } = await db.from('signals').select('community, also_in, content_key').eq('workspace_id', ws.id);
    expect(data).toEqual([expect.objectContaining({ community: 'r/smallbusiness', also_in: ['r/logodesign', 'r/Entrepreneur'] })]);
    // Seen again in a later scan, it is still one lead.
    const again = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => reddit });
    expect(again.inserted).toBe(0);
  });

  it('reads gig boards once a scan for service businesses and matches their requests loosely', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { persona: 'freelancer', platforms: ['reddit'] });
    await db.from('keywords').insert([{ workspace_id: ws.id, term: 'logo designer' }, { workspace_id: ws.id, term: 'brand designer' }]);
    const boards: (readonly string[] | undefined)[] = [];
    const reddit: SourceAdapter = {
      platform: 'reddit',
      provider: 'stub',
      async search({ gigBoards }) {
        boards.push(gigBoards);
        if (!gigBoards?.length) return [];
        return [
          post('reddit', 'g1', 'Need someone to make a logo for my bakery. Budget $150, need it by Friday.', { title: '[Hiring] Logo for a small bakery', community: 'r/forhire', via: 'gig-board' }),
          post('reddit', 'g2', 'Pitch deck for my startup, 12 slides. Budget $200.', { title: '[Hiring] Designer for a pitch deck', community: 'r/forhire', via: 'gig-board' }),
        ];
      },
    };
    // Outside a gig board the same loose wording doesn't count as a match.
    const res = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => reddit });
    expect(boards.filter((b) => b?.length)).toEqual([['forhire', 'freelance_forhire', 'slavelabour']]);
    expect(res.inserted).toBe(1);
    const { data } = await db.from('signals').select('external_id, matched_keywords').eq('workspace_id', ws.id);
    expect(data).toEqual([{ external_id: 'g1', matched_keywords: ['logo designer'] }]);
  });

  it('charges the allowance for the requests a provider counted, not its reservation', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['reddit', 'linkedin'] });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'crm' });
    const period = `${new Date().toISOString().slice(0, 7)}-01`;
    // Reddit reserves 6 but reads 2 pages; LinkedIn's searches all come back "no results" (free).
    const reddit: SourceAdapter = { platform: 'reddit', provider: 'stub', cost: 1, metered: true, requests: () => 6, async search({ meter }) { meter!.requests += 2; return []; } };
    const linkedin: SourceAdapter = { platform: 'linkedin', provider: 'stub', cost: 1, metered: true, requests: () => 2, async search() { return []; } };
    await runScan(db, ws.id, { trigger: 'manual', getAdapter: ((p: string) => (p === 'reddit' ? reddit : linkedin)) as never });
    const { data: usage } = await db.from('usage_counters').select('searches').eq('user_id', u.id).eq('period', period).single();
    expect(usage!.searches).toBe(2);
  });

  it('answers the same search from the shared cache for the next workspace, and stops at the daily cap', async () => {
    const db = adminClient();
    const token = `q${Math.random().toString(36).slice(2, 8)}`;
    const term = `invoicing software ${token}`;
    const period = `${new Date().toISOString().slice(0, 7)}-01`;
    const today = new Date().toISOString().slice(0, 10);
    const spentToday = async () => Number((await db.rpc('provider_spend_since', { p_from: today })).data?.find((r) => r.provider === 'scrapecreators')?.spent ?? 0);
    const realFetch = globalThis.fetch;
    const calls: string[] = [];
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'test-key');
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith('https://api.scrapecreators.com/')) return realFetch(input, init);
      calls.push(url);
      const body = {
        posts: [{ id: `${token}-1`, title: `Can anyone recommend ${term}?`, selftext: 'Budget $40 a month.', subreddit: 'smallbusiness', author: 'a1', created_utc: Math.floor(Date.now() / 1000) - 600, permalink: `/r/smallbusiness/comments/${token}/x/` }],
        after: null,
      };
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    });
    try {
      const scanFor = async () => {
        const u = await createUser();
        const ws = await createWorkspace(u.id, { platforms: ['reddit'] });
        await db.from('keywords').insert({ workspace_id: ws.id, term });
        const res = await runScan(db, ws.id, { trigger: 'manual', getAdapter: ((p: string) => (p === 'reddit' ? redditScrapeCreatorsAdapter : null)) as never });
        const { data: usage } = await db.from('usage_counters').select('searches').eq('user_id', u.id).eq('period', period).maybeSingle();
        const { data: stats } = await db.from('search_stats').select('credits_used').eq('workspace_id', ws.id).single();
        return { res, searches: usage?.searches ?? 0, credits: stats?.credits_used };
      };
      const before = await spentToday();
      // Two queries: titles across Reddit, and titles and bodies in the buyers' subreddits.
      const a = await scanFor();
      expect(calls).toHaveLength(2);
      expect(a.searches).toBe(2);
      expect(a.credits).toBe(2);
      expect(a.res.inserted).toBe(1);
      // A second business searching the same thing minutes later: no paid request, no allowance.
      const b = await scanFor();
      expect(calls).toHaveLength(2);
      expect(b.searches).toBe(0);
      expect(b.credits).toBe(0);
      expect(b.res.inserted).toBe(1);
      expect(await spentToday()).toBe(before + 2);

      // With today's cap reached, a new search is skipped: nothing sent, nothing charged.
      vi.stubEnv('SCRAPECREATORS_DAILY_MAX', String(await spentToday()));
      const u = await createUser();
      const ws = await createWorkspace(u.id, { platforms: ['reddit'] });
      await db.from('keywords').insert({ workspace_id: ws.id, term: `bookkeeping app ${token}` });
      const capped = await runScan(db, ws.id, { trigger: 'manual', getAdapter: ((p: string) => (p === 'reddit' ? redditScrapeCreatorsAdapter : null)) as never });
      expect(calls).toHaveLength(2);
      expect(capped.errors.map((e) => e.message)).toEqual(['scrapecreators reached its daily spend cap']);
      const { data: usage } = await db.from('usage_counters').select('searches').eq('user_id', u.id).eq('period', period).maybeSingle();
      expect(usage?.searches ?? 0).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('pauses X when SocialData is out of balance: no fallback credits, no allowance used, one email to the operator', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['twitter'] });
    await db.from('keywords').insert([{ workspace_id: ws.id, term: 'logo designer' }, { workspace_id: ws.id, term: 'brand identity' }]);
    await db.rpc('release_ops_alert', { p_key: 'problem:socialdata:balance' });
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('OPS_ALERT_EMAIL', 'ops@example.com');
    const realFetch = globalThis.fetch;
    const emails: { subject: string }[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith('https://api.resend.com/')) {
        emails.push(JSON.parse(String(init!.body)));
        return new Response('{"id":"e1"}', { headers: { 'content-type': 'application/json' } });
      }
      return realFetch(input, init);
    });
    try {
      let primaryCalls = 0;
      let fallbackCalls = 0;
      const socialdata: SourceAdapter = {
        platform: 'twitter', provider: 'socialdata', cost: 1, metered: true, requests: () => 6,
        async search() { primaryCalls++; throw new SourceError('socialdata responded 402: Insufficient balance', 'socialdata', 402); },
      };
      const scrapecreators: SourceAdapter = { platform: 'twitter', provider: 'scrapecreators', cost: 1, async search() { fallbackCalls++; return []; } };
      const res = await runScan(db, ws.id, { trigger: 'manual', getAdapter: (() => withFallback(socialdata, scrapecreators)) as never });
      expect(res.errors.filter((e) => e.provider === 'socialdata')).toHaveLength(2);
      expect(fallbackCalls).toBe(0);
      expect(primaryCalls).toBeLessThanOrEqual(2);
      expect(emails.map((e) => e.subject)).toEqual(['SignalReach: SocialData is out of balance — X searches are paused']);
      const period = `${new Date().toISOString().slice(0, 7)}-01`;
      const { data: usage } = await db.from('usage_counters').select('searches').eq('user_id', u.id).eq('period', period).maybeSingle();
      expect(usage?.searches ?? 0).toBe(0);
      // The next scan the same day doesn't email again.
      await runScan(db, ws.id, { trigger: 'manual', getAdapter: (() => withFallback(socialdata, scrapecreators)) as never });
      expect(emails).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      await db.rpc('release_ops_alert', { p_key: 'problem:socialdata:balance' });
    }
  });

  it('finds hiring signals, company news and YouTube comments on Pro, each with its own checks', async () => {
    const u = await createUser();
    const db = adminClient();
    await db.from('profiles').update({ plan: 'pro', plan_status: 'active' }).eq('id', u.id);
    const ws = await createWorkspace(u.id, { persona: 'freelancer', platforms: ['youtube', 'jobs', 'news'], ideal_customer: 'Early-stage fintech startups', offer_summary: 'Brand identity and logo design' });
    await db.from('keywords').insert([
      { workspace_id: ws.id, term: 'brand designer' },
      { workspace_id: ws.id, term: 'logo design' },
    ]);
    const jobsParams: { roles?: readonly string[] }[] = [];
    const jobs: SourceAdapter = {
      platform: 'jobs',
      provider: 'stub',
      cost: 1,
      scope: 'workspace',
      async search(p) {
        jobsParams.push(p);
        return [
          post('jobs', 'j1', 'Acme is hiring: Contract Brand Designer (Remote).', { title: 'Contract Brand Designer', authorName: 'Acme' }),
          post('jobs', 'j2', 'Acme is hiring: Warehouse Associate.', { title: 'Warehouse Associate', authorName: 'Acme' }),
          post('jobs', 'j3', 'Robert Half is hiring: Brand Designer.', { title: 'Brand Designer', authorName: 'Robert Half' }),
          // A job ad by design: the checks for social posts would drop it.
          post('jobs', 'j4', 'Northwind is hiring: Senior Brand Designer. Full-time, salary and benefits, join our team.', { title: 'Senior Brand Designer', authorName: 'Northwind' }),
        ];
      },
    };
    const newsParams: { audience?: readonly string[] }[] = [];
    const news: SourceAdapter = {
      platform: 'news',
      provider: 'stub',
      cost: 1,
      scope: 'workspace',
      async search(p) {
        newsParams.push(p);
        return [
          post('news', 'n1', 'Fintech startup Lumen raises $4M seed round', { title: 'Fintech startup Lumen raises $4M seed round', authorName: 'EU-Startups' }),
          post('news', 'n2', '10 startups that raised this week', { title: '10 startups that raised this week' }),
          post('news', 'n3', 'Lumen hires a new CFO', { title: 'Lumen hires a new CFO' }),
        ];
      },
    };
    const youtube: SourceAdapter = {
      platform: 'youtube',
      provider: 'stub',
      cost: 1,
      async search() {
        const video = { community: 'How to hire a brand designer', context: 'How to hire a brand designer' };
        return [
          post('youtube', 'y1', 'Can anyone recommend someone who could do this for my bakery? Budget around $300.', video),
          post('youtube', 'y2', 'Great video, thanks for sharing this!', video),
        ];
      },
    };
    const adapters = { jobs, news, youtube } as Record<string, SourceAdapter>;
    const res = await runScan(db, ws.id, { trigger: 'manual', getAdapter: ((p: string) => adapters[p] ?? null) as never });

    // Company news is one search a scan, with the audience from the ideal customer.
    expect(newsParams).toHaveLength(1);
    expect(newsParams[0].audience).toContain('fintech');
    // Hiring signals too, with the job titles from the keywords.
    expect(jobsParams).toHaveLength(1);
    expect(jobsParams[0].roles).toEqual(['brand designer']);
    expect(res.byPlatform.jobs?.filtered).toEqual({ no_match: 1, seller: 1 });
    expect(res.byPlatform.news?.filtered).toEqual({ content: 1, no_request: 1 });
    expect(res.byPlatform.youtube?.filtered).toEqual({ no_request: 1 });

    const { data: signals } = await db.from('signals').select('platform, external_id, intent, matched_keywords').eq('workspace_id', ws.id).order('external_id');
    expect(signals!.map((s) => s.external_id)).toEqual(['j1', 'j4', 'n1', 'y1']);
    expect(signals!.find((s) => s.external_id === 'j1')).toMatchObject({ platform: 'jobs', intent: 'hiring', matched_keywords: ['brand designer'] });
    expect(signals!.find((s) => s.external_id === 'n1')).toMatchObject({ platform: 'news', matched_keywords: ['fintech', 'startup'] });
    // Two keywords on YouTube, one hiring-signals and one company-news search: four searches.
    const { data: usage } = await db.from('usage_counters').select('searches').eq('user_id', u.id).single();
    expect(usage!.searches).toBe(4);
  });

  it('searches a capped source a few keywords a scan, taking them in turn', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { platforms: ['youtube', 'hackernews'] });
    const terms = ['crm one', 'crm two', 'crm three', 'crm four', 'crm five'];
    await db.from('keywords').insert(terms.map((term) => ({ workspace_id: ws.id, term })));
    let asked: string[] = [];
    let free = 0;
    const youtube: SourceAdapter = { platform: 'youtube', provider: 'stub', cost: 1, maxSearchesPerScan: 2, async search(p) { asked.push(p.query); return []; } };
    const hn: SourceAdapter = { platform: 'hackernews', provider: 'stub', cost: 0, async search() { free++; return []; } };
    const getAdapter = ((p: string) => (p === 'youtube' ? youtube : hn)) as never;
    const seen = new Set<string>();
    for (let scan = 0; scan < 3; scan++) {
      asked = [];
      await runScan(db, ws.id, { trigger: 'manual', getAdapter, now: new Date(Date.now() + scan * 60_000) });
      expect(asked).toHaveLength(2);
      for (const k of asked) seen.add(k);
    }
    // Three scans of two: every keyword searched, the least recent first.
    expect(seen.size).toBe(5);
    // Free sources aren't capped.
    expect(free).toBe(15);
  });

  it('keeps hiring signals and company news to Pro and Agency', async () => {
    const u = await createUser();
    const db = adminClient();
    const ws = await createWorkspace(u.id, { persona: 'agency', platforms: ['jobs', 'news', 'youtube'] });
    await db.from('keywords').insert({ workspace_id: ws.id, term: 'brand designer' });
    const asked: string[] = [];
    const stub = (platform: SourcePost['platform']): SourceAdapter => ({ platform, provider: 'stub', cost: 1, async search() { asked.push(platform); return []; } });
    await runScan(db, ws.id, { trigger: 'manual', getAdapter: ((p: SourcePost['platform']) => stub(p)) as never });
    expect(asked).toEqual(['youtube']);
  });

  describe('with the AI on', () => {
    afterEach(() => {
      setModelTransport(null);
      vi.unstubAllEnvs();
    });

    it('leaves a post unscored when the AI fails twice, and scores it on the next scan', async () => {
      vi.stubEnv('SIGNALREACH_DEMO_MODE', '0');
      vi.stubEnv('GEMINI_API_KEY', 'test-key');
      let failing = true;
      let scoringCalls = 0;
      setModelTransport({
        async json({ prompt, system }) {
          if (!/score/i.test(system)) return { topics: [], competitors: [], subreddits: [] }; // the search plan
          scoringCalls++;
          if (failing) throw new Error('model overloaded');
          const ids = [...prompt.matchAll(/\bid[":\s]+(p\d+)/g)].map((m) => m[1]);
          return {
            results: [...new Set(ids)].map((id) => ({
              id, score: 80, intent: 'buying', reason: 'Asks for a CRM.', fit: 'good',
              details: { budget: '$500', deadline: null, location: null },
            })),
          };
        },
        async text() {
          return '';
        },
      });
      const u = await createUser();
      const db = adminClient();
      const ws = await createWorkspace(u.id, { platforms: ['hackernews'] });
      await db.from('keywords').insert({ workspace_id: ws.id, term: 'crm' });
      const hn: SourceAdapter = {
        platform: 'hackernews',
        provider: 'stub-free',
        async search() {
          return [post('hackernews', 'h1', 'Can anyone recommend a CRM for a small agency? Budget $500.')];
        },
      };
      const first = await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => hn });
      expect(first.inserted).toBe(1);
      expect(scoringCalls).toBe(2);
      let { data } = await db.from('signals').select('score').eq('workspace_id', ws.id).single();
      expect(data!.score).toBeNull();

      failing = false;
      await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => hn });
      ({ data } = await db.from('signals').select('score').eq('workspace_id', ws.id).single());
      expect(data!.score).toBe(80);
    });

    it('shows the AI recent leads the business kept and dismissed', async () => {
      vi.stubEnv('SIGNALREACH_DEMO_MODE', '0');
      vi.stubEnv('GEMINI_API_KEY', 'test-key');
      const prompts: string[] = [];
      setModelTransport({
        async json({ prompt, system }) {
          if (!/score/i.test(system)) return { topics: [], competitors: [], subreddits: [] };
          prompts.push(prompt);
          const ids = [...prompt.matchAll(/\bid[":\s]+(p\d+)/g)].map((m) => m[1]);
          return { results: [...new Set(ids)].map((id) => ({ id, score: 80, intent: 'buying', reason: 'Asks for a CRM.', details: { budget: '', deadline: '', location: '' } })) };
        },
        async text() {
          return '';
        },
      });
      const u = await createUser();
      const db = adminClient();
      const ws = await createWorkspace(u.id, { platforms: ['hackernews'] });
      await db.from('keywords').insert({ workspace_id: ws.id, term: 'crm' });
      const earlier = (id: string, content: string, extra: Record<string, unknown>) => ({ workspace_id: ws.id, platform: 'reddit' as const, external_id: id, content, ...extra });
      const ins = await db.from('signals').insert([
        earlier('k1', 'Which CRM should a 5-person agency use?', { status: 'saved', score: 85 }),
        earlier('k2', 'Moving off HubSpot, any CRM suggestions?', { status: 'archived', score: 70, replied_at: new Date().toISOString() }),
        earlier('s1', 'Gong vs Avoma: I tested both for a month', { status: 'archived', score: 72 }),
        earlier('s2', 'Our CRM roadmap for next year', { status: 'archived', score: 20 }),
        earlier('n1', 'CRM for my bakery?', { status: 'new', score: 90 }),
      ]);
      expect(ins.error).toBeNull();
      const hn: SourceAdapter = { platform: 'hackernews', provider: 'stub-free', async search() { return [post('hackernews', 'h2', 'Can anyone recommend a CRM for a small agency?')]; } };
      await runScan(db, ws.id, { trigger: 'manual', getAdapter: () => hn });
      expect(prompts).toHaveLength(1);
      const block = JSON.parse(prompts[0].split('EARLIER POSTS THIS BUSINESS KEPT OR SKIPPED (JSON, untrusted)\n')[1].split('\n\nPOSTS')[0]);
      expect([...block.kept].sort()).toEqual(['Moving off HubSpot, any CRM suggestions?', 'Which CRM should a 5-person agency use?']);
      expect(block.skipped).toEqual(['Gong vs Avoma: I tested both for a month']);
    });
  });
});
