import { env } from '@/lib/env';
import { fetchJson, num, str, toIso } from './http';
import { paidGet } from './paid';
import { bareName, quote, requestPhrases } from './queries';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// LinkedIn has no public post-search API. Two providers are supported:
//
// - ScrapeCreators (default, pay per search): finds public posts through Google's index, then
//   reads the public post page. 1 credit per search, no LinkedIn account needed. Posts appear
//   once Google has indexed them, which can take a day or two, so searches look back a week.
// - Unipile (optional, ~€49/month): searches LinkedIn directly through a LinkedIn account you
//   connect in Unipile (UNIPILE_ACCOUNT_ID). More complete and immediate, but LinkedIn
//   rate-limits accounts that search heavily, so keep volumes modest.
//
// When both are configured, Unipile wins (see lib/sources/index.ts).

// ─── ScrapeCreators ─────────────────────────────────────────────────────────
// Docs: https://docs.scrapecreators.com/v1/linkedin/search/posts

/** Shape of one post in ScrapeCreators' /v1/linkedin/search/posts response. */
export interface ScrapeCreatorsLinkedInPost {
  activityUrn?: string;
  contentUrn?: string;
  url?: string;
  datePublished?: string;
  description?: string;
  author?: { name?: string; url?: string; image?: unknown; followers?: number };
  likeCount?: number;
  commentCount?: number;
}

export function mapScrapeCreatorsLinkedInPost(p: ScrapeCreatorsLinkedInPost): SourcePost | null {
  const id = str(p.activityUrn) ?? str(p.contentUrn) ?? str(p.url);
  const text = str(p.description);
  if (!id || !text) return null;
  const authorUrl = str(p.author?.url);
  return {
    platform: 'linkedin',
    externalId: id,
    url: str(p.url) ?? `https://www.linkedin.com/feed/update/${id}`,
    title: null,
    content: text,
    authorHandle: authorUrl?.match(/linkedin\.com\/(?:in|company)\/([^/?#]+)/)?.[1] ?? null,
    authorName: str(p.author?.name),
    authorUrl,
    authorAvatar: typeof p.author?.image === 'string' ? str(p.author.image) : null,
    community: null,
    postedAt: toIso(p.datePublished),
    engagement: { likes: num(p.likeCount), replies: num(p.commentCount) },
  };
}

/**
 * The search's date filter for a window starting at `since`. An hour of slack keeps a window
 * set to exactly a week (later scans) from tipping over into "last month" by a few milliseconds.
 */
export function scrapeCreatorsDateWindow(since: Date, now = Date.now()): 'last-day' | 'last-week' | 'last-month' {
  const hours = (now - since.getTime()) / 36e5 - 1;
  if (hours <= 24) return 'last-day';
  if (hours <= 24 * 7) return 'last-week';
  return 'last-month';
}

/**
 * LinkedIn search here goes through a web search engine, which returns about 10 posts and
 * ignores OR, so each search is one exact phrase a buyer would write ("looking for a product
 * designer"). Searches rotate through the keyword's phrases, so repeated scans cover them all.
 * A keyword without plan terms is searched as typed.
 */
export function linkedInQueries(p: Pick<SearchParams, 'query' | 'terms' | 'competitors' | 'persona' | 'round'>, count = 1): string[] {
  if (!p.terms?.length && !p.competitors?.length) return [p.query.trim()];
  // Exact phrases about software find almost nothing on LinkedIn; plain words find discussion.
  const phrases =
    p.persona === 'saas'
      ? [...(p.competitors ?? []).map((c) => `${bareName(c)} alternative`), ...(p.terms ?? []).map((t) => `${t} recommendations`)]
      : requestPhrases(p).map(quote);
  if (phrases.length === 0) return [p.query.trim()];
  const start = (p.round ?? 0) * count;
  return Array.from({ length: Math.min(count, phrases.length) }, (_, i) => phrases[(start + i) % phrases.length]);
}

export const linkedInScrapeCreatorsAdapter: SourceAdapter = {
  platform: 'linkedin',
  provider: 'scrapecreators',
  cost: 1,
  // Google indexes LinkedIn posts late, so always look back a week. Posts already stored are
  // skipped before scoring, so the overlap costs nothing beyond the search itself.
  minLookbackMs: 7 * 24 * 3600 * 1000,
  metered: true,
  requests: ({ deep }) => (deep ? 2 : 1),
  async search(p: SearchParams) {
    const phrases = linkedInQueries(p, p.deep ? 2 : 1);
    const results = await Promise.all(
      phrases.map(async (query) => {
        const params = new URLSearchParams({ query, date_posted: scrapeCreatorsDateWindow(p.since) });
        const { data } = await paidGet<{ posts?: ScrapeCreatorsLinkedInPost[] }>(
          {
            provider: 'scrapecreators',
            url: `https://api.scrapecreators.com/v1/linkedin/search/posts?${params}`,
            headers: { 'x-api-key': env.scrapeCreatorsKey()! },
            // Posts reach Google's index late, so a few hours' reuse loses nothing.
            ttlSeconds: 3 * 3600,
            // A search with no results comes back as 404 (and costs nothing).
            emptyStatus: 404,
          },
          p,
        );
        if (!data) return [];
        return (data.posts ?? []).map(mapScrapeCreatorsLinkedInPost).filter((x): x is SourcePost => x !== null);
      }),
    );
    return results.flat().slice(0, p.limit * phrases.length);
  },
};

// ─── Unipile ────────────────────────────────────────────────────────────────
// Docs: https://developer.unipile.com — "Search" endpoint, category "posts".

interface UnipilePost {
  id?: string;
  social_id?: string;
  share_url?: string;
  text?: string;
  date?: string;
  parsed_datetime?: string;
  reaction_counter?: number;
  comment_counter?: number;
  repost_counter?: number;
  author?: {
    name?: string;
    public_identifier?: string;
    headline?: string;
    profile_picture_url?: string;
    is_company?: boolean;
  };
}

export function mapLinkedInPost(p: UnipilePost): SourcePost | null {
  const id = str(p.social_id) ?? str(p.id);
  const text = str(p.text);
  if (!id || !text) return null;
  const ident = str(p.author?.public_identifier);
  return {
    platform: 'linkedin',
    externalId: id,
    url: str(p.share_url) ?? `https://www.linkedin.com/feed/update/${id}`,
    title: null,
    content: text,
    authorHandle: ident,
    authorName: str(p.author?.name),
    authorUrl: ident
      ? `https://www.linkedin.com/${p.author?.is_company ? 'company' : 'in'}/${ident}`
      : null,
    authorAvatar: str(p.author?.profile_picture_url),
    community: str(p.author?.headline),
    postedAt: toIso(p.parsed_datetime ?? p.date),
    engagement: { likes: num(p.reaction_counter), replies: num(p.comment_counter), reposts: num(p.repost_counter) },
  };
}

function datePosted(since: Date): 'past_day' | 'past_week' | 'past_month' {
  const hours = (Date.now() - since.getTime()) / 36e5;
  if (hours <= 24) return 'past_day';
  if (hours <= 24 * 7) return 'past_week';
  return 'past_month';
}

export const linkedInUnipileAdapter: SourceAdapter = {
  platform: 'linkedin',
  provider: 'unipile',
  // Unipile is a flat monthly fee, but LinkedIn rate-limits accounts that search a lot.
  cost: 1,
  async search({ query, since, limit, signal }: SearchParams) {
    const dsn = env.unipileDsn()!.replace(/^https?:\/\//, '');
    const url = `https://${dsn}/api/v1/linkedin/search?account_id=${encodeURIComponent(env.unipileAccountId()!)}&limit=${Math.min(limit, 50)}`;
    const data = await fetchJson<{ items?: UnipilePost[] }>(url, {
      provider: 'unipile',
      method: 'POST',
      headers: { 'X-API-KEY': env.unipileApiKey()!, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        api: 'classic',
        category: 'posts',
        keywords: query,
        sort_by: 'date',
        date_posted: datePosted(since),
      }),
      signal,
    });
    return (data.items ?? []).map(mapLinkedInPost).filter((p): p is SourcePost => p !== null);
  },
};
