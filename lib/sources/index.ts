import { env } from '@/lib/env';
import { PLATFORMS, type Platform } from '@/lib/platforms';
import { blueskyAdapter, isBlueskyConfigured } from './bluesky';
import { hackerNewsAdapter } from './hackernews';
import { linkedInScrapeCreatorsAdapter, linkedInUnipileAdapter } from './linkedin';
import { createMockAdapter } from './mock';
import { redditOfficialAdapter, redditScrapeCreatorsAdapter } from './reddit';
import type { SourceAdapter } from './types';

export type { SourceAdapter, SourcePost, SearchParams } from './types';

/**
 * Picks the provider for each platform from what is configured. To switch provider for a
 * platform, add an adapter file and change the order here — nothing else needs to change.
 */
export function getAdapter(platform: Platform): SourceAdapter | null {
  if (env.demoMode()) return createMockAdapter(platform);
  switch (platform) {
    case 'reddit':
      if (env.redditClientId() && env.redditClientSecret()) return redditOfficialAdapter;
      if (env.scrapeCreatorsKey()) return redditScrapeCreatorsAdapter;
      return null;
    case 'twitter':
      // No provider for now: TwitterAPI.io shut down in December 2026, and ScrapeCreators' X
      // search can't sort by newest or filter by date. Add an adapter here to switch X back on.
      return null;
    case 'linkedin':
      if (env.unipileDsn() && env.unipileApiKey() && env.unipileAccountId()) return linkedInUnipileAdapter;
      if (env.scrapeCreatorsKey()) return linkedInScrapeCreatorsAdapter;
      return null;
    case 'hackernews':
      return hackerNewsAdapter;
    case 'bluesky':
      return isBlueskyConfigured() ? blueskyAdapter : null;
  }
}

export function availablePlatforms(): Record<Platform, boolean> {
  return Object.fromEntries(PLATFORMS.map((p) => [p, getAdapter(p) !== null])) as Record<Platform, boolean>;
}
