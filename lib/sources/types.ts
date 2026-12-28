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
}

export interface SearchParams {
  query: string;
  since: Date;
  limit: number;
  /** The workspace's exclude phrases. Providers that support it leave them out of the search. */
  exclude?: readonly string[];
  signal?: AbortSignal;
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
  /** Paid requests (credits) one search uses. Scheduled scans skip searches that keep finding nothing. */
  cost?: number;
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
