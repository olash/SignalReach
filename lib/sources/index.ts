import { env } from '@/lib/env';
import { PLATFORMS, type Platform } from '@/lib/platforms';
import { blueskyAdapter, isBlueskyConfigured } from './bluesky';
import { hackerNewsAdapter } from './hackernews';
import { linkedInScrapeCreatorsAdapter, linkedInUnipileAdapter } from './linkedin';
import { createJobsAdapter } from './jobs';
import { createMockAdapter } from './mock';
import { newsAdapter } from './news';
import { createRedditLurkAdapter, redditOfficialAdapter, redditScrapeCreatorsAdapter } from './reddit';
import { xScrapeCreatorsAdapter, xSocialDataAdapter } from './twitter';
import { createYouTubeAdapter } from './youtube';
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
      if (env.scrapeCreatorsKey()) {
        // LurkAPI reads the newest posts of the same communities while ScrapeCreators can't answer.
        return env.lurkApiKey() ? withFallback(redditScrapeCreatorsAdapter, createRedditLurkAdapter(), { onAccountProblem: 'fallback' }) : redditScrapeCreatorsAdapter;
      }
      return env.lurkApiKey() ? createRedditLurkAdapter() : null;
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
    case 'youtube':
      return env.lurkApiKey() ? createYouTubeAdapter() : null;
    case 'jobs':
      return env.lurkApiKey() ? createJobsAdapter() : null;
    case 'news':
      return env.lurkApiKey() ? newsAdapter : null;
  }
}

/** The provider is down or unreachable (as opposed to refusing us or the query): worth trying elsewhere. */
export function isOutage(err: unknown): boolean {
  if (!(err instanceof SourceError)) return true;
  return err.status === undefined || err.status >= 500;
}

/** The provider refused the account: out of balance (402) or the key was rejected (401/403). */
export function isAccountProblem(err: unknown): err is SourceError {
  return err instanceof SourceError && (err.status === 401 || err.status === 402 || err.status === 403);
}

export interface FallbackOptions {
  /**
   * What to do when the primary refuses the account (out of balance, key rejected): 'fail' the
   * search (default: the owner is emailed and nothing else is charged), or use the 'fallback'
   * for the rest of the scan. Reddit falls back, since its backup reads the same communities.
   */
  onAccountProblem?: 'fail' | 'fallback';
}

/**
 * Uses `primary`, and `fallback` only while the primary is down (5xx after retries, timeouts,
 * network errors), or, with `onAccountProblem: 'fallback'`, refusing the account. The fallback
 * never runs while the primary answers, even with no results, and never alongside it. Otherwise
 * an account problem fails the search: the fallback costs credits for weaker results, and the
 * owner is emailed to fix it (see lib/server/provider-health.ts). A malformed search is never
 * retried elsewhere, and a daily spend cap is never worked around.
 *
 * One adapter is made per platform per scan, so the scan remembers what it learned: after an
 * outage the rest of its searches go straight to the fallback, and after an account problem
 * they fail without another request. The first switch is reported to `services.onFallback`.
 */
export function withFallback(primary: SourceAdapter, fallback: SourceAdapter, opts: FallbackOptions = {}): SourceAdapter {
  let down = false;
  let reported = false;
  let refused: SourceError | null = null;
  const viaFallback: SourceAdapter['search'] = async (params) => {
    const posts = await fallback.search(params);
    // A fallback that doesn't count its own requests still made one.
    if (params.meter && !fallback.metered) params.meter.requests++;
    return posts;
  };
  return {
    ...primary,
    async search(params) {
      if (refused) throw refused;
      if (down) return viaFallback(params);
      try {
        return await primary.search(params);
      } catch (err) {
        const account = isAccountProblem(err);
        if (account && opts.onAccountProblem !== 'fallback') refused = err;
        if (!(account && opts.onAccountProblem === 'fallback') && !isOutage(err)) throw err;
        down = true;
        if (!reported) {
          reported = true;
          params.services?.onFallback?.(primary.provider, fallback.provider, account ? (err as SourceError).status : undefined);
        }
        console.error(`[sources] ${primary.provider} ${account ? 'refused the account' : 'is down'} (${(err as Error).message}); using ${fallback.provider}`);
        return viaFallback(params);
      }
    },
  };
}

export function availablePlatforms(): Record<Platform, boolean> {
  return Object.fromEntries(PLATFORMS.map((p) => [p, getAdapter(p) !== null])) as Record<Platform, boolean>;
}
