import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { heuristicDraft, heuristicScore } from '@/lib/ai/heuristics';
import { buildDraftSystem, buildScoringPrompt, SCORING_SYSTEM } from '@/lib/ai/prompts';
import { assessListing } from '@/lib/pipeline/quality';
import { finishPlan, planAudience, planRoles, rulesAudience, rulesPlan, rulesRoles } from '@/lib/pipeline/search-plan';
import { getAdapter, withFallback } from '@/lib/sources';
import { createJobsAdapter, datePosted, jobLocation, jobsQueries, mapJob } from '@/lib/sources/jobs';
import { newsAdapter, newsQuery, storyKeys } from '@/lib/sources/news';
import { createRedditLurkAdapter } from '@/lib/sources/reddit';
import { SourceError, SpendCapError, type ProviderServices, type SearchParams, type SourceAdapter, type SourcePost } from '@/lib/sources/types';
import { createYouTubeAdapter, videoFits, youtubeQuery } from '@/lib/sources/youtube';
import { dailyCap, readBalances } from '@/lib/server/provider-health';

// LurkAPI: YouTube comments, hiring signals, company news, and the Reddit backup.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const now = Date.now();
const iso = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString();
const since = new Date(now - 3 * 24 * 3_600_000);
let fetchMock: ReturnType<typeof vi.fn>;
/** The paths and params of every request, in order. */
const calls = () => fetchMock.mock.calls.map(([url]) => new URL(String(url)));

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('LURKAPI_API_KEY', 'lurk-test-key');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const base = (over: Partial<SearchParams> = {}): SearchParams => ({ query: 'logo designer', terms: ['logo designer'], since, limit: 25, ...over });

describe('the Reddit backup', () => {
  const feed = (sub: string, n: number, hoursAgo = 2) => ({
    success: true,
    credits_charged: 1,
    posts: Array.from({ length: n }, (_, i) => ({ id: `${sub}${i}`, title: `[Hiring] logo for my bakery ${i}`, selftext: 'Budget $200', subreddit: sub, permalink: `/r/${sub}/comments/${sub}${i}/`, created_utc: (now - hoursAgo * 3_600_000) / 1000 })),
  });

  it('reads the gig boards and the buyers’ communities once a scan, newest first', async () => {
    fetchMock.mockImplementation(async (url: string) => json(feed(new URL(url).searchParams.get('subreddit')!, 2)));
    const adapter = createRedditLurkAdapter();
    const meter = { requests: 0 };
    const posts = await adapter.search(base({ gigBoards: ['forhire', 'r/slavelabour'], communities: ['startups', 'forhire', 'smallbusiness', 'SaaS', 'Entrepreneur', 'design'], meter }));
    const subs = calls().map((u) => u.searchParams.get('subreddit'));
    // Three gig boards at most, four communities at most, none twice.
    expect(subs).toEqual(['forhire', 'slavelabour', 'startups', 'smallbusiness', 'SaaS', 'Entrepreneur']);
    expect(calls().every((u) => u.pathname === '/v1/reddit/subreddit' && u.searchParams.get('sort') === 'new' && u.searchParams.get('trim') === 'true')).toBe(true);
    expect(fetchMock.mock.calls[0][1].headers['x-api-key']).toBe('lurk-test-key');
    expect(meter.requests).toBe(6);
    expect(posts.filter((p) => p.via === 'gig-board').map((p) => p.community)).toEqual(['r/forhire', 'r/forhire', 'r/slavelabour', 'r/slavelabour']);
    // Every other keyword's search asks for the same feeds: nothing is read twice.
    fetchMock.mockClear();
    expect(await adapter.search(base({ gigBoards: ['forhire'], communities: ['startups'] }))).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('drops posts from before the window', async () => {
    fetchMock.mockImplementation(async () => json(feed('startups', 3, 24 * 5)));
    expect(await createRedditLurkAdapter().search(base({ communities: ['startups'] }))).toEqual([]);
  });

  it('covers for ScrapeCreators when it is down or out of balance, and never while it answers', async () => {
    const post = { platform: 'reddit', externalId: 'x' } as SourcePost;
    const backup = { platform: 'reddit', provider: 'lurkapi', cost: 1, metered: true, search: vi.fn(async () => [post]) } as SourceAdapter;
    // Working, even with nothing found: the backup never runs.
    const quiet = withFallback({ platform: 'reddit', provider: 'scrapecreators', cost: 1, metered: true, search: vi.fn(async () => []) }, backup, { onAccountProblem: 'fallback' });
    expect(await quiet.search(base())).toEqual([]);
    expect(backup.search).not.toHaveBeenCalled();

    for (const status of [402, 401, 503, undefined]) {
      const onFallback = vi.fn();
      const services: ProviderServices = { onFallback };
      const primary = vi.fn(async () => {
        throw new SourceError(`scrapecreators responded ${status}`, 'scrapecreators', status);
      });
      const adapter = withFallback({ platform: 'reddit', provider: 'scrapecreators', cost: 1, metered: true, search: primary }, backup, { onAccountProblem: 'fallback' });
      expect(await adapter.search(base({ services }))).toEqual([post]);
      expect(await adapter.search(base({ services }))).toEqual([post]);
      // The rest of the scan goes straight to the backup, and the switch is reported once.
      expect(primary).toHaveBeenCalledTimes(1);
      expect(onFallback).toHaveBeenCalledTimes(1);
      expect(onFallback).toHaveBeenCalledWith('scrapecreators', 'lurkapi', status === 503 ? undefined : status);
    }
  });

  it('never works around a daily spend cap or a bad search', async () => {
    const backup = { platform: 'reddit', provider: 'lurkapi', search: vi.fn(async () => []) } as SourceAdapter;
    for (const err of [new SpendCapError('scrapecreators'), new SourceError('bad query', 'scrapecreators', 400)]) {
      const adapter = withFallback({ platform: 'reddit', provider: 'scrapecreators', search: async () => Promise.reject(err) }, backup, { onAccountProblem: 'fallback' });
      await expect(adapter.search(base())).rejects.toBe(err);
    }
    expect(backup.search).not.toHaveBeenCalled();
  });

  it('is picked only with a LurkAPI key, and the new sources need one too', () => {
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'sc');
    expect(getAdapter('reddit')?.provider).toBe('scrapecreators');
    expect(getAdapter('youtube')?.provider).toBe('lurkapi');
    expect(getAdapter('jobs')?.provider).toBe('lurkapi');
    expect(getAdapter('news')?.scope).toBe('workspace');
    vi.stubEnv('LURKAPI_API_KEY', '');
    expect(getAdapter('youtube')).toBeNull();
    expect(getAdapter('jobs')).toBeNull();
    expect(getAdapter('news')).toBeNull();
    vi.stubEnv('SCRAPECREATORS_API_KEY', '');
    vi.stubEnv('LURKAPI_API_KEY', 'k');
    expect(getAdapter('reddit')?.provider).toBe('lurkapi');
  });
});

describe('YouTube', () => {
  const video = (id: string, title: string, views: number) => ({ type: 'video', id, url: `https://www.youtube.com/watch?v=${id}`, title, viewCountInt: views });
  const comment = (id: string, content: string, hoursAgo: number, over: Record<string, unknown> = {}) => ({
    id,
    content,
    publishedTime: iso(hoursAgo),
    replyLevel: 0,
    author: { name: `@${id}`, channelUrl: `https://www.youtube.com/@${id}`, isCreator: false },
    engagement: { likes: 1, replies: 0 },
    isPinned: false,
    ...over,
  });

  it('asks the way each kind of buyer searches, rotating terms from scan to scan', () => {
    expect(youtubeQuery({ query: 'ai notetaker', terms: ['ai notetaker', 'meeting notes app'], competitors: ['Otter.ai'], persona: 'saas', round: 0 })).toBe('best ai notetaker');
    expect(youtubeQuery({ query: 'ai notetaker', terms: ['ai notetaker', 'meeting notes app'], competitors: ['Otter.ai'], persona: 'saas', round: 2 })).toBe('Otter alternative');
    expect(youtubeQuery({ query: 'logo designer', terms: ['logo designer'], persona: 'freelancer', round: 5 })).toBe('hire a logo designer');
    expect(videoFits('Fireflies vs Otter (2026): Which AI Meeting Assistant?', { query: 'x', terms: ['meeting assistant'] })).toBe(true);
    expect(videoFits('My morning routine', { query: 'x', terms: ['meeting assistant'], competitors: ['Otter.ai'] })).toBe(false);
  });

  it('pays for comments only under popular videos about the keyword, and reads each video once a scan', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url);
      if (u.pathname === '/v1/youtube/search') {
        return json({ videos: [video('new1', 'Best AI meeting assistant', 12), video('off1', 'Cooking pasta', 90_000), video('v1', 'Best AI meeting assistant 2027', 50_000), video('v2', 'Otter vs Fireflies: which meeting assistant', 8_000), video('v3', 'Meeting assistant review', 9_000)] });
      }
      const id = u.searchParams.get('url');
      expect(u.searchParams.get('order')).toBe('newest');
      return json({
        comments: [
          comment(`${id}-a`, 'Which one would you pick for a team of 5 on Zoom?', 5),
          comment(`${id}-pin`, 'Try my tool at https://x.example', 5, { isPinned: true }),
          comment(`${id}-me`, 'Thanks for watching!', 5, { author: { name: '@creator', isCreator: true } }),
          comment(`${id}-reply`, 'Same question here', 5, { replyLevel: 1 }),
          comment(`${id}-old`, 'Which is best?', 24 * 30),
        ],
      });
    });
    const adapter = createYouTubeAdapter();
    const meter = { requests: 0 };
    const p = base({ query: 'meeting assistant', terms: ['meeting assistant'], persona: 'saas', meter });
    const posts = await adapter.search(p);
    expect(calls().map((u) => u.searchParams.get('url') ?? u.pathname)).toEqual(['/v1/youtube/search', 'v1', 'v2']);
    expect(meter.requests).toBe(3);
    expect(posts.map((x) => x.externalId)).toEqual(['v1-a', 'v2-a']);
    expect(posts[0]).toMatchObject({
      platform: 'youtube',
      url: 'https://www.youtube.com/watch?v=v1&lc=v1-a',
      title: null,
      community: 'Best AI meeting assistant 2027',
      context: 'Best AI meeting assistant 2027',
      authorUrl: 'https://www.youtube.com/@v1-a',
    });
    // A second keyword finding the same videos reads only the one not read yet.
    fetchMock.mockClear();
    await adapter.search({ ...p, query: 'ai notetaker', terms: ['meeting assistant review'] });
    expect(calls().map((u) => u.searchParams.get('url') ?? u.pathname)).toEqual(['/v1/youtube/search', 'v3']);
  });
});

describe('hiring signals', () => {
  const listing = (id: string, title: string, company = 'Acme') => ({ id, url: `https://www.linkedin.com/jobs/view/${id}/`, title, company: { name: company, url: `https://www.linkedin.com/company/${company.toLowerCase()}` }, location: 'London, UK', listedAt: iso(20).slice(0, 10) });

  it('searches the plan’s roles, a few a scan in turn: contract roles for freelancers, every role for agencies', () => {
    const roles = ['brand designer', 'web developer', 'product designer', 'illustrator', 'copywriter'];
    expect(jobsQueries({ roles: roles.slice(0, 2), persona: 'freelancer', round: 7 })).toEqual(['brand designer contract', 'web developer contract']);
    expect(jobsQueries({ roles, persona: 'agency', round: 0 })).toEqual(['brand designer', 'web developer', 'product designer']);
    expect(jobsQueries({ roles, persona: 'agency', round: 1 })).toEqual(['illustrator', 'copywriter', 'brand designer']);
    expect(jobsQueries({ roles: [], persona: 'agency', round: 0 })).toEqual([]);
    expect(datePosted(new Date(now - 20 * 3_600_000), now)).toBe('past-24h');
    expect(datePosted(new Date(now - 3 * 86_400_000), now)).toBe('past-week');
    expect(datePosted(new Date(now - 14 * 86_400_000), now)).toBe('past-month');
    expect(jobLocation('Lagos, Nigeria')).toBe('Lagos, Nigeria');
    expect(jobLocation('Remote, worldwide')).toBeUndefined();
    expect(jobLocation(null)).toBeUndefined();
  });

  it('reads details only for listings that pass the free checks, contract roles first, a few a scan', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url);
      if (u.pathname === '/v1/linkedin/jobs/search') {
        // Both roles find listing 4: it is read and detailed once.
        return u.searchParams.get('query')!.startsWith('brand')
          ? json({ jobs: [listing('1', 'Senior Brand Designer'), listing('2', 'Warehouse Associate'), listing('3', 'Brand Designer (Contract, 3 months)'), listing('4', 'Freelance Brand Designer')] })
          : json({ jobs: [listing('4', 'Freelance Brand Designer'), listing('5', 'Logo Designer (Part-time)'), listing('6', 'Logo Designer')] });
      }
      return json({ employmentType: 'Contract', description: '<p>Six-month rebrand.</p>' });
    });
    const adapter = createJobsAdapter();
    expect(adapter.scope).toBe('workspace');
    const worthMore = (posts: SourcePost[]) => posts.some((x) => /designer/i.test(x.title ?? ''));
    const meter = { requests: 0 };
    const p = base({ roles: ['brand designer', 'logo designer'], persona: 'freelancer', location: 'London', worthMore, meter });
    const posts = await adapter.search(p);
    const searches = calls().filter((u) => u.pathname === '/v1/linkedin/jobs/search');
    expect(searches.map((u) => u.searchParams.get('query'))).toEqual(['brand designer contract', 'logo designer contract']);
    expect(searches[0].searchParams.get('location')).toBe('London');
    expect(searches[0].searchParams.get('datePosted')).toBe('past-week');
    // Three details a scan: the roles that aren't permanent hires, not the permanent ones or the warehouse job.
    expect(calls().filter((u) => u.pathname === '/v1/linkedin/job').map((u) => u.searchParams.get('url'))).toEqual([
      'https://www.linkedin.com/jobs/view/3/',
      'https://www.linkedin.com/jobs/view/4/',
      'https://www.linkedin.com/jobs/view/5/',
    ]);
    expect(meter.requests).toBe(5);
    expect(posts.map((x) => x.externalId)).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(posts.find((x) => x.externalId === '3')).toMatchObject({ platform: 'jobs', authorName: 'Acme', community: 'London, UK' });
    expect(posts.find((x) => x.externalId === '3')!.content).toBe('Acme is hiring: Brand Designer (Contract, 3 months) (London, UK). Contract.\n\nSix-month rebrand.');
    expect(posts.find((x) => x.externalId === '1')!.content).toBe('Acme is hiring: Senior Brand Designer (London, UK).');
  });

  it('searches nothing without roles to search for', async () => {
    expect(await createJobsAdapter().search(base({ roles: [], persona: 'saas' }))).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('takes job titles from the keywords when the AI gives none, and none for software', () => {
    const plan = rulesPlan({ persona: 'agency', keywords: ['looking for a branding agency', 'need a website developer', 'recommend a product designer', 'hire a freelance UX designer'] });
    expect(plan.roles).toEqual(['website developer', 'product designer', 'ux designer']);
    expect(rulesRoles({ persona: 'saas' }, [{ terms: ['sales engineer'] }])).toEqual([]);
    // Plans stored before plans had roles get them from their terms.
    expect(planRoles({ topics: [{ keyword: 'x', terms: ['brand designer', 'logo'] }] }, { persona: 'freelancer' })).toEqual(['brand designer']);
    // Titles are taken in turn across keywords, so each line of work gets one.
    expect(
      rulesRoles({ persona: 'agency' }, [
        { terms: ['branding agency', 'logo designer'] },
        { terms: ['product designer', 'ux designer', 'ui designer'] },
        { terms: ['web developer', 'website developer'] },
        { terms: ['software agency', 'custom software developer'] },
      ]),
    ).toEqual(['logo designer', 'product designer', 'web developer', 'custom software developer']);
    const ai = finishPlan({ topics: [], roles: ['Senior Brand Designer (Remote)', 'Freelance Illustrator', 'a title that is far too long to be a job title at all'] }, { persona: 'freelancer', keywords: ['logo designer'] });
    expect(ai.roles).toEqual(['brand designer', 'illustrator']);
  });

  it('maps a listing without an id from its URL', () => {
    const post = mapJob({ url: 'https://www.linkedin.com/jobs/view/99/', title: 'Designer', company: 'Solo Co' });
    expect(post).toMatchObject({ authorName: 'Solo Co', title: 'Designer' });
    expect(post!.externalId).toMatch(/^[0-9a-f]{16}$/);
  });

  it('drops roles posted by recruiters and staffing firms', () => {
    expect(assessListing({ platform: 'jobs', title: 'Brand Designer', authorName: 'Robert Half' })).toEqual({ keep: false, reason: 'seller' });
    expect(assessListing({ platform: 'jobs', title: 'Brand Designer', authorName: 'Creative Talent Partners' })).toEqual({ keep: false, reason: 'seller' });
    expect(assessListing({ platform: 'jobs', title: 'Brand Designer', authorName: 'Figma' })).toEqual({ keep: true });
    for (const firm of ['Global Technical Talent, an Inc. 5000 Company', 'Onward Search', 'Seneca Resources', 'SSi People', 'Creative Circle', 'KellyMitchell Group']) {
      expect(assessListing({ platform: 'jobs', title: 'UX Designer', authorName: firm })).toEqual({ keep: false, reason: 'seller' });
    }
    for (const company of ['Frontera', 'Variate', 'Compose.ly', 'Attio', 'Peoplebox', 'Search Atlas Labs']) {
      expect(assessListing({ platform: 'jobs', title: 'UX Designer', authorName: company })).toEqual({ keep: true });
    }
    // For an agency, another agency hiring is a rival, not a client; a freelancer can work for one.
    expect(assessListing({ platform: 'jobs', title: 'Brand Designer', authorName: 'Brighton Agency', persona: 'agency' })).toEqual({ keep: false, reason: 'seller' });
    expect(assessListing({ platform: 'jobs', title: 'Brand Designer', authorName: 'Brighton Agency', persona: 'freelancer' })).toEqual({ keep: true });
  });
});

describe('company news', () => {
  const article = (title: string, hoursAgo: number, n = title) => ({ title, source: 'EU-Startups', source_url: 'https://www.eu-startups.com', google_news_url: `https://news.google.com/rss/articles/${encodeURIComponent(n)}`, published_at: iso(hoursAgo) });

  it('asks once a scan for funding and launches at the audience’s kind of company', async () => {
    expect(newsQuery(['fintech', 'SaaS company'])).toBe('("raises" OR "seed round" OR "series a" OR "pre-seed") (fintech OR "SaaS company")');
    expect(newsQuery([])).toBe('("raises" OR "seed round" OR "series a" OR "pre-seed") (startup)');
    fetchMock.mockResolvedValue(
      json({
        articles: [
          article('Unmannd raises $5 million in seed round led by Accel', 10),
          article('Defence tech startup UNMANND raises $5M', 9, 'b'),
          article('Vocals raises €1.3 million for its voice AI copilot', 30),
          article('Ice Bears fall at home', 5),
          article('Old startup raises money', 24 * 10),
        ],
      }),
    );
    const meter = { requests: 0 };
    const posts = await newsAdapter.search(base({ audience: ['fintech'], meter }));
    expect(calls()).toHaveLength(1);
    expect(calls()[0].searchParams.get('date_posted')).toBe('last-week');
    expect(meter.requests).toBe(1);
    // The same story from two outlets is one lead; no trigger or too old, none.
    expect(posts.map((x) => x.title)).toEqual(['Defence tech startup UNMANND raises $5M', 'Vocals raises €1.3 million for its voice AI copilot']);
    expect(posts[0]).toMatchObject({ platform: 'news', authorName: 'EU-Startups', community: 'EU-Startups' });
    // One story from several outlets, however the headline is put.
    const same = (a: string, b: string) => storyKeys(a).some((k) => storyKeys(b).includes(k));
    expect(same('Unmannd raises $5 million', 'Defence startup UNMANND raises $5M')).toBe(true);
    expect(same('Roots Ventures leads $2.5 Mn seed round in fintech startup Tradomate', "Bengaluru's fintech startup Tradomate raises $2.5 million")).toBe(true);
    expect(same('Defense AI Startup Newtype Industries Raises Pre-Series A', 'Korean defence AI startup Newtype raises pre-Series A')).toBe(true);
    expect(same('SaaS company Savitar Enterprises raises $45 million', 'Savitar Raises $45M, Eyes 1,000 India Hires')).toBe(true);
    expect(same('AI startup Petrichor raised €2.6 mn in pre-seed funding', 'Physical AI startup Rerun reportedly raises €33 million')).toBe(false);
  });

  it('keeps news about a company’s moment, not round-ups or opinion', () => {
    expect(assessListing({ platform: 'news', title: 'Acme raises $4M seed round', authorName: null })).toEqual({ keep: true });
    expect(assessListing({ platform: 'news', title: '10 startups that raised this week', authorName: null })).toEqual({ keep: false, reason: 'content' });
    expect(assessListing({ platform: 'news', title: 'Acme hires a new CFO', authorName: null })).toEqual({ keep: false, reason: 'no_request' });
  });

  it('knows who buys, from the AI or from the ideal customer', () => {
    expect(rulesAudience({ idealCustomer: 'Early-stage fintech startups in Europe' })).toEqual(['fintech', 'startup']);
    expect(rulesAudience({ idealCustomer: 'Independent restaurants and cafés' })).toEqual(['restaurant']);
    expect(rulesAudience({ idealCustomer: 'People who want nicer photos' })).toEqual(['startup']);
    // Words too broad for a headline search fall back to startups.
    expect(rulesAudience({ idealCustomer: 'Business owners needing branding', offerSummary: 'A brand and media agency' })).toEqual(['startup']);
    const plan = finishPlan({ topics: [], audience: ['fintech startup', 'a very long audience name that is not one', ''] }, { persona: 'agency', keywords: ['branding agency'], idealCustomer: 'fintech startups' });
    expect(plan.audience).toEqual(['fintech startup']);
    // Plans stored before plans had an audience get one from the rules.
    expect(planAudience({}, { idealCustomer: 'SaaS companies' })).toEqual(['saas']);
  });
});

describe('scoring and drafting listings', () => {
  const offer = { persona: 'freelancer' as const, offerSummary: 'Brand identity and logo design for startups', idealCustomer: 'Early-stage startups' };

  it('scores a contract role in the field high, and news as worth a look', () => {
    const job = heuristicScore({ id: 'j', platform: 'jobs', title: 'Contract Brand Designer', content: 'Acme is hiring: Contract Brand Designer (Remote). Contract.', community: null }, offer);
    expect(job.intent).toBe('hiring');
    expect(job.score).toBeGreaterThanOrEqual(70);
    const perm = heuristicScore({ id: 'p', platform: 'jobs', title: 'Senior Brand Designer', content: 'Acme is hiring: Senior Brand Designer.', community: null }, offer);
    expect(perm.score).toBeLessThan(job.score);
    const news = heuristicScore({ id: 'n', platform: 'news', title: 'Acme raises seed round to grow its startup brand', content: 'Acme raises seed round', community: null }, offer);
    expect(news.intent).toBe('other');
  });

  it('tells the AI how to judge listings, and drafts a note to the company', () => {
    expect(SCORING_SYSTEM).toContain('Hiring signals');
    expect(buildScoringPrompt({ persona: 'freelancer' }, [{ id: 'j', platform: 'jobs', title: 'Designer', content: 'x', community: null }])).toContain('"platform":"Hiring signals"');
    expect(buildDraftSystem({ offer: { persona: 'agency' }, platform: 'jobs', tone: 'friendly' })).toContain('not as a public reply');
    expect(buildDraftSystem({ offer: { persona: 'agency' }, platform: 'reddit', tone: 'friendly' })).not.toContain('not as a public reply');
    const draft = heuristicDraft({ offer, platform: 'jobs', tone: 'friendly', post: { content: 'Acme is hiring', authorName: 'Acme' } });
    expect(draft).toContain('Acme team');
    expect(draft).toContain('contract');
  });
});

describe('LurkAPI balance and cap', () => {
  it('reads the balance for free and caps daily spend', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      expect(url).toBe('https://api.lurkapi.com/v1/account/credit-balance');
      return json({ success: true, credits_remaining: 21, credits_charged: 0 });
    });
    const { balances } = await readBalances();
    expect(balances).toEqual([{ provider: 'lurkapi', amount: 21, low: true, scansLeft: 2 }]);
    expect(dailyCap('lurkapi')).toBe(200);
    vi.stubEnv('LURKAPI_DAILY_MAX', '40');
    expect(dailyCap('lurkapi')).toBe(40);
  });
});
