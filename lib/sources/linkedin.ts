import { env } from '@/lib/env';
import { fetchJson, num, str, toIso } from './http';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// LinkedIn has no public post-search API. This beta adapter uses Unipile, which searches through
// a LinkedIn account connected to your Unipile workspace (UNIPILE_ACCOUNT_ID).
// Docs: https://developer.unipile.com — "Search" endpoint, category "posts".
// Keep volumes modest: LinkedIn rate-limits accounts that search heavily.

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
