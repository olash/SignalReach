import { env } from '@/lib/env';
import { PLATFORMS, type Platform } from '@/lib/platforms';
import { blueskyAdapter, isBlueskyConfigured } from './bluesky';
import { hackerNewsAdapter } from './hackernews';
import { linkedInScrapeCreatorsAdapter, linkedInUnipileAdapter } from './linkedin';
import { createMockAdapter } from './mock';
import { redditOfficialAdapter, redditScrapeCreatorsAdapter } from './reddit';
import { xScrapeCreatorsAdapter, xSocialDataAdapter } from './twitter';
import { SourceError, type SourceAdapter } from './types';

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
      if (env.socialDataKey()) return env.scrapeCreatorsKey() ? withFallback(xSocialDataAdapter, xScrapeCreatorsAdapter) : xSocialDataAdapter;
      return env.scrapeCreatorsKey() ? xScrapeCreatorsAdapter : null;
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

/**
 * Uses `primary`, and `fallback` when the primary provider is out of credit, refuses the key or
 * is down. A search the primary rejects as malformed is not retried elsewhere.
 */
export function withFallback(primary: SourceAdapter, fallback: SourceAdapter): SourceAdapter {
  return {
    ...primary,
    async search(params) {
      try {
        return await primary.search(params);
      } catch (err) {
        const status = err instanceof SourceError ? err.status : undefined;
        if (status !== undefined && status !== 401 && status !== 402 && status !== 403 && status < 500) throw err;
        console.error(`[sources] ${primary.provider} failed (${(err as Error).message}); using ${fallback.provider}`);
        const posts = await fallback.search(params);
        // A fallback that doesn't count its own requests still made one.
        if (params.meter && !fallback.metered) params.meter.requests++;
        return posts;
      }
    },
  };
}

export function availablePlatforms(): Record<Platform, boolean> {
  return Object.fromEntries(PLATFORMS.map((p) => [p, getAdapter(p) !== null])) as Record<Platform, boolean>;
}
