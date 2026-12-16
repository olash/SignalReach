import { env } from '@/lib/env';
import { fetchJson, num, str, toIso } from './http';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// TwitterAPI.io advanced search. Docs: https://docs.twitterapi.io
// ~$0.15 per 1,000 tweets vs ~$5 per 1,000 on X's own pay-per-use API.
const BASE = 'https://api.twitterapi.io/twitter/tweet/advanced_search';

interface Tweet {
  id?: string;
  url?: string;
  text?: string;
  createdAt?: string;
  lang?: string;
  likeCount?: number;
  replyCount?: number;
  retweetCount?: number;
  isReply?: boolean;
  author?: { userName?: string; name?: string; profilePicture?: string; url?: string };
}

/** X advanced-search `since:` wants YYYY-MM-DD_HH:MM:SS_UTC. */
export function xSinceOperator(since: Date): string {
  const iso = since.toISOString(); // 2026-12-16T02:03:04.000Z
  return `since:${iso.slice(0, 10)}_${iso.slice(11, 19)}_UTC`;
}

export function buildTwitterQuery(query: string, since: Date): string {
  const q = query.includes(' ') && !query.includes('"') ? `"${query}"` : query;
  return `${q} ${xSinceOperator(since)} -filter:retweets`;
}

export function mapTweet(t: Tweet): SourcePost | null {
  const id = str(t.id);
  const text = str(t.text);
  if (!id || !text) return null;
  const handle = str(t.author?.userName);
  return {
    platform: 'twitter',
    externalId: id,
    url: str(t.url) ?? (handle ? `https://x.com/${handle}/status/${id}` : `https://x.com/i/status/${id}`),
    title: null,
    content: text,
    authorHandle: handle,
    authorName: str(t.author?.name) ?? handle,
    authorUrl: handle ? `https://x.com/${handle}` : null,
    authorAvatar: str(t.author?.profilePicture),
    community: null,
    postedAt: toIso(t.createdAt),
    engagement: { likes: num(t.likeCount), replies: num(t.replyCount), reposts: num(t.retweetCount) },
  };
}

export const twitterApiIoAdapter: SourceAdapter = {
  platform: 'twitter',
  provider: 'twitterapi.io',
  async search({ query, since, limit, signal }: SearchParams) {
    const key = env.twitterApiIoKey()!;
    const out: SourcePost[] = [];
    let cursor = '';
    // Each page is ~20 tweets; stop at the limit or after 3 pages to cap cost.
    for (let page = 0; page < 3 && out.length < limit; page++) {
      const params = new URLSearchParams({ query: buildTwitterQuery(query, since), queryType: 'Latest' });
      if (cursor) params.set('cursor', cursor);
      const data = await fetchJson<{ tweets?: Tweet[]; has_next_page?: boolean; next_cursor?: string }>(
        `${BASE}?${params}`,
        { provider: 'twitterapi.io', headers: { 'X-API-Key': key }, signal },
      );
      for (const t of data.tweets ?? []) {
        const mapped = mapTweet(t);
        if (mapped) out.push(mapped);
      }
      if (!data.has_next_page || !data.next_cursor) break;
      cursor = data.next_cursor;
    }
    return out.slice(0, limit);
  },
};
