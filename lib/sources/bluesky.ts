import { env } from '@/lib/env';
import { mapWithConcurrency } from '@/lib/utils';
import { fetchJson, num, str, toIso } from './http';
import { askPhrases, bareName, hasDomain, isSingleWord, quote, searchTerms } from './queries';
import { SourceError, type SearchParams, type SourceAdapter, type SourcePost } from './types';

// Bluesky's search endpoint requires an authenticated session (unauthenticated requests to the
// public AppView now get 403). We log in with an app password from Settings → App passwords.

interface BskyPost {
  uri: string;
  author?: { handle?: string; displayName?: string; avatar?: string };
  record?: { text?: string; createdAt?: string; facets?: { features?: { $type?: string }[] }[] };
  embed?: { $type?: string };
  likeCount?: number;
  replyCount?: number;
  repostCount?: number;
  indexedAt?: string;
}

let session: { token: string; expires: number } | null = null;

async function getToken(signal?: AbortSignal): Promise<string> {
  if (session && session.expires > Date.now()) return session.token;
  const identifier = env.blueskyIdentifier();
  const password = env.blueskyAppPassword();
  if (!identifier || !password) throw new SourceError('Bluesky credentials are not configured', 'bluesky');
  const data = await fetchJson<{ accessJwt: string }>(`${env.blueskyService()}/xrpc/com.atproto.server.createSession`, {
    provider: 'bluesky',
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
    signal,
    retries: 0,
  });
  // Access tokens last ~2h; refresh well before that.
  session = { token: data.accessJwt, expires: Date.now() + 60 * 60 * 1000 };
  return session.token;
}

export function mapBskyPost(p: BskyPost): SourcePost | null {
  const text = str(p.record?.text);
  if (!text) return null;
  const handle = str(p.author?.handle);
  const rkey = p.uri.split('/').pop();
  return {
    platform: 'bluesky',
    externalId: p.uri,
    url: handle && rkey ? `https://bsky.app/profile/${handle}/post/${rkey}` : null,
    title: null,
    content: text,
    authorHandle: handle,
    authorName: str(p.author?.displayName) ?? handle,
    authorUrl: handle ? `https://bsky.app/profile/${handle}` : null,
    authorAvatar: str(p.author?.avatar),
    community: null,
    postedAt: toIso(p.record?.createdAt ?? p.indexedAt),
    engagement: { likes: num(p.likeCount), replies: num(p.replyCount), reposts: num(p.repostCount) },
    hasLink:
      (p.record?.facets ?? []).some((f) => (f.features ?? []).some((x) => x.$type === 'app.bsky.richtext.facet#link')) ||
      /external/.test(p.embed?.$type ?? ''),
  };
}

/**
 * Bluesky's search wants every word of the query and has no OR, so one long keyword finds
 * nothing. Searches are free, so each keyword runs several short ones, newest first: each term
 * on its own ("ux designer"), the two most common ways of asking for it ("looking for a ux
 * designer", "need a ux designer"), and "alternative to <competitor>".
 */
export function blueskyQueries(p: Pick<SearchParams, 'query' | 'terms' | 'competitors' | 'persona'>, max = 12): string[] {
  const terms = searchTerms(p).slice(0, 4);
  const qs: string[] = [];
  for (const t of terms) qs.push(isSingleWord(t) ? t : quote(t));
  for (const c of p.competitors ?? []) {
    if (hasDomain(c)) qs.push(c.toLowerCase());
    qs.push(quote(`alternative to ${bareName(c)}`), `${bareName(c)} alternative`);
  }
  for (const t of terms) for (const a of askPhrases(t, p.persona).slice(0, 2)) qs.push(quote(a));
  return [...new Set(qs)].slice(0, max);
}

export const blueskyAdapter: SourceAdapter = {
  platform: 'bluesky',
  provider: 'bluesky',
  async search(p: SearchParams) {
    const token = await getToken(p.signal);
    const perQuery = p.deep ? 100 : 50;
    const results = await mapWithConcurrency(blueskyQueries(p), 3, async (q) => {
      const params = new URLSearchParams({ q, sort: 'latest', since: p.since.toISOString(), limit: String(perQuery), lang: 'en' });
      const data = await fetchJson<{ posts?: BskyPost[] }>(`${env.blueskyService()}/xrpc/app.bsky.feed.searchPosts?${params}`, {
        provider: 'bluesky',
        headers: { authorization: `Bearer ${token}` },
        signal: p.signal,
      });
      return (data.posts ?? []).map(mapBskyPost).filter((x): x is SourcePost => x !== null);
    });
    const seen = new Set<string>();
    return results.flat().filter((x) => !seen.has(x.externalId) && seen.add(x.externalId));
  },
};

export function isBlueskyConfigured() {
  return !!(env.blueskyIdentifier() && env.blueskyAppPassword());
}
