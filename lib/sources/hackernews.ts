import { fetchJson, htmlToText, num, str, toIso } from './http';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// Algolia's free HN Search API. Docs: https://hn.algolia.com/api
const BASE = 'https://hn.algolia.com/api/v1/search_by_date';

interface HnHit {
  objectID: string;
  title?: string | null;
  story_title?: string | null;
  story_text?: string | null;
  comment_text?: string | null;
  url?: string | null;
  author?: string | null;
  created_at?: string | null;
  created_at_i?: number | null;
  points?: number | null;
  num_comments?: number | null;
  _tags?: string[];
}

export function mapHnHit(hit: HnHit): SourcePost | null {
  const isComment = hit._tags?.includes('comment') || !!hit.comment_text;
  const body = htmlToText(isComment ? hit.comment_text : hit.story_text);
  const title = isComment ? (hit.story_title ? `Re: ${hit.story_title}` : null) : str(hit.title);
  const content = body || title || '';
  if (!content) return null;
  const author = str(hit.author);
  return {
    platform: 'hackernews',
    externalId: hit.objectID,
    url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
    title,
    content,
    authorHandle: author,
    authorName: author,
    authorUrl: author ? `https://news.ycombinator.com/user?id=${author}` : null,
    authorAvatar: null,
    community: 'Hacker News',
    postedAt: toIso(hit.created_at ?? hit.created_at_i),
    engagement: { score: num(hit.points), replies: num(hit.num_comments) },
  };
}

export const hackerNewsAdapter: SourceAdapter = {
  platform: 'hackernews',
  provider: 'hn-algolia',
  async search({ query, since, limit, signal }: SearchParams) {
    const params = new URLSearchParams({
      query,
      tags: '(story,comment)',
      numericFilters: `created_at_i>${Math.floor(since.getTime() / 1000)}`,
      hitsPerPage: String(Math.min(limit, 100)),
    });
    const data = await fetchJson<{ hits?: HnHit[] }>(`${BASE}?${params}`, { provider: 'hn-algolia', signal });
    return (data.hits ?? []).map(mapHnHit).filter((p): p is SourcePost => p !== null);
  },
};
