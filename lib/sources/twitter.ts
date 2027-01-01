import { env } from '@/lib/env';
import { num, str, toIso } from './http';
import { paidGet } from './paid';
import { PRODUCT_INTENTS, isSingleWord, joinWithin, productSubjects, quote, requestPhrases, searchTerms } from './queries';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// ─── SocialData (main provider) ─────────────────────────────────────────────
// Docs: https://docs.socialdata.tools/reference/get-search-results/
// X's own search, newest first ("Latest"), about 20 posts a page. Billed per post returned.

interface SocialDataUser {
  screen_name?: string;
  name?: string;
  profile_image_url_https?: string;
}

/** One post in SocialData's /twitter/search response. */
export interface SocialDataTweet {
  id_str?: string;
  full_text?: string;
  text?: string;
  tweet_created_at?: string;
  user?: SocialDataUser;
  entities?: { urls?: XUrlEntity[]; media?: XUrlEntity[] };
  retweeted_status?: unknown;
  favorite_count?: number;
  reply_count?: number;
  retweet_count?: number;
}

export function mapSocialDataTweet(t: SocialDataTweet): SourcePost | null {
  const id = str(t.id_str);
  if (!id || t.retweeted_status) return null;
  let text = str(t.full_text) ?? str(t.text);
  if (!text) return null;
  for (const m of t.entities?.media ?? []) if (m.url) text = text.replaceAll(m.url, '');
  const links = t.entities?.urls ?? [];
  for (const u of links) if (u.url && u.expanded_url) text = text.replaceAll(u.url, u.expanded_url);
  text = text.trim();
  if (!text) return null;
  const handle = str(t.user?.screen_name);
  return {
    platform: 'twitter',
    externalId: id,
    url: handle ? `https://x.com/${handle}/status/${id}` : `https://x.com/i/status/${id}`,
    title: null,
    content: text,
    authorHandle: handle,
    authorName: str(t.user?.name) ?? handle,
    authorUrl: handle ? `https://x.com/${handle}` : null,
    authorAvatar: str(t.user?.profile_image_url_https),
    community: null,
    postedAt: toIso(t.tweet_created_at),
    engagement: { likes: num(t.favorite_count), replies: num(t.reply_count), reposts: num(t.retweet_count) },
    hasLink: links.length > 0,
  };
}

/** X rejects queries much longer than this. */
const X_QUERY_MAX = 500;

/** What every X search ends with: no reposts or replies (almost all replies are sellers answering someone), English, the window, and the workspace's exclude phrases. */
function xTail(p: Pick<SearchParams, 'since' | 'exclude'>): string {
  let tail = ` -filter:retweets -filter:replies lang:en since:${p.since.toISOString().slice(0, 10)}`;
  for (const ex of (p.exclude ?? []).slice(0, 4)) {
    const phrase = ex.replace(/"/g, '').trim();
    if (phrase && tail.length + phrase.length < 120) tail += ` -${quote(phrase)}`;
  }
  return tail;
}

/**
 * One X search for a keyword: the exact phrases buyers open with ("looking for a ux designer",
 * "need a ux designer", "alternative to Otter"), joined with OR, newest first.
 */
export function xLatestQuery(p: Pick<SearchParams, 'query' | 'terms' | 'competitors' | 'persona' | 'since' | 'exclude'>): string {
  const tail = xTail(p);
  // Software buyers rarely open with a set phrase ("what do you all use for meeting notes?"), so
  // their search pairs the product category or a competitor with words about choosing tools.
  if (p.persona === 'saas') {
    const intents = `(${PRODUCT_INTENTS.join(' OR ')})`;
    return `(${joinWithin(productSubjects(p), X_QUERY_MAX - tail.length - intents.length - 4)}) ${intents}${tail}`;
  }
  // Competitor phrases are the strongest signal, so they go first; then every term gets its best
  // openings before any term gets its weaker ones.
  return `(${joinWithin(requestPhrases(p).map(quote), X_QUERY_MAX - tail.length - 2)})${tail}`;
}

/** Words that ask, wherever they sit: "can anyone recommend a good logo designer?", "looking for logo designer". */
const WIDE_ASKS = ['need', 'needed', 'looking', 'hire', 'hiring', 'recommend', 'recommendations', '"anyone know"', '"who can"', '"can someone"'];
/** Job ads use the same words. */
const JOB_AD_PHRASES = ['"is hiring"', '"we\'re hiring"', '"we are hiring"', '"apply now"', '"apply here"', '"job alert"'];

/**
 * The wide X search for a service business: the terms anywhere in the post with any asking word
 * anywhere, so requests worded in ways no fixed phrase covers are found too. Software keeps its
 * category search, which is already this loose.
 */
export function xWideQuery(p: Pick<SearchParams, 'query' | 'terms' | 'persona' | 'since' | 'exclude'>): string | null {
  if (p.persona === 'saas') return null;
  const tail = `${xTail(p)} ${JOB_AD_PHRASES.map((x) => `-${x}`).join(' ')}`;
  const asks = `(${WIDE_ASKS.join(' OR ')})`;
  const subjects = joinWithin(searchTerms(p).map((t) => (isSingleWord(t) ? t : quote(t))), X_QUERY_MAX - tail.length - asks.length - 4);
  return subjects ? `(${subjects}) ${asks}${tail}` : null;
}

/** Most pages one X query reads: results are newest first, so later pages are only reached on busy topics. */
const X_MAX_PAGES = 3;

export const xSocialDataAdapter: SourceAdapter = {
  platform: 'twitter',
  provider: 'socialdata',
  cost: 1,
  metered: true,
  // The exact-phrase query, plus the wide one for service businesses, up to 3 pages each.
  requests: ({ persona }) => (persona === 'saas' ? 1 : 2) * X_MAX_PAGES,
  async search(p: SearchParams) {
    // Pages already read were paid for, so a later page failing keeps them rather than
    // failing the search (and sending it to the fallback provider).
    const readPages = async (query: string) => {
      const posts: SourcePost[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < X_MAX_PAGES; page++) {
        const params = new URLSearchParams({ query, type: 'Latest' });
        if (cursor) params.set('cursor', cursor);
        let data: { tweets?: SocialDataTweet[]; next_cursor?: string | null } | null;
        try {
          ({ data } = await paidGet<{ tweets?: SocialDataTweet[]; next_cursor?: string | null }>(
            {
              provider: 'socialdata',
              url: `https://api.socialdata.tools/twitter/search?${params}`,
              headers: { authorization: `Bearer ${env.socialDataKey()}`, accept: 'application/json' },
              ttlSeconds: 30 * 60,
            },
            p,
          ));
        } catch (err) {
          if (page === 0) throw err;
          console.warn(`[sources] socialdata page ${page + 1} failed (${(err as Error).message}); keeping ${posts.length} posts`);
          break;
        }
        const batch = (data?.tweets ?? []).map(mapSocialDataTweet).filter((x): x is SourcePost => x !== null);
        posts.push(...batch);
        cursor = data?.next_cursor ?? undefined;
        const oldest = batch.at(-1)?.postedAt;
        if (!cursor || batch.length === 0 || (oldest && new Date(oldest) < p.since)) break;
        // Only pay for the next page when this one had something worth reading.
        if (p.worthMore && !p.worthMore(batch)) break;
      }
      return posts;
    };
    const queries = [xLatestQuery(p), xWideQuery(p)].filter((q): q is string => q !== null);
    const results = await Promise.allSettled(queries.map(readPages));
    const read = results.filter((r): r is PromiseFulfilledResult<SourcePost[]> => r.status === 'fulfilled');
    // Only a search where every query failed outright counts as failed.
    if (!read.length) throw (results[0] as PromiseRejectedResult).reason;
    const seen = new Set<string>();
    return read.flatMap((r) => r.value).filter((post) => !seen.has(post.externalId) && (seen.add(post.externalId), true));
  },
};

// ─── ScrapeCreators (fallback) ──────────────────────────────────────────────

// X (Twitter) through ScrapeCreators. 1 credit per search.
// Docs: https://docs.scrapecreators.com/v1/twitter/search/posts
//
// Limits, found by testing: results come back in X's "Top" order (about 10 a search), mixing
// posts from this week with posts from years ago, and there is no option to sort by newest.
// Adding "since:" leaves almost nothing, so the search stays wide and old posts are dropped
// here by date. Searches that keep finding nothing new are skipped by the scan's back-off.

interface XUser {
  core?: { screen_name?: string; name?: string };
  legacy?: { screen_name?: string; name?: string; profile_image_url_https?: string };
  avatar?: { image_url?: string };
}

interface XUrlEntity {
  url?: string;
  expanded_url?: string;
}

/** One post in ScrapeCreators' /v1/twitter/search/posts response (X's own GraphQL shape). */
export interface ScrapeCreatorsTweet {
  rest_id?: string;
  url?: string;
  core?: { user_results?: { result?: XUser } };
  legacy?: {
    id_str?: string;
    full_text?: string;
    created_at?: string;
    favorite_count?: number;
    reply_count?: number;
    retweet_count?: number;
    quote_count?: number;
    entities?: { urls?: XUrlEntity[]; media?: XUrlEntity[] };
    retweeted_status_result?: unknown;
  };
  /** Posts longer than 280 characters carry their full text here. */
  note_tweet?: { note_tweet_results?: { result?: { text?: string } } };
}

export function mapScrapeCreatorsTweet(t: ScrapeCreatorsTweet): SourcePost | null {
  const l = t.legacy;
  const id = str(l?.id_str) ?? str(t.rest_id);
  if (!id || !l || l.retweeted_status_result) return null;
  let text = str(t.note_tweet?.note_tweet_results?.result?.text) ?? str(l.full_text);
  if (!text) return null;
  // Media links are just the attached picture; other short links become their real address.
  for (const m of l.entities?.media ?? []) if (m.url) text = text.replaceAll(m.url, '');
  const links = l.entities?.urls ?? [];
  for (const u of links) if (u.url && u.expanded_url) text = text.replaceAll(u.url, u.expanded_url);
  text = text.trim();
  if (!text) return null;
  const user = t.core?.user_results?.result;
  const handle = str(user?.core?.screen_name) ?? str(user?.legacy?.screen_name);
  return {
    platform: 'twitter',
    externalId: id,
    url: handle ? `https://x.com/${handle}/status/${id}` : (str(t.url) ?? `https://x.com/i/status/${id}`),
    title: null,
    content: text,
    authorHandle: handle,
    authorName: str(user?.core?.name) ?? str(user?.legacy?.name) ?? handle,
    authorUrl: handle ? `https://x.com/${handle}` : null,
    authorAvatar: str(user?.avatar?.image_url) ?? str(user?.legacy?.profile_image_url_https),
    community: null,
    postedAt: toIso(l.created_at),
    engagement: { likes: num(l.favorite_count), replies: num(l.reply_count), reposts: num(l.retweet_count) },
    hasLink: links.length > 0,
  };
}

/** The keyword as typed, without reposts, and without the workspace's exclude phrases. */
export function xSearchQuery(keyword: string, exclude: readonly string[] = []): string {
  let q = `${keyword.trim()} -filter:retweets`;
  for (const ex of exclude.slice(0, 5)) {
    const phrase = ex.replace(/"/g, '').trim();
    if (phrase) q += ` -"${phrase}"`;
  }
  return q;
}

export const xScrapeCreatorsAdapter: SourceAdapter = {
  platform: 'twitter',
  provider: 'scrapecreators',
  cost: 1,
  // Results are ranked, not newest first, so a post from a few days ago can appear for the first
  // time in today's search. Look back a week; posts already stored are skipped before scoring.
  minLookbackMs: 7 * 24 * 3600 * 1000,
  metered: true,
  async search(p: SearchParams) {
    const params = new URLSearchParams({ query: xSearchQuery(p.query, p.exclude) });
    const { data } = await paidGet<{ posts?: ScrapeCreatorsTweet[] }>(
      {
        provider: 'scrapecreators',
        url: `https://api.scrapecreators.com/v1/twitter/search/posts?${params}`,
        headers: { 'x-api-key': env.scrapeCreatorsKey()! },
        ttlSeconds: 30 * 60,
      },
      p,
    );
    const limit = p.limit;
    return (data?.posts ?? [])
      .map(mapScrapeCreatorsTweet)
      .filter((p): p is SourcePost => p !== null)
      .slice(0, limit);
  },
};
