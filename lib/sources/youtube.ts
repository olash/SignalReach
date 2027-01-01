import { keywordMatches } from '@/lib/pipeline/matching';
import { num, str, toIso } from './http';
import { HOUR, LURKAPI, lurkGet } from './lurkapi';
import { bareName, searchTerms } from './queries';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// YouTube through LurkAPI. Buyers ask in the comments of popular videos in their niche ("which
// of these works for a team of 5?", "can anyone recommend someone to do this for me?"). A
// search finds those videos (1 credit), and the newest comments of the best two are read
// (1 credit each, 20 comments). New uploads with few views have no comments worth paying for.

interface LurkVideo {
  id?: string;
  url?: string;
  title?: string;
  viewCountInt?: number;
}

interface LurkComment {
  id?: string;
  content?: string;
  publishedTime?: string;
  replyLevel?: number;
  isPinned?: boolean;
  author?: { name?: string; channelUrl?: string; avatarUrl?: string; isCreator?: boolean };
  engagement?: { likes?: number; replies?: number };
}

/** Videos whose comments one search reads. */
const VIDEOS_PER_SEARCH = 2;
/** Fewer views than this, and a video's comments are mostly the creator's friends. */
export const MIN_VIEWS = 1000;

/**
 * The search for this keyword, rotating through its terms from scan to scan. Software buyers
 * watch comparisons ("best ai notetaker"); people hiring watch how to hire for the job.
 */
export function youtubeQuery(p: Pick<SearchParams, 'query' | 'terms' | 'competitors' | 'persona' | 'round'>): string {
  const saas = p.persona === 'saas';
  const options = searchTerms(p)
    .slice(0, 3)
    .map((t) => (saas ? `best ${t}` : `hire ${/^[aeiou]/i.test(t) ? 'an' : 'a'} ${t}`));
  if (saas) for (const c of (p.competitors ?? []).slice(0, 2)) options.push(`${bareName(c)} alternative`);
  return options[(p.round ?? 0) % options.length];
}

/** True when the video is about what the keyword is about: its title names a term or competitor. */
export function videoFits(title: string, p: Pick<SearchParams, 'query' | 'terms' | 'competitors'>): boolean {
  return [...searchTerms(p), ...(p.competitors ?? []).map(bareName)].some((t) => keywordMatches(title, t));
}

export function mapYouTubeComment(c: LurkComment, video: { id: string; title: string }): SourcePost | null {
  const id = str(c.id);
  const content = str(c.content);
  if (!id || !content) return null;
  // Pinned comments and the creator's own are the channel talking (usually an affiliate link).
  if (c.isPinned || c.author?.isCreator) return null;
  const name = str(c.author?.name);
  return {
    platform: 'youtube',
    externalId: id,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}&lc=${encodeURIComponent(id)}`,
    title: null,
    content,
    authorHandle: name,
    authorName: name,
    authorUrl: str(c.author?.channelUrl),
    authorAvatar: str(c.author?.avatarUrl),
    community: video.title.slice(0, 140),
    postedAt: toIso(c.publishedTime),
    engagement: { likes: num(c.engagement?.likes), replies: num(c.engagement?.replies) },
    hasLink: /https?:\/\//i.test(content),
    context: video.title,
  };
}

/** One adapter per scan: a video found by two keywords has its comments read once. */
export function createYouTubeAdapter(): SourceAdapter {
  const seen = new Set<string>();
  return {
    platform: 'youtube',
    provider: LURKAPI,
    cost: 1,
    metered: true,
    requests: () => 1 + VIDEOS_PER_SEARCH,
    // Comments under videos are mostly reactions: one video search a scan, in turn by keyword.
    maxSearchesPerScan: 1,
    async search(p: SearchParams) {
      // Which videos are popular for a search changes slowly: reuse the list for 3 days.
      const { data } = await lurkGet<{ videos?: LurkVideo[] }>('/v1/youtube/search', { query: youtubeQuery(p), type: 'videos', sortBy: 'relevance' }, 72 * HOUR, p);
      const videos: { id: string; title: string }[] = [];
      for (const v of data?.videos ?? []) {
        const id = str(v.id);
        const title = str(v.title);
        if (!id || !title || seen.has(id)) continue;
        // Check before paying: a popular video about this keyword.
        if ((num(v.viewCountInt) ?? 0) < MIN_VIEWS || !videoFits(title, p)) continue;
        seen.add(id);
        videos.push({ id, title });
        if (videos.length >= VIDEOS_PER_SEARCH) break;
      }
      const pages = await Promise.all(
        videos.map(async (video) => {
          const { data: page } = await lurkGet<{ comments?: LurkComment[] }>('/v1/youtube/video/comments', { url: video.id, order: 'newest' }, 3 * HOUR, p);
          return (page?.comments ?? [])
            .filter((c) => (c.replyLevel ?? 0) === 0)
            .map((c) => mapYouTubeComment(c, video))
            .filter((x): x is SourcePost => x !== null && (!x.postedAt || Date.parse(x.postedAt) >= p.since.getTime()));
        }),
      );
      return pages.flat();
    },
  };
}
