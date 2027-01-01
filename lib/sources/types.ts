import type { Persona } from '@/lib/ai/types';
import type { Platform } from '@/lib/platforms';

/** A post from any platform, normalised to one shape. */
export interface SourcePost {
  platform: Platform;
  externalId: string;
  url: string | null;
  title: string | null;
  content: string;
  authorHandle: string | null;
  authorName: string | null;
  authorUrl: string | null;
  authorAvatar: string | null;
  /** Subreddit, LinkedIn company, "Hacker News"... */
  community: string | null;
  postedAt: string | null;
  engagement: { likes?: number; replies?: number; reposts?: number; score?: number };
  /** The post carries a link (card, link facet, URL entity). Sellers usually do. */
  hasLink?: boolean;
  /**
   * How the post was found when it wasn't a keyword search: 'gig-board' for the newest
   * "[Hiring]" posts of a gig community, which are matched more loosely (see gigMatches).
   */
  via?: 'gig-board';
}

export interface SearchParams {
  /** The user's keyword. */
  query: string;
  /** The search plan's short terms for this keyword ("ux designer", "logo"). Empty: use the keyword. */
  terms?: readonly string[];
  /** Competitor names this keyword is about ("Otter"). */
  competitors?: readonly string[];
  /** Communities to search in, where the platform has them (subreddit names). */
  communities?: readonly string[];
  persona?: Persona;
  /** The workspace's first scan: search further back and read more pages. */
  deep?: boolean;
  /** How many times this keyword was searched on this platform before. Single-query providers rotate phrases with it. */
  round?: number;
  since: Date;
  limit: number;
  /** The workspace's exclude phrases. Providers that support it leave them out of the search. */
  exclude?: readonly string[];
  /** Gig communities whose newest "[Hiring]" posts to read too (Reddit, service businesses). */
  gigBoards?: readonly string[];
  /** Providers that read a variable number of pages count each paid request here. */
  meter?: { requests: number };
  /**
   * Whether a page's posts justify paying for the next page: true when at least one could be a
   * lead (passes the cheap filters). Without it, pages are read while they stay in the window.
   */
  worthMore?: (posts: SourcePost[]) => boolean;
  /** The shared response cache and daily spend caps (set by the scan). */
  services?: ProviderServices;
  signal?: AbortSignal;
}

/** What a scan lends paid providers: a shared response cache and daily spend caps. */
export interface ProviderServices {
  cache?: {
    get(key: string): Promise<unknown>;
    put(key: string, provider: string, body: unknown, ttlSeconds: number): Promise<void>;
  };
  spend?: {
    /** Takes `credits` from today's cap for `provider`; throws SpendCapError when it's used up. */
    take(provider: string, credits: number): Promise<void>;
    /** Gives back credits for a request that failed without being charged. */
    give(provider: string, credits: number): Promise<void>;
  };
  onCacheHit?(provider: string): void;
}

export interface SourceAdapter {
  platform: Platform;
  /** Provider id, e.g. "scrapecreators". Shown in scan logs. */
  provider: string;
  /**
   * For providers that surface posts late (e.g. through a search engine's index): always search
   * at least this far back, whatever the time since the last scan.
   */
  minLookbackMs?: number;
  /** Paid credits one request uses. Scheduled scans skip searches that keep finding nothing. */
  cost?: number;
  /** Requests one search makes, when more than one. Paid credits per search = cost × requests. */
  /** The adapter counts every paid request it makes in `meter` (searches with no results that cost nothing aren't counted). */
  metered?: boolean;
  /** Paid requests one search is expected to use (the scan reserves this much, then settles up with `meter`). */
  requests?: (p: Pick<SearchParams, 'deep' | 'gigBoards' | 'persona'>) => number;
  search(params: SearchParams): Promise<SourcePost[]>;
}

export class SourceError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SourceError';
  }
}

/** A provider's daily spend cap is used up: the search is skipped, never sent to a backup. */
export class SpendCapError extends SourceError {
  constructor(provider: string) {
    super(`${provider} reached its daily spend cap`, provider, 429);
    this.name = 'SpendCapError';
  }
}
