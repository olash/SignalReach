import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import hn from '../fixtures/hn-search.json';
import rd from '../fixtures/reddit-search.json';
import sc from '../fixtures/scrapecreators-reddit.json';
import bs from '../fixtures/bluesky-search.json';
import li from '../fixtures/unipile-linkedin.json';
import scli from '../fixtures/scrapecreators-linkedin.json';
import scx from '../fixtures/scrapecreators-x.json';
import { hackerNewsAdapter, isJobSeekerPost, mapHnHit, resetHackerNewsCache } from '@/lib/sources/hackernews';
import { extractRedditPosts, mapRedditPost, redditScrapeCreatorsAdapter, redditSearchQuery } from '@/lib/sources/reddit';
import { mapBskyPost } from '@/lib/sources/bluesky';
import { linkedInScrapeCreatorsAdapter, linkedInUnipileAdapter, mapLinkedInPost, mapScrapeCreatorsLinkedInPost } from '@/lib/sources/linkedin';
import { mapScrapeCreatorsTweet, xScrapeCreatorsAdapter, xSearchQuery } from '@/lib/sources/twitter';
import { fetchJson, htmlToText, toIso } from '@/lib/sources/http';
import { mockPostsFor } from '@/lib/sources/mock';
import { getAdapter, withFallback } from '@/lib/sources';
import { SourceError, type SourceAdapter, type SourcePost } from '@/lib/sources/types';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

const since = new Date('2026-12-09T00:00:00Z');
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('http helpers', () => {
  it('converts HN HTML to text', () => {
    expect(htmlToText('Hi<p>there &amp; <a href="x">you</a>&#x27;re')).toBe("Hi\n\nthere & you're");
  });
  it('parses seconds, milliseconds and strings to ISO', () => {
    expect(toIso(1797300000)).toBe('2026-12-15T02:00:00.000Z');
    expect(toIso(1797300000000)).toBe('2026-12-15T02:00:00.000Z');
    expect(toIso('Mon Dec 14 09:12:44 +0000 2026')).toBe('2026-12-14T09:12:44.000Z');
    expect(toIso('not a date')).toBeNull();
    expect(toIso(null)).toBeNull();
  });
  it('retries on 429 then succeeds', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 429, { 'retry-after': '0' })).mockResolvedValueOnce(jsonResponse({ ok: 1 }));
    await expect(fetchJson('https://x.test', { provider: 't' })).resolves.toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('does not retry on 401 and names the provider', async () => {
    fetchMock.mockResolvedValue(new Response('bad key', { status: 401 }));
    await expect(fetchJson('https://x.test', { provider: 'twitterapi.io' })).rejects.toThrow(/twitterapi\.io responded 401/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('Hacker News (real recorded response)', () => {
  it('drops people advertising themselves but keeps clients', () => {
    expect(isJobSeekerPost({ story_title: 'Ask HN: Who wants to be hired? (December 2026)', comment_text: 'Location: Lagos' })).toBe(true);
    expect(isJobSeekerPost({ story_title: 'Ask HN: Freelancer? Seeking freelancer? (December 2026)', comment_text: '<p>SEEKING WORK | React</p>' })).toBe(true);
    expect(isJobSeekerPost({ story_title: 'Ask HN: Freelancer? Seeking freelancer? (December 2026)', comment_text: 'SEEKING FREELANCER | Designer for onboarding' })).toBe(false);
    expect(isJobSeekerPost({ title: 'Ask HN: Best CRM for a 10-person team?', comment_text: null })).toBe(false);
  });
  it('maps every hit to a post with an HN permalink', () => {
    const posts = hn.hits.map((h) => mapHnHit(h as never)).filter(Boolean);
    expect(posts.length).toBe(hn.hits.length);
    for (const p of posts) {
      expect(p!.platform).toBe('hackernews');
      expect(p!.url).toMatch(/^https:\/\/news\.ycombinator\.com\/item\?id=\d+$/);
      expect(p!.content.length).toBeGreaterThan(0);
      expect(p!.content).not.toMatch(/<\/?(p|a|i)>/);
      expect(p!.postedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
  });
  it('searches each term as an exact phrase, newest first, with a time filter', async () => {
    resetHackerNewsCache();
    fetchMock.mockImplementation(async () => jsonResponse(hn));
    await hackerNewsAdapter.search({ query: 'looking for a CRM', terms: ['crm', 'sales pipeline tool'], since, limit: 30 });
    const urls = fetchMock.mock.calls.map((c) => new URL(c[0]));
    const searches = urls.filter((u) => u.searchParams.get('tags') === '(story,comment)');
    expect(searches.map((u) => u.searchParams.get('query'))).toEqual(['"crm"', '"sales pipeline tool"']);
    for (const u of searches) {
      expect(u.hostname).toBe('hn.algolia.com');
      expect(u.pathname).toBe('/api/v1/search_by_date');
      expect(u.searchParams.get('numericFilters')).toBe(`created_at_i>${since.getTime() / 1000}`);
      expect(u.searchParams.get('typoTolerance')).toBe('false');
    }
  });
});

describe('Reddit', () => {
  it('extracts posts from an official listing and skips NSFW/removed', () => {
    const posts = extractRedditPosts(rd).map(mapRedditPost).filter(Boolean);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      externalId: '1hd8x2k',
      community: 'r/smallbusiness',
      url: 'https://www.reddit.com/r/smallbusiness/comments/1hd8x2k/looking_for_a_crm/',
      authorUrl: 'https://www.reddit.com/user/agency_owner_22',
    });
  });
  it('handles the reseller envelope', async () => {
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
    fetchMock.mockResolvedValue(jsonResponse(sc));
    const posts = await redditScrapeCreatorsAdapter.search({ query: 'pipedrive alternative', since, limit: 10 });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ community: 'r/SaaS', engagement: { score: 30, replies: 22 } });
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('query')).toBe(redditSearchQuery('pipedrive alternative'));
  });
  it('asks for the subject and a request word in the title, and no seller phrases', () => {
    const asks = '(title:need OR title:looking OR title:seeking OR title:recommend OR title:hiring OR title:anyone OR title:advice OR title:help OR title:alternative OR title:suggestions OR title:switching OR title:frustrated)';
    const sells = 'NOT title:"for hire" NOT title:offering NOT title:"hire me"';
    // Job-board subreddits are excluded as far as the length limit allows.
    const core = (q: string) => q.replace(/ NOT subreddit:\S+/g, '');
    expect(redditSearchQuery('recommend a CRM')).toContain('NOT subreddit:jobboardsearch');
    expect(core(redditSearchQuery('looking for a web developer'))).toBe(`(title:web OR title:website) AND (title:developer OR title:dev) AND ${asks} ${sells}`);
    expect(core(redditSearchQuery('recommend a CRM'))).toBe(`title:crm AND ${asks} ${sells}`);
    expect(core(redditSearchQuery('crm', ['my portfolio', 'say "hi"']))).toBe(`title:crm AND ${asks} ${sells} NOT "my portfolio" NOT "say hi"`);
    // With a plan, any of its terms in the title counts.
    expect(core(redditSearchQuery('looking for a web developer', [], ['web developer', 'wordpress']))).toBe(
      `(title:"web developer" OR title:wordpress) AND ${asks} ${sells}`,
    );
    expect(redditSearchQuery('"exact phrase please"')).toBe('"exact phrase please"');
    expect(redditSearchQuery('hubspot OR pipedrive')).toBe('hubspot OR pipedrive');
  });
  describe('pages', () => {
    const base = sc.posts[0];
    // A page of `n` posts, newest first, one hour apart, starting `startHours` before `now`.
    const now = Date.parse('2026-12-20T00:00:00Z');
    const page = (n: number, startHours: number, after?: string) => ({
      success: true,
      after,
      posts: Array.from({ length: n }, (_, i) => ({ ...base, id: `p${startHours + i}`, created_utc: (now - (startHours + i) * 3_600_000) / 1000 })),
    });
    const queries = () => fetchMock.mock.calls.map((c) => new URL(c[0]).searchParams);

    it('follows the next page while it is full and inside the window, up to 3 on a first scan', async () => {
      vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
      fetchMock.mockImplementation(async (url: string) => {
        const after = new URL(url).searchParams.get('after');
        const n = after ? Number(after.slice(1)) : 0;
        return jsonResponse(page(25, n * 25, `t${n + 1}`));
      });
      const meter = { requests: 0 };
      const posts = await redditScrapeCreatorsAdapter.search({ query: 'logo designer', communities: ['smallbusiness'], since: new Date(now - 30 * 86_400_000), limit: 25, deep: true, meter });
      // Two searches (site-wide and the communities), three pages each.
      expect(meter.requests).toBe(6);
      expect(posts).toHaveLength(150);
      expect(queries().filter((q) => q.get('after') === 't1')).toHaveLength(2);
      expect(queries().some((q) => q.get('after') === 't3')).toBe(false);
      expect(redditScrapeCreatorsAdapter.requests!({ deep: true })).toBe(6);
      expect(redditScrapeCreatorsAdapter.requests!({ deep: false })).toBe(4);
    });
    it('stops at a short page, at the start of the window, and at 2 pages on later scans', async () => {
      vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
      // Short page: one request per search.
      fetchMock.mockImplementation(async () => jsonResponse(page(12, 0, 't1')));
      let meter = { requests: 0 };
      await redditScrapeCreatorsAdapter.search({ query: 'logo designer', communities: ['smallbusiness'], since: new Date(now - 30 * 86_400_000), limit: 25, deep: true, meter });
      expect(meter.requests).toBe(2);
      // Full page, but its oldest post is already before `since` (24 hours of posts, 12 hour window).
      fetchMock.mockReset();
      fetchMock.mockImplementation(async () => jsonResponse(page(25, 0, 't1')));
      meter = { requests: 0 };
      await redditScrapeCreatorsAdapter.search({ query: 'logo designer', communities: ['smallbusiness'], since: new Date(now - 12 * 3_600_000), limit: 25, deep: true, meter });
      expect(meter.requests).toBe(2);
      // Busy day on a later scan: 2 pages, no more.
      fetchMock.mockReset();
      fetchMock.mockImplementation(async (url: string) => {
        const after = new URL(url).searchParams.get('after');
        const n = after ? Number(after.slice(1)) : 0;
        return jsonResponse(page(25, n * 2, `t${n + 1}`));
      });
      meter = { requests: 0 };
      await redditScrapeCreatorsAdapter.search({ query: 'logo designer', communities: ['smallbusiness'], since: new Date(now - 2 * 86_400_000), limit: 25, meter });
      expect(meter.requests).toBe(4);
    });
    it('reads the newest [Hiring] posts of the gig boards and marks them', async () => {
      vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
      fetchMock.mockImplementation(async (url: string) => {
        const q = new URL(url).searchParams.get('query')!;
        return jsonResponse(q.includes('title:hiring') && q.startsWith('(subreddit:forhire') ? { success: true, posts: [{ ...base, id: 'gig1', title: '[Hiring] logo for my bakery' }] } : { success: true, posts: [] });
      });
      const meter = { requests: 0 };
      const posts = await redditScrapeCreatorsAdapter.search({ query: 'logo designer', communities: ['smallbusiness'], since, limit: 25, gigBoards: ['forhire', 'r/slavelabour'], exclude: ['unpaid'], meter });
      expect(posts).toEqual([expect.objectContaining({ externalId: 'gig1', via: 'gig-board' })]);
      // Site-wide, the communities, and the gig boards.
      expect(meter.requests).toBe(3);
      expect(queries().map((q) => q.get('query'))).toContain('(subreddit:forhire OR subreddit:slavelabour) AND title:hiring NOT "unpaid"');
      expect(redditScrapeCreatorsAdapter.requests!({ deep: true, gigBoards: ['forhire'] })).toBe(9);
    });
  });
  it('stays under Reddit\'s query length limit', () => {
    const q = redditSearchQuery('custom business software', Array.from({ length: 5 }, (_, i) => `a fairly long exclude phrase number ${i} here`));
    expect(q.length).toBeLessThanOrEqual(512);
  });
});

describe('X (ScrapeCreators)', () => {
  it('maps posts, keeps the long text, drops reposts and picture links', () => {
    const posts = scx.posts.map((p) => mapScrapeCreatorsTweet(p as never)).filter(Boolean);
    expect(posts).toHaveLength(2);
    expect(posts[0]).toMatchObject({
      platform: 'twitter',
      externalId: '1870000000000000001',
      url: 'https://x.com/cafeowner_demo/status/1870000000000000001',
      authorHandle: 'cafeowner_demo',
      authorName: 'Demo Cafe',
      postedAt: '2026-12-23T14:05:00.000Z',
      engagement: { likes: 4, replies: 6, reposts: 1 },
      hasLink: false,
    });
    expect(posts[0]!.content).not.toContain('t.co');
    expect(posts[1]!.content).toBe('Need a website for your business? We build fast sites in 7 days. Full packages from $499 https://studio.example.com');
    expect(posts[1]!.hasLink).toBe(true);
  });
  it('searches the keyword without reposts or exclude phrases', async () => {
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
    fetchMock.mockResolvedValue(jsonResponse(scx));
    const posts = await xScrapeCreatorsAdapter.search({ query: 'need a website developer', since, limit: 10, exclude: ['for hire'] });
    expect(posts).toHaveLength(2);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/v1/twitter/search/posts');
    expect(url.searchParams.get('query')).toBe('need a website developer -filter:retweets -"for hire"');
    expect(xSearchQuery('crm', ['a "quoted" one'])).toBe('crm -filter:retweets -"a quoted one"');
  });
});

describe('Bluesky', () => {
  it('builds bsky.app links from AT URIs', () => {
    const posts = bs.posts.map((p) => mapBskyPost(p as never)).filter(Boolean);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url).toBe('https://bsky.app/profile/nadia.bsky.social/post/3lbx2k7yyy');
  });
});

describe('LinkedIn via ScrapeCreators', () => {
  it('maps posts and skips ones without text', () => {
    const posts = scli.posts.map((p) => mapScrapeCreatorsLinkedInPost(p)).filter(Boolean);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      externalId: 'urn:li:activity:7409990001112223334',
      authorHandle: 'priya-ramdas',
      authorName: 'Priya Ramdas',
      authorUrl: 'https://www.linkedin.com/in/priya-ramdas',
      authorAvatar: 'https://media.example.com/priya.jpg',
      postedAt: '2026-12-23T09:15:00.000Z',
      engagement: { likes: 14, replies: 6 },
    });
  });
  it('sends the key, asks for recent posts and always looks back a week', async () => {
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
    fetchMock.mockResolvedValue(jsonResponse(scli));
    const posts = await linkedInScrapeCreatorsAdapter.search({ query: 'looking for a web developer', since: new Date(Date.now() - 3 * 864e5), limit: 10 });
    expect(posts).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0];
    const u = new URL(url);
    expect(u.pathname).toBe('/v1/linkedin/search/posts');
    expect(u.searchParams.get('query')).toBe('looking for a web developer');
    expect(u.searchParams.get('date_posted')).toBe('last-week');
    expect(init.headers['x-api-key']).toBe('k');
    expect(linkedInScrapeCreatorsAdapter.minLookbackMs).toBe(7 * 24 * 3600 * 1000);
  });
  it('treats "no results" (404, free) as empty and counts only searches that cost a credit', async () => {
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
    fetchMock.mockImplementation(async () => jsonResponse({ success: false, message: 'No posts found' }, 404));
    const meter = { requests: 0 };
    const posts = await linkedInScrapeCreatorsAdapter.search({ query: 'looking for a logo designer', since, limit: 10, deep: true, meter });
    expect(posts).toEqual([]);
    expect(meter.requests).toBe(0);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => jsonResponse(scli));
    await linkedInScrapeCreatorsAdapter.search({ query: 'looking for a logo designer', since, limit: 10, meter });
    expect(meter.requests).toBe(1);
  });
});

describe('LinkedIn via Unipile', () => {
  it('maps posts', () => {
    const p = mapLinkedInPost(li.items[0]);
    expect(p).toMatchObject({ externalId: 'urn:li:activity:7272727272', authorUrl: 'https://www.linkedin.com/in/lena-fischer', postedAt: '2026-12-12T08:30:00.000Z' });
  });
  it('POSTs a posts search for the configured account', async () => {
    vi.stubEnv('UNIPILE_DSN', 'api9.unipile.com:13999');
    vi.stubEnv('UNIPILE_API_KEY', 'k');
    vi.stubEnv('UNIPILE_ACCOUNT_ID', 'acc_1');
    fetchMock.mockResolvedValue(jsonResponse(li));
    const posts = await linkedInUnipileAdapter.search({ query: 'crm', since: new Date(Date.now() - 3 * 864e5), limit: 10 });
    expect(posts).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('https://api9.unipile.com:13999/api/v1/linkedin/search?account_id=acc_1');
    expect(JSON.parse(init.body)).toMatchObject({ category: 'posts', keywords: 'crm', date_posted: 'past_week' });
  });
});

describe('provider selection', () => {
  it('uses demo adapters in demo mode', () => {
    vi.stubEnv('SIGNALREACH_DEMO_MODE', '1');
    expect(getAdapter('linkedin')?.provider).toBe('demo');
  });
  it('picks official Reddit over the reseller when both are configured', () => {
    vi.stubEnv('SIGNALREACH_DEMO_MODE', '');
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
    expect(getAdapter('reddit')?.provider).toBe('scrapecreators');
    vi.stubEnv('REDDIT_CLIENT_ID', 'id');
    vi.stubEnv('REDDIT_CLIENT_SECRET', 'secret');
    expect(getAdapter('reddit')?.provider).toBe('reddit-official');
  });
  it('turns LinkedIn on with the ScrapeCreators key, and prefers Unipile when it is set up', () => {
    vi.stubEnv('SIGNALREACH_DEMO_MODE', '');
    vi.stubEnv('UNIPILE_DSN', '');
    expect(getAdapter('linkedin')).toBeNull();
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
    expect(getAdapter('linkedin')?.provider).toBe('scrapecreators');
    vi.stubEnv('UNIPILE_DSN', 'api9.unipile.com:13999');
    vi.stubEnv('UNIPILE_API_KEY', 'k');
    vi.stubEnv('UNIPILE_ACCOUNT_ID', 'acc_1');
    expect(getAdapter('linkedin')?.provider).toBe('unipile');
  });
  it('turns X on with the ScrapeCreators key and always has HN', () => {
    vi.stubEnv('SIGNALREACH_DEMO_MODE', '');
    vi.stubEnv('SCRAPECREATORS_API_KEY', '');
    expect(getAdapter('twitter')).toBeNull();
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
    expect(getAdapter('twitter')?.provider).toBe('scrapecreators');
    expect(getAdapter('hackernews')?.provider).toBe('hn-algolia');
  });
  it('marks paid providers so scheduled scans can skip quiet searches', () => {
    vi.stubEnv('SIGNALREACH_DEMO_MODE', '');
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
    expect(getAdapter('reddit')?.cost).toBe(1);
    expect(getAdapter('twitter')?.cost).toBe(1);
    expect(getAdapter('linkedin')?.cost).toBe(1);
    expect(getAdapter('hackernews')?.cost ?? 0).toBe(0);
  });
});

describe('demo data', () => {
  it('is deterministic per day and contains the keyword', () => {
    const now = new Date('2026-12-16T12:00:00Z');
    const a = mockPostsFor('reddit', 'invoice software', since, now);
    const b = mockPostsFor('reddit', 'invoice software', since, now);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(3);
    for (const p of a) {
      expect(p.content).toContain('invoice software');
      expect(new Date(p.postedAt!).getTime()).toBeGreaterThanOrEqual(since.getTime());
    }
    const nextDay = mockPostsFor('reddit', 'invoice software', since, new Date('2026-12-17T12:00:00Z'));
    expect(nextDay[0].externalId).not.toBe(a[0].externalId);
  });
});

describe('provider fallback', () => {
  const params = (meter = { requests: 0 }) => ({ query: 'logo designer', since: new Date('2026-12-30T00:00:00Z'), limit: 25, meter });
  const post = (id: string): SourcePost => ({
    platform: 'twitter',
    externalId: id,
    url: `https://x.com/i/status/${id}`,
    title: null,
    content: 'Need a logo designer',
    authorHandle: null,
    authorName: null,
    authorUrl: null,
    authorAvatar: null,
    community: null,
    postedAt: '2026-12-31T00:00:00Z',
    engagement: {},
  });
  const adapters = (primaryError: () => Error | null) => {
    const primary = vi.fn(async () => {
      const err = primaryError();
      if (err) throw err;
      return [post('primary')];
    });
    const fallback = vi.fn(async () => [post('fallback')]);
    const adapter = withFallback(
      { platform: 'twitter', provider: 'socialdata', cost: 1, metered: true, search: primary } as SourceAdapter,
      { platform: 'twitter', provider: 'scrapecreators', cost: 1, search: fallback } as SourceAdapter,
    );
    return { adapter, primary, fallback };
  };

  it('uses the fallback while the primary is down, and stops asking the primary for the rest of the scan', async () => {
    for (const err of [new SourceError('socialdata responded 503', 'socialdata', 503), new SourceError('socialdata request failed: timeout', 'socialdata')]) {
      const { adapter, primary, fallback } = adapters(() => err);
      const meter = { requests: 0 };
      expect((await adapter.search(params(meter) as never)).map((p) => p.externalId)).toEqual(['fallback']);
      expect(meter.requests).toBe(1);
      await adapter.search(params() as never);
      expect(primary).toHaveBeenCalledTimes(1);
      expect(fallback).toHaveBeenCalledTimes(2);
    }
  });

  it('does not spend fallback credits when the primary is out of balance or refuses the key', async () => {
    for (const status of [401, 402, 403]) {
      const { adapter, primary, fallback } = adapters(() => new SourceError(`socialdata responded ${status}`, 'socialdata', status));
      await expect(adapter.search(params() as never)).rejects.toMatchObject({ status });
      // The rest of the scan fails straight away, without another request.
      await expect(adapter.search(params() as never)).rejects.toMatchObject({ status });
      expect(primary).toHaveBeenCalledTimes(1);
      expect(fallback).not.toHaveBeenCalled();
    }
  });

  it('does not retry a rejected search elsewhere, and keeps trying the primary', async () => {
    let fail = true;
    const { adapter, primary, fallback } = adapters(() => (fail ? new SourceError('socialdata responded 400', 'socialdata', 400) : null));
    await expect(adapter.search(params() as never)).rejects.toMatchObject({ status: 400 });
    fail = false;
    expect((await adapter.search(params() as never)).map((p) => p.externalId)).toEqual(['primary']);
    expect(primary).toHaveBeenCalledTimes(2);
    expect(fallback).not.toHaveBeenCalled();
  });
});
