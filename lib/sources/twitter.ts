import { env } from '@/lib/env';
import { fetchJson, num, str, toIso } from './http';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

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
  async search({ query, limit, exclude, signal }: SearchParams) {
    const params = new URLSearchParams({ query: xSearchQuery(query, exclude) });
    const data = await fetchJson<{ posts?: ScrapeCreatorsTweet[] }>(
      `https://api.scrapecreators.com/v1/twitter/search/posts?${params}`,
      { provider: 'scrapecreators', headers: { 'x-api-key': env.scrapeCreatorsKey()! }, signal },
    );
    return (data.posts ?? [])
      .map(mapScrapeCreatorsTweet)
      .filter((p): p is SourcePost => p !== null)
      .slice(0, limit);
  },
};
