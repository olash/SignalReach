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
}

export interface SearchParams {
  query: string;
  since: Date;
  limit: number;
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
