import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compareYield } from '@/lib/pipeline/scan';
import { withFallback } from '@/lib/sources';
import { cacheKey, paidGet } from '@/lib/sources/paid';
import { redditScrapeCreatorsAdapter } from '@/lib/sources/reddit';
import { SourceError, SpendCapError, type ProviderServices, type SourceAdapter, type SourcePost } from '@/lib/sources/types';

// The credit savers: the shared cache, daily spend caps, paying for a next page only when the
// last one had something, and spending a short allowance where leads come from.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** In-memory services that record what happened. */
function fakeServices(opts: { cap?: number } = {}) {
  const store = new Map<string, unknown>();
  const spent = new Map<string, number>();
  const hits: string[] = [];
  const services: ProviderServices = {
    cache: {
      get: async (k) => store.get(k) ?? null,
      put: async (k, _p, body) => void store.set(k, body),
    },
    spend: {
      take: async (provider, n) => {
        const next = (spent.get(provider) ?? 0) + n;
        if (opts.cap !== undefined && next > opts.cap) throw new SpendCapError(provider);
        spent.set(provider, next);
      },
      give: async (provider, n) => void spent.set(provider, (spent.get(provider) ?? 0) - n),
    },
    onCacheHit: (provider) => void hits.push(provider),
  };
  return { services, store, spent, hits };
}

const req = { provider: 'scrapecreators', url: 'https://api.example.com/search?q=crm', headers: { 'x-api-key': 'secret-key' }, ttlSeconds: 1800 };

describe('paid requests', () => {
  it('reuses a cached response for free: no request, no credit, no allowance', async () => {
    const { services, spent, hits } = fakeServices();
    fetchMock.mockResolvedValueOnce(json({ posts: [1] }));
    const first = { requests: 0 };
    expect(await paidGet(req, { services, meter: first })).toEqual({ data: { posts: [1] }, cached: false });
    expect(first.requests).toBe(1);
    const second = { requests: 0 };
    expect(await paidGet(req, { services, meter: second })).toEqual({ data: { posts: [1] }, cached: true });
    expect(second.requests).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(spent.get('scrapecreators')).toBe(1);
    expect(hits).toEqual(['scrapecreators']);
  });

  it('never puts the API key in the cache key', () => {
    expect(cacheKey('scrapecreators', req.url)).toBe(cacheKey('scrapecreators', req.url));
    expect(cacheKey('scrapecreators', req.url)).not.toContain('secret');
    expect(cacheKey('socialdata', req.url)).not.toBe(cacheKey('scrapecreators', req.url));
  });

  it('stops at the daily cap before any request goes out', async () => {
    const { services } = fakeServices({ cap: 1 });
    fetchMock.mockResolvedValue(json({ posts: [] }));
    await paidGet(req, { services });
    await expect(paidGet({ ...req, url: `${req.url}&page=2` }, { services })).rejects.toBeInstanceOf(SpendCapError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives the credit back when a request fails uncharged, and caches free "no results" answers', async () => {
    const { services, spent, store } = fakeServices();
    fetchMock.mockResolvedValue(json({ error: 'down' }, 503));
    await expect(paidGet(req, { services, meter: { requests: 0 } })).rejects.toBeInstanceOf(SourceError);
    expect(spent.get('scrapecreators')).toBe(0);
    expect(store.size).toBe(0);

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(json({ error: 'no results' }, 404));
    const meter = { requests: 0 };
    expect(await paidGet({ ...req, emptyStatus: 404 }, { services, meter })).toEqual({ data: null, cached: false });
    expect(meter.requests).toBe(0);
    expect(spent.get('scrapecreators')).toBe(0);
    expect(await paidGet({ ...req, emptyStatus: 404 }, { services, meter })).toEqual({ data: null, cached: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a capped main provider is never replaced by the backup', async () => {
    const primary: SourceAdapter = { platform: 'twitter', provider: 'socialdata', search: vi.fn(async () => Promise.reject(new SpendCapError('socialdata'))) };
    const backup: SourceAdapter = { platform: 'twitter', provider: 'scrapecreators', search: vi.fn(async () => []) };
    const adapter = withFallback(primary, backup);
    await expect(adapter.search({ query: 'crm', since: new Date(), limit: 10 })).rejects.toBeInstanceOf(SpendCapError);
    expect(backup.search).not.toHaveBeenCalled();
  });
});

describe('earning the next page', () => {
  const page = (start: number, after: string | null) => ({
    posts: Array.from({ length: 25 }, (_, i) => ({
      id: `p${start + i}`,
      title: `Looking for a CRM ${start + i}`,
      selftext: 'Any recommendations?',
      subreddit: 'SaaS',
      author: `u${start + i}`,
      created_utc: Math.floor(Date.now() / 1000) - 60 * (start + i),
      permalink: `/r/SaaS/comments/p${start + i}/x/`,
    })),
    after,
  });

  it('pays for page 2 only when page 1 had a possible lead', async () => {
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'k');
    const since = new Date(Date.now() - 7 * 86_400_000);
    fetchMock.mockImplementation(async (url: string) => json(new URL(url).searchParams.get('after') ? page(25, null) : page(0, 't3_next')));

    const noisy = { requests: 0 };
    await redditScrapeCreatorsAdapter.search({ query: 'crm', since, limit: 25, meter: noisy, worthMore: () => false });
    expect(noisy.requests).toBe(1); // the first page only

    fetchMock.mockClear();
    const promising = { requests: 0 };
    const posts = await redditScrapeCreatorsAdapter.search({ query: 'crm', since, limit: 25, meter: promising, worthMore: (p: SourcePost[]) => p.length > 0 });
    expect(promising.requests).toBe(2);
    expect(posts.length).toBe(50);
  });
});

describe('spending a short allowance', () => {
  const st = (searches: number, useful: number, credits_used: number, empty_streak = 0) => ({ searches, useful, credits_used, empty_streak });
  it('tries new searches first, then the most leads per credit', () => {
    const rows = { fresh: undefined, great: st(10, 8, 20), poor: st(10, 1, 20), empty: st(10, 0, 20, 4), emptyRecent: st(10, 0, 20, 1) };
    const order = Object.entries(rows)
      .sort(([, a], [, b]) => compareYield(a, b))
      .map(([name]) => name);
    expect(order).toEqual(['fresh', 'great', 'poor', 'emptyRecent', 'empty']);
    expect(compareYield(undefined, undefined)).toBe(0);
  });
});
