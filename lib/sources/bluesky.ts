import { env } from '@/lib/env';
import { fetchJson, num, str, toIso } from './http';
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

export const blueskyAdapter: SourceAdapter = {
  platform: 'bluesky',
  provider: 'bluesky',
  async search({ query, since, limit, signal }: SearchParams) {
    const token = await getToken(signal);
    const params = new URLSearchParams({
      q: query,
      sort: 'latest',
      since: since.toISOString(),
      limit: String(Math.min(limit, 100)),
    });
    const data = await fetchJson<{ posts?: BskyPost[] }>(
      `${env.blueskyService()}/xrpc/app.bsky.feed.searchPosts?${params}`,
      { provider: 'bluesky', headers: { authorization: `Bearer ${token}` }, signal },
    );
    return (data.posts ?? []).map(mapBskyPost).filter((p): p is SourcePost => p !== null);
  },
};

export function isBlueskyConfigured() {
  return !!(env.blueskyIdentifier() && env.blueskyAppPassword());
}
