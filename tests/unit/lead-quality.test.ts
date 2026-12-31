import { afterEach, describe, expect, it, vi } from 'vitest';
import { gigMatches, isCompetitorAccount, matchTopics, normalize } from '@/lib/pipeline/matching';
import { contentKey, contentKeys } from '@/lib/pipeline/dedupe';
import { assessPost } from '@/lib/pipeline/quality';
import { finishPlan, gigBoardsFor, planKey, rulesPlan, spokenName, storedPlan } from '@/lib/pipeline/search-plan';
import { usedCost } from '@/lib/pipeline/scan';
import { bareName, hasDomain, productSubjects, requestPhrases, withArticle } from '@/lib/sources/queries';
import { mapSocialDataTweet, xLatestQuery, xSocialDataAdapter, xWideQuery } from '@/lib/sources/twitter';
import { linkedInQueries, scrapeCreatorsDateWindow } from '@/lib/sources/linkedin';
import { blueskyQueries } from '@/lib/sources/bluesky';
import { redditCommunityQuery, redditSearchQuery } from '@/lib/sources/reddit';

const now = new Date('2026-12-31T12:00:00Z');
const since = new Date('2026-12-21T12:00:00Z');

describe('matching', () => {
  it('strips domains so "Otter.ai" and "Otter" are the same word', () => {
    expect(normalize('Switching from Otter.ai')).toBe(normalize('switching from otter'));
  });

  it('counts a plan term as a match for its keyword', () => {
    const topics = [{ keyword: 'looking for a meeting assistant', terms: ['ai notetaker'] }];
    expect(matchTopics('What AI notetaker do you use for client calls?', topics).keywords).toEqual(['looking for a meeting assistant']);
    expect(matchTopics('Notes from my trip', topics).keywords).toEqual([]);
  });

  it('counts a competitor only when the post means the product', () => {
    const topics = [{ keyword: 'alternative to Otter.ai', terms: ['ai notetaker'] }];
    const names = ['Otter.ai', 'Fireflies.ai', 'Gong', 'Chorus'];
    const named = (text: string) => matchTopics(text, topics, names).competitors;
    expect(named('Otter keeps missing names in my meetings, any alternatives?')).toEqual(['Otter']);
    expect(named('Switched from otter.ai last month')).toEqual(['Otter']);
    expect(named('Gong vs Chorus for a five person team?')).toEqual(['Gong', 'Chorus']);
    expect(named('Paying for Otter is not worth it')).toEqual(['Otter']);
    expect(named('Just dropping my little sea otter drawing here!')).toEqual([]);
    expect(named('Fireflies blinked along the hedge, switching on and off')).toEqual([]);
    expect(named('Is there a pedal which does vibrato and chorus equally well?')).toEqual([]);
    // A keyword that is only a competitor's name matches through that name.
    expect(matchTopics('Just dropping my little sea otter drawing here!', topics, names).keywords).toEqual([]);
    expect(matchTopics('Otter keeps missing names in my meetings', topics, names).keywords).toEqual(['alternative to Otter.ai']);
  });
});

describe('search terms shared by keywords', () => {
  it('searches each term once, under the first keyword that has it', async () => {
    const { uniqueSearchTerms } = await import('@/lib/pipeline/scan');
    const topics = new Map([
      ['looking for a product designer', { terms: ['product designer', 'ux designer'] }],
      ['recommend a freelance ux designer', { terms: ['freelance ux designer', 'Product Designer', 'ux designer'] }],
      ['hire remote product designer', { terms: ['product designer', 'UX designer'] }],
    ]);
    const out = uniqueSearchTerms([...topics.keys()], topics);
    expect(out.get('looking for a product designer')).toEqual(['product designer', 'ux designer']);
    expect(out.get('recommend a freelance ux designer')).toEqual(['freelance ux designer']);
    expect(out.get('hire remote product designer')).toEqual([]);
  });
});

describe('Hacker News launches', () => {
  it('drops "Show HN" and "Launch HN" posts but keeps comments under them', async () => {
    const { isJobSeekerPost } = await import('@/lib/sources/hackernews');
    expect(isJobSeekerPost({ title: 'Show HN: Chorus Review, multimodal code review' })).toBe(true);
    expect(isJobSeekerPost({ title: 'Launch HN: Acme (YC W27) - meeting notes for sales' })).toBe(true);
    expect(isJobSeekerPost({ story_title: 'Show HN: Chorus Review', comment_text: 'Which notetaker do you use with this?' })).toBe(false);
    expect(isJobSeekerPost({ title: 'Ask HN: Which AI notetaker do you use?' })).toBe(false);
  });
});

describe('competitor accounts', () => {
  it('recognises a competitor posting about itself, not a person who shares part of the name', () => {
    const names = ['Fireflies.ai', 'Gong', 'Avoma'];
    expect(isCompetitorAccount('FirefliesAI', 'Fireflies.ai', names)).toBe(true);
    expect(isCompetitorAccount('gong_io', null, names)).toBe(true);
    expect(isCompetitorAccount('acme-123', 'Avoma', names)).toBe(true);
    expect(isCompetitorAccount('PaulBGong', 'Paul Gong', names)).toBe(false);
    expect(isCompetitorAccount(null, null, names)).toBe(false);
  });
});

describe('search plan', () => {
  const saas = {
    persona: 'saas' as const,
    competitors: ['Otter.ai', 'Fireflies.ai'],
    keywords: ['alternative to Otter.ai', 'looking for a meeting assistant'],
  };

  it('falls back to each keyword\'s subject without AI', () => {
    const plan = rulesPlan(saas, now);
    expect(plan.source).toBe('rules');
    expect(plan.competitors).toEqual(['Otter.ai', 'Fireflies.ai']);
    const assistant = plan.topics.find((t) => t.keyword === 'looking for a meeting assistant');
    expect(assistant?.terms).toEqual(['meeting assistant']);
    // A keyword that only names a competitor is searched through the competitor list.
    expect(plan.topics.find((t) => t.keyword === 'alternative to Otter.ai')?.terms).toEqual([]);
    expect(plan.subreddits.length).toBeGreaterThan(0);
  });

  it('keeps competitor names out of AI terms and gives services no competitors', () => {
    const plan = finishPlan(
      {
        topics: [{ keyword: 'alternative to Otter.ai', terms: ['otter alternative', 'like otter', 'ai notetaker'] }],
        competitors: ['Granola', 'Gong'],
        subreddits: ['r/sales', 'forhire', 'r/SaaS'],
      },
      saas,
      now,
    );
    expect(plan.source).toBe('ai');
    expect(plan.topics.find((t) => t.keyword === 'alternative to Otter.ai')?.terms).toEqual(['ai notetaker']);
    expect(plan.competitors).toEqual(['Otter.ai', 'Fireflies.ai', 'Granola', 'Gong']);

    const agency = finishPlan({ topics: [], competitors: ['Pentagram'] }, { persona: 'agency', competitors: ['IDEO'], keywords: ['need a branding agency'] }, now);
    expect(agency.competitors).toEqual([]);
  });

  it('rebuilds a stored plan when the inputs change, or when AI can do better than rules', () => {
    const plan = rulesPlan(saas, now);
    expect(storedPlan(plan, saas)).toEqual(plan);
    expect(storedPlan(plan, saas, true)).toBeNull();
    expect(storedPlan(plan, { ...saas, keywords: ['crm'] })).toBeNull();
    expect(planKey(saas)).not.toBe(planKey({ ...saas, persona: 'agency' }));
    expect(spokenName('Fireflies.ai')).toBe('Fireflies');
  });
});

describe('query builders', () => {
  it('writes requests the way people ask', () => {
    expect(withArticle('looking for a', 'ux designer')).toBe('looking for a ux designer');
    expect(withArticle('need a', 'illustrator')).toBe('need an illustrator');
    expect(hasDomain('Otter.ai')).toBe(true);
    expect(bareName('Otter.ai')).toBe('Otter');
    const phrases = requestPhrases({ query: 'need a logo', terms: ['logo designer', 'brand designer'], persona: 'agency' });
    expect(phrases).toContain('need a logo designer');
    expect(phrases).toContain('looking for a brand designer');
  });

  it('packs request phrases into one newest-first X search', () => {
    const q = xLatestQuery({ query: 'need a logo', terms: ['logo designer'], persona: 'freelancer', since, exclude: ['for hire'] });
    expect(q).toMatch(/^\(".+" OR /);
    expect(q).toContain('"looking for a logo designer"');
    expect(q).toContain('-filter:retweets -filter:replies lang:en since:2026-12-21');
    expect(q).toContain('-"for hire"');
    expect(q.length).toBeLessThanOrEqual(500);
  });

  it('also searches X widely for service businesses: the terms with any asking word, minus job ads', () => {
    const q = xWideQuery({ query: 'need a logo', terms: ['logo designer', 'branding'], persona: 'freelancer', since, exclude: ['for hire'] })!;
    expect(q.startsWith('("logo designer" OR branding) (need OR needed OR looking OR hire OR hiring OR recommend')).toBe(true);
    expect(q).toContain('"anyone know"');
    expect(q).toContain('-"is hiring" -"we\'re hiring" -"we are hiring" -"apply now"');
    expect(q).toContain('-filter:retweets -filter:replies lang:en since:2026-12-21 -"for hire"');
    expect(q.length).toBeLessThanOrEqual(500);
    expect(xWideQuery({ query: 'ai notetaker', persona: 'saas', since })).toBeNull();
  });

  it('pairs software and competitors with choosing words on X', () => {
    const p = { query: 'alternative to Otter.ai', terms: ['ai notetaker'], competitors: ['Otter.ai', 'Granola'] };
    expect(productSubjects(p)).toEqual(['"ai notetaker"', '"otter.ai"', '("Granola" (notetaker))']);
    const q = xLatestQuery({ ...p, persona: 'saas', since });
    expect(q).toContain('(recommend OR recommendations OR alternative');
    expect(q).toContain('"otter.ai"');
  });

  it('runs one exact LinkedIn phrase per search, rotating each scan', () => {
    const p = { query: 'need a logo', terms: ['logo designer', 'brand designer'], persona: 'agency' as const };
    const [first] = linkedInQueries({ ...p, round: 0 });
    const [second] = linkedInQueries({ ...p, round: 1 });
    expect(first).toMatch(/^".+"$/);
    expect(second).not.toBe(first);
    expect(linkedInQueries({ query: 'crm' })).toEqual(['crm']);
    // Software discussion is found with plain words.
    expect(linkedInQueries({ query: 'x', terms: ['ai notetaker'], competitors: ['Otter.ai'], persona: 'saas' }, 2)).toEqual([
      'Otter alternative',
      'ai notetaker recommendations',
    ]);
  });

  it('asks LinkedIn for the past week on later scans and the past month on the first', () => {
    const t = Date.parse('2026-12-31T12:00:00Z');
    // A later scan looks back exactly a week, and the request is built a moment after that.
    expect(scrapeCreatorsDateWindow(new Date(t - 7 * 864e5), t + 50)).toBe('last-week');
    expect(scrapeCreatorsDateWindow(new Date(t - 10 * 864e5), t)).toBe('last-month');
    expect(scrapeCreatorsDateWindow(new Date(t - 12 * 36e5), t)).toBe('last-day');
  });

  it('runs many short Bluesky searches', () => {
    const qs = blueskyQueries({ query: 'need a logo', terms: ['logo designer'], competitors: ['Otter.ai'], persona: 'agency' });
    expect(qs).toContain('"logo designer"');
    expect(qs).toContain('otter.ai');
    expect(qs).toContain('"alternative to Otter"');
    expect(qs.length).toBeLessThanOrEqual(12);
  });

  it('searches Reddit by any plan term, and bare product names only in the plan\'s communities', () => {
    const site = redditSearchQuery('alternative to Otter.ai', [], ['ai notetaker'], { persona: 'saas', competitors: ['Otter.ai', 'Chorus'] });
    expect(site).toContain('(title:"otter.ai" OR title:"ai notetaker")');
    expect(site).not.toContain('Chorus');
    expect(site).toContain('title:which');
    const local = redditCommunityQuery(['ai notetaker'], ['sales', 'r/SaaS'], [], ['Chorus']);
    expect(local).toContain('(subreddit:sales OR subreddit:SaaS)');
    expect(local).toContain('Chorus');
    expect(redditCommunityQuery([], ['sales'])).toBeNull();
  });
});

describe('SocialData tweets', () => {
  it('maps a tweet and skips retweets', () => {
    const tweet = {
      id_str: '1872',
      full_text: 'need a ui ux designer, fully remote https://t.co/x',
      tweet_created_at: '2026-12-30T10:00:00.000000Z',
      user: { screen_name: 'founder', name: 'A Founder', profile_image_url_https: 'https://pbs.twimg.com/a.jpg' },
      favorite_count: 3,
      reply_count: 2,
      retweet_count: 1,
    };
    expect(mapSocialDataTweet(tweet)).toMatchObject({
      platform: 'twitter',
      externalId: '1872',
      url: 'https://x.com/founder/status/1872',
      authorHandle: 'founder',
      postedAt: '2026-12-30T10:00:00.000Z',
    });
    expect(mapSocialDataTweet({ ...tweet, retweeted_status: {} })).toBeNull();
  });
});

describe('cross-posts', () => {
  const body = 'We are a two person team building a budgeting app and need someone to own product design end to end, part time.';
  it('treats the same post with a new title, or without its body, as one post', () => {
    const a = contentKeys({ title: '[Hiring] Product designer, remote', content: body, authorHandle: 'sam' });
    const retitled = contentKeys({ title: '[Hiring] Product designer, part time', content: body, authorHandle: 'sam' });
    const bodiless = contentKeys({ title: '[Hiring] Product designer, remote', content: '', authorHandle: 'sam' });
    expect(a.some((k) => retitled.includes(k))).toBe(true);
    expect(a.some((k) => bodiless.includes(k))).toBe(true);
    expect(contentKey({ title: null, content: `${body} https://x.co #design`, authorHandle: 'other' })).toBe(
      contentKey({ title: null, content: body, authorHandle: 'sam' }),
    );
  });
  it('keeps two people asking the same short question apart', () => {
    expect(contentKey({ title: null, content: 'I need a logo designer', authorHandle: 'a' })).not.toBe(
      contentKey({ title: null, content: 'I need a logo designer', authorHandle: 'b' }),
    );
  });
});

describe('persona-aware filter', () => {
  const stems = ['ai', 'notetak'];
  it('keeps software buyers who compare instead of asking', () => {
    for (const title of [
      'Which AI notetaker is actually useful after the meeting?',
      "What's the best AI notetaker for sales calls?",
      'Have you implemented an AI notetaker? Which ones are good?',
      'PhD student, stuck between AI notetaker choices',
    ]) {
      expect(assessPost({ title, content: 'Details inside.', community: 'r/sales' }, { persona: 'saas', subjectStems: stems }), title).toEqual({ keep: true });
    }
  });
  it('does not treat comparing words as a request for a service business', () => {
    expect(
      assessPost({ title: 'Which AI notetaker is actually useful?', content: 'Details inside.', community: null }, { persona: 'agency', subjectStems: stems }),
    ).toEqual({ keep: false, reason: 'no_request' });
  });
  it('drops sellers who open with a buyer question', () => {
    for (const content of [
      'Looking for a UI designer? Contact me on Discord for a quote.',
      'Need a product designer who ships fast? Designers like me turn ideas into apps.',
      'Is anyone looking for a freelance product designer? I have 13 years of experience.',
      'Are you looking for a UX designer that will make your app shine? Send me a direct message.',
    ]) {
      expect(assessPost({ title: null, content, community: null }, { persona: 'freelancer', subjectStems: ['design'] }).keep, content).toBe(false);
    }
  });
});

describe('gig boards', () => {
  const topics = [
    { keyword: 'logo designer', terms: ['logo designer', 'brand identity designer'] },
    { keyword: 'web developer', terms: ['website developer', 'webflow developer'] },
  ];
  it('matches a request by what it needs, however it is worded', () => {
    expect(gigMatches('[Hiring] need someone to make a logo for my bakery', topics).keywords).toEqual(['logo designer']);
    expect(gigMatches('[Hiring] Build my Webflow site, $800', topics).keywords).toEqual(['web developer']);
    expect(gigMatches('[Hiring] rebrand: new brand identity and packaging', topics)).toMatchObject({ keywords: ['logo designer'], stems: expect.arrayContaining(['brand']) });
  });
  it("doesn't match on role words alone", () => {
    expect(gigMatches('[Hiring] designer for a pitch deck', topics).keywords).toEqual([]);
    expect(gigMatches('[Hiring] developer needed for a Discord bot', topics).keywords).toEqual([]);
  });
  it('keeps a real request and drops sellers', () => {
    const ctx = (text: string) => ({ competitors: [], subjectStems: gigMatches(text, topics).stems, persona: 'freelancer' as const });
    const ask = '[Hiring] need someone to make a logo for my bakery';
    expect(assessPost({ title: ask, content: 'Budget $150, need it by Friday. DM me with your portfolio.', community: 'r/forhire' }, ctx(ask)).keep).toBe(true);
    const sell = '[For Hire] logo designer, 10 years of experience';
    expect(assessPost({ title: sell, content: 'Portfolio in my profile, $50 a logo.', community: 'r/forhire' }, ctx(sell))).toMatchObject({ keep: false, reason: 'seller' });
  });
  it('reads the general boards plus the trade boards a plan picked, for service businesses only', () => {
    expect(gigBoardsFor('freelancer', ['startups', 'DesignJobs'])).toEqual(['forhire', 'freelance_forhire', 'slavelabour', 'DesignJobs']);
    expect(gigBoardsFor('agency', [])).toEqual(['forhire', 'freelance_forhire', 'slavelabour']);
    expect(gigBoardsFor('saas', ['forhire'])).toEqual([]);
  });
});

describe('search allowance', () => {
  const adapter = { platform: 'reddit', provider: 'x', cost: 1, search: async () => [] } as const;
  it('charges nothing for counted searches that found nothing', () => {
    expect(usedCost({ adapter: { ...adapter, metered: true }, cost: 2, meter: { requests: 0 }, ok: true })).toBe(0);
  });
  it('charges what the provider counted, up to the reservation', () => {
    expect(usedCost({ adapter, cost: 6, meter: { requests: 2 }, ok: true })).toBe(2);
    expect(usedCost({ adapter, cost: 6, meter: { requests: 9 }, ok: true })).toBe(6);
    // Some pages ran before a later page failed.
    expect(usedCost({ adapter, cost: 6, meter: { requests: 1 }, ok: false })).toBe(1);
  });
  it('charges the whole reservation for providers that don\'t count, and nothing for failures', () => {
    expect(usedCost({ adapter, cost: 2, meter: { requests: 0 }, ok: true })).toBe(2);
    expect(usedCost({ adapter, cost: 2, meter: { requests: 0 }, ok: false })).toBe(0);
    expect(usedCost({ adapter: { ...adapter, cost: 0 }, cost: 0, meter: { requests: 3 }, ok: true })).toBe(0);
  });
});

describe('SocialData paging', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const now = Date.parse('2026-12-28T00:00:00Z');
  const tweet = (id: string, hoursAgo: number) => ({
    id_str: id,
    full_text: 'Can anyone recommend a good logo designer? Budget $300',
    tweet_created_at: new Date(now - hoursAgo * 3_600_000).toISOString(),
    user: { screen_name: 'baker', name: 'Baker' },
  });
  it('reads both queries until the window starts, at most 3 pages each, without repeats', async () => {
    vi.stubEnv('SOCIALDATA_API_KEY', 'k');
    const fetchMock = vi.fn(async (url: string) => {
      const u = new URL(url);
      const page = Number(u.searchParams.get('cursor') ?? 0);
      const wide = u.searchParams.get('query')!.includes('(need OR');
      // Newest first; each page reaches 10 hours further back, and both queries find "shared".
      const tweets = [tweet('shared', 0.5), tweet(wide ? `w${page}` : `e${page}`, page * 10 + 1)];
      return new Response(JSON.stringify({ tweets, next_cursor: String(page + 1) }), { headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    // An 8-hour window: page 1 already reaches 11 hours back, so each query stops after 2 pages.
    let meter = { requests: 0 };
    const posts = await xSocialDataAdapter.search({ query: 'logo designer', terms: ['logo designer'], persona: 'agency', since: new Date(now - 8 * 3_600_000), limit: 25, meter });
    expect(meter.requests).toBe(4);
    expect(posts.map((p) => p.externalId).sort()).toEqual(['e0', 'e1', 'shared', 'w0', 'w1']);
    // A 30-day window: 3 pages each, no more.
    meter = { requests: 0 };
    await xSocialDataAdapter.search({ query: 'logo designer', terms: ['logo designer'], persona: 'agency', since: new Date(now - 30 * 86_400_000), limit: 25, meter });
    expect(meter.requests).toBe(6);
    expect(xSocialDataAdapter.requests!({ persona: 'agency' })).toBe(6);
    expect(xSocialDataAdapter.requests!({ persona: 'saas' })).toBe(3);
  });
});

describe('SocialData keeps what it paid for', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const at = Date.parse('2026-12-28T00:00:00Z');
  const tweet = (id: string, hoursAgo: number) => ({
    id_str: id,
    full_text: 'Can anyone recommend a good logo designer? Budget $300',
    tweet_created_at: new Date(at - hoursAgo * 3_600_000).toISOString(),
    user: { screen_name: 'baker', name: 'Baker' },
  });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const params = (meter: { requests: number }) => ({ query: 'logo designer', terms: ['logo designer'], persona: 'agency' as const, since: new Date(at - 30 * 86_400_000), limit: 25, meter });

  it('keeps earlier pages when a later page fails', async () => {
    vi.stubEnv('SOCIALDATA_API_KEY', 'k');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = new URL(url);
      const wide = u.searchParams.get('query')!.includes('(need OR');
      if (u.searchParams.get('cursor')) return json({ status: 'error', message: 'Insufficient balance' }, 402);
      return json({ tweets: [tweet(wide ? 'w0' : 'e0', 1)], next_cursor: '1' });
    }));
    const meter = { requests: 0 };
    const posts = await xSocialDataAdapter.search(params(meter));
    expect(posts.map((p) => p.externalId).sort()).toEqual(['e0', 'w0']);
    // Only the pages that were answered count.
    expect(meter.requests).toBe(2);
  });

  it('returns one query’s posts when the other fails outright, and fails when both do', async () => {
    vi.stubEnv('SOCIALDATA_API_KEY', 'k');
    let both = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const wide = new URL(url).searchParams.get('query')!.includes('(need OR');
      if (wide || both) return json({ status: 'error', message: 'Insufficient balance' }, 402);
      return json({ tweets: [tweet('e0', 1)], next_cursor: null });
    }));
    const meter = { requests: 0 };
    expect((await xSocialDataAdapter.search(params(meter))).map((p) => p.externalId)).toEqual(['e0']);
    expect(meter.requests).toBe(1);
    both = true;
    await expect(xSocialDataAdapter.search(params({ requests: 0 }))).rejects.toMatchObject({ status: 402 });
  });
});
