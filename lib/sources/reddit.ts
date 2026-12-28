import { env } from '@/lib/env';
import { keywordTokens } from '@/lib/pipeline/matching';
import { fetchJson, num, str, toIso } from './http';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

/** Shape of a Reddit post (`t3` thing). Both the official API and most resellers return it. */
interface RedditPost {
  id?: string;
  name?: string;
  title?: string;
  selftext?: string;
  body?: string;
  author?: string;
  subreddit?: string;
  subreddit_name_prefixed?: string;
  permalink?: string;
  url?: string;
  created_utc?: number;
  created?: number;
  score?: number;
  ups?: number;
  num_comments?: number;
  over_18?: boolean;
  stickied?: boolean;
}

export function mapRedditPost(p: RedditPost): SourcePost | null {
  const id = str(p.id) ?? str(p.name)?.replace(/^t3_/, '') ?? null;
  const title = str(p.title);
  const body = str(p.selftext) ?? str(p.body);
  if (!id || (!title && !body)) return null;
  if (p.over_18 || p.stickied) return null;
  if (body === '[removed]' || body === '[deleted]') return null;
  const author = str(p.author);
  const sub = str(p.subreddit) ?? str(p.subreddit_name_prefixed)?.replace(/^r\//, '') ?? null;
  const permalink = str(p.permalink);
  return {
    platform: 'reddit',
    externalId: id,
    url: permalink ? `https://www.reddit.com${permalink.startsWith('/') ? '' : '/'}${permalink}` : str(p.url),
    title,
    content: body ?? title ?? '',
    authorHandle: author,
    authorName: author,
    authorUrl: author && author !== '[deleted]' ? `https://www.reddit.com/user/${author}` : null,
    authorAvatar: null,
    community: sub ? `r/${sub}` : null,
    postedAt: toIso(p.created_utc ?? p.created),
    engagement: { score: num(p.score ?? p.ups), replies: num(p.num_comments) },
  };
}

/**
 * Reddit search matches any of the words and ranks loosely, so "looking for a web developer"
 * returns posts that mention just one of them, which the keyword filter then throws away.
 * Requiring every meaningful word matches the filter's own rule (see keywordMatches), so each
 * paid search returns posts that can actually be used. Quoted phrases and explicit operators
 * are passed through untouched.
 */
export function redditSearchQuery(keyword: string): string {
  const k = keyword.trim();
  if (/["()]|\b(AND|OR|NOT)\b/.test(k)) return k;
  const words = keywordTokens(k);
  return words.length > 1 ? words.join(' AND ') : k;
}

function redditTimeWindow(since: Date): string {
  const hours = (Date.now() - since.getTime()) / 36e5;
  if (hours <= 1) return 'hour';
  if (hours <= 24) return 'day';
  if (hours <= 24 * 7) return 'week';
  return 'month';
}

/** Pulls an array of posts out of whatever envelope a reseller uses. */
export function extractRedditPosts(data: unknown): RedditPost[] {
  if (!data || typeof data !== 'object') return [];
  const d = data as Record<string, unknown>;
  const candidates = [d.posts, d.data, d.results, d.items, (d.data as Record<string, unknown> | undefined)?.children];
  for (const c of candidates) {
    if (Array.isArray(c)) {
      return c.map((item) => {
        const i = item as Record<string, unknown>;
        return (i && typeof i === 'object' && 'data' in i && i.kind ? i.data : i) as RedditPost;
      });
    }
  }
  return [];
}

// ─── Official Reddit Data API (use once Reddit approves commercial access) ──
let redditToken: { token: string; expires: number } | null = null;

async function getRedditToken(signal?: AbortSignal): Promise<string> {
  if (redditToken && redditToken.expires > Date.now()) return redditToken.token;
  const basic = Buffer.from(`${env.redditClientId()}:${env.redditClientSecret()}`).toString('base64');
  const data = await fetchJson<{ access_token: string; expires_in: number }>(
    'https://www.reddit.com/api/v1/access_token',
    {
      provider: 'reddit-official',
      method: 'POST',
      headers: {
        authorization: `Basic ${basic}`,
        'content-type': 'application/x-www-form-urlencoded',
        'user-agent': env.redditUserAgent(),
      },
      body: 'grant_type=client_credentials',
      signal,
      retries: 0,
    },
  );
  redditToken = { token: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 };
  return redditToken.token;
}

export const redditOfficialAdapter: SourceAdapter = {
  platform: 'reddit',
  provider: 'reddit-official',
  async search({ query, since, limit, signal }: SearchParams) {
    const token = await getRedditToken(signal);
    const params = new URLSearchParams({
      q: redditSearchQuery(query),
      sort: 'new',
      t: redditTimeWindow(since),
      limit: String(Math.min(limit, 100)),
      type: 'link',
      raw_json: '1',
    });
    const data = await fetchJson(`https://oauth.reddit.com/search?${params}`, {
      provider: 'reddit-official',
      headers: { authorization: `Bearer ${token}`, 'user-agent': env.redditUserAgent() },
      signal,
    });
    return extractRedditPosts(data).map(mapRedditPost).filter((p): p is SourcePost => p !== null);
  },
};

// ─── ScrapeCreators (interim provider while official access is pending) ────
export const redditScrapeCreatorsAdapter: SourceAdapter = {
  platform: 'reddit',
  provider: 'scrapecreators',
  async search({ query, since, limit, signal }: SearchParams) {
    const params = new URLSearchParams({ query: redditSearchQuery(query), sort: 'new', timeframe: redditTimeWindow(since) });
    const data = await fetchJson(`https://api.scrapecreators.com/v1/reddit/search?${params}`, {
      provider: 'scrapecreators',
      headers: { 'x-api-key': env.scrapeCreatorsKey()! },
      signal,
    });
    return extractRedditPosts(data)
      .map(mapRedditPost)
      .filter((p): p is SourcePost => p !== null)
      .slice(0, limit);
  },
};
