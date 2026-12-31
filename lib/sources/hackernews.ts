import { keywordMatches } from '@/lib/pipeline/matching';
import { mapWithConcurrency } from '@/lib/utils';
import { fetchJson, htmlToText, num, str, toIso } from './http';
import { quote, searchTerms } from './queries';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// Algolia's free HN Search API. Docs: https://hn.algolia.com/api
const API = 'https://hn.algolia.com/api/v1';
const BASE = `${API}/search_by_date`;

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

/**
 * People selling, not buying: replies in the monthly "Who wants to be hired?" threads,
 * "SEEKING WORK" replies in "Freelancer? Seeking freelancer?", and "Show HN" / "Launch HN"
 * posts, where founders present what they built. The "SEEKING FREELANCER" replies in the
 * freelancer thread are kept, since those are clients, and so are comments under launches.
 */
export function isJobSeekerPost(hit: Pick<HnHit, 'story_title' | 'title' | 'comment_text'>): boolean {
  const story = (hit.story_title ?? hit.title ?? '').toLowerCase();
  if (story.includes('who wants to be hired')) return true;
  if (!hit.comment_text && /^(show|launch) hn\b/.test(story)) return true;
  if (!story.includes('seeking freelancer')) return false;
  return htmlToText(hit.comment_text).trimStart().toLowerCase().startsWith('seeking work');
}

/** "SEEKING FREELANCER" replies in the monthly "Freelancer? Seeking freelancer?" thread: clients. */
export function isSeekingFreelancer(hit: Pick<HnHit, 'comment_text'>): boolean {
  return /^\W*seeking\s+freelancers?\b/i.test(htmlToText(hit.comment_text));
}

let freelancerThread: { at: number; hits: HnHit[] } | null = null;

/**
 * The client posts in this month's (and last month's) "Ask HN: Freelancer? Seeking freelancer?"
 * thread. Fetched once and kept for 30 minutes: every keyword reads the same thread.
 */
async function seekingFreelancerPosts(signal?: AbortSignal): Promise<HnHit[]> {
  if (freelancerThread && Date.now() - freelancerThread.at < 30 * 60_000) return freelancerThread.hits;
  const stories = await fetchJson<{ hits?: HnHit[] }>(
    `${BASE}?${new URLSearchParams({ query: 'Freelancer? Seeking freelancer?', tags: 'story,author_whoishiring', hitsPerPage: '2' })}`,
    { provider: 'hn-algolia', signal },
  );
  const hits: HnHit[] = [];
  for (const story of stories.hits ?? []) {
    const data = await fetchJson<{ hits?: HnHit[] }>(
      `${API}/search?${new URLSearchParams({ tags: `comment,story_${story.objectID}`, hitsPerPage: '1000' })}`,
      { provider: 'hn-algolia', signal },
    );
    hits.push(...(data.hits ?? []).filter(isSeekingFreelancer));
  }
  freelancerThread = { at: Date.now(), hits };
  return hits;
}

/** Forgets the cached thread (tests). */
export function resetHackerNewsCache() {
  freelancerThread = null;
}

/**
 * Free, so each keyword runs one short search per term, newest first, plus the client posts in
 * the monthly freelancer thread that mention one of the terms.
 */
export const hackerNewsAdapter: SourceAdapter = {
  platform: 'hackernews',
  provider: 'hn-algolia',
  async search(p: SearchParams) {
    const after = Math.floor(p.since.getTime() / 1000);
    const terms = searchTerms(p).slice(0, 4);
    // Unquoted, HN's search matches any of the words and their misspellings ("otter" finds
    // "other"), so every term and name is searched as an exact phrase.
    const queries = [...new Set([...terms, ...(p.competitors ?? []).map((c) => c.toLowerCase())])].map(quote);
    const perQuery = Math.min(p.deep ? 100 : 50, Math.max(p.limit, 25));
    const found = await mapWithConcurrency(queries, 3, async (query) => {
      const params = new URLSearchParams({
        query,
        tags: '(story,comment)',
        numericFilters: `created_at_i>${after}`,
        hitsPerPage: String(perQuery),
        typoTolerance: 'false',
        restrictSearchableAttributes: 'title,comment_text,story_text',
      });
      const data = await fetchJson<{ hits?: HnHit[] }>(`${BASE}?${params}`, { provider: 'hn-algolia', signal: p.signal });
      return data.hits ?? [];
    });
    const thread = (await seekingFreelancerPosts(p.signal)).filter((h) => {
      if ((h.created_at_i ?? 0) <= after) return false;
      const text = htmlToText(h.comment_text);
      return [p.query, ...terms].some((t) => keywordMatches(text, t));
    });
    const seen = new Set<string>();
    return [...found.flat(), ...thread]
      .filter((hit) => !seen.has(hit.objectID) && seen.add(hit.objectID))
      .filter((hit) => !isJobSeekerPost(hit))
      .map(mapHnHit)
      .filter((x): x is SourcePost => x !== null);
  },
};
