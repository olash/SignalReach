import { env } from '@/lib/env';
import { parseKeyword } from '@/lib/pipeline/matching';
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

// Words buyers put in a post title. Reddit's search matches word forms, so "recommend" also
// finds "recommendations".
const TITLE_ASKS = ['need', 'needed', 'looking', 'seeking', 'recommend', 'recommendations', 'hiring', 'hire', 'anyone', 'advice', 'help', 'alternative', 'alternatives', 'suggestions', 'switching', 'frustrated'];
// Title phrases that mark a seller. Searching without them costs nothing and frees result slots.
const TITLE_SELLS = ['"for hire"', 'offering', '"hire me"'];
// Spellings that mean the same thing (the keyword filter treats them as equal too).
const TITLE_VARIANTS: Record<string, string[]> = { website: ['website', 'web'], web: ['web', 'website'], developer: ['developer', 'dev'], dev: ['dev', 'developer'] };

/**
 * Builds the Reddit search for a keyword. A plain search matches the words anywhere in long
 * posts and returns the newest 25, which in testing were almost never requests. This one asks
 * for the keyword's subject in the title, a request word in the title ("need", "looking",
 * "recommendations"...), and no seller phrases, so each paid search returns posts that ask for
 * something. Quoted phrases and explicit operators are passed through untouched.
 */
export function redditSearchQuery(keyword: string, exclude: readonly string[] = []): string {
  const k = keyword.trim();
  if (/["()]|\b(AND|OR|NOT)\b/.test(k)) return k;
  const { subject } = parseKeyword(k);
  if (subject.length === 0) return k;
  const subjectPart = subject
    .map((w) => {
      const forms = TITLE_VARIANTS[w] ?? [w];
      return forms.length > 1 ? `(${forms.map((f) => `title:${f}`).join(' OR ')})` : `title:${w}`;
    })
    .join(' AND ');
  let q = `${subjectPart} AND (${TITLE_ASKS.map((w) => `title:${w}`).join(' OR ')}) ${TITLE_SELLS.map((w) => `NOT title:${w}`).join(' ')}`;
  for (const ex of exclude.slice(0, 5)) {
    const phrase = ex.replace(/"/g, '').trim();
    if (!phrase) continue;
    // Reddit rejects very long queries.
    if (q.length + phrase.length + 7 > 500) break;
    q += ` NOT "${phrase}"`;
  }
  return q;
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
  cost: 1,
  async search({ query, since, limit, exclude, signal }: SearchParams) {
    const token = await getRedditToken(signal);
    const params = new URLSearchParams({
      q: redditSearchQuery(query, exclude),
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
  cost: 1,
  async search({ query, since, limit, exclude, signal }: SearchParams) {
    const params = new URLSearchParams({ query: redditSearchQuery(query, exclude), sort: 'new', timeframe: redditTimeWindow(since) });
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
