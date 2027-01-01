import { SpendCapError, type ProviderServices } from '@/lib/sources/types';
import type { AdminClient } from '@/lib/supabase/admin';
import { dailyCap, notifyBackupUsed, notifyProviderCap, notifyProviderProblem } from './provider-health';

/**
 * The shared response cache and daily spend caps, backed by the database, for one scan. Call
 * `finish()` when the scan is done: it records cache hits and emails about any cap reached.
 */
export function createProviderServices(db: AdminClient): ProviderServices & {
  finish(): Promise<void>;
  capped: Set<string>;
  hits: Map<string, number>;
  fallbacks: { primary: string; backup: string; status?: number }[];
} {
  const hits = new Map<string, number>();
  const capped = new Set<string>();
  const fallbacks: { primary: string; backup: string; status?: number }[] = [];
  const warn = (what: string) => (err: unknown) => console.error(`[scan] ${what} failed`, (err as Error).message);
  return {
    hits,
    capped,
    fallbacks,
    cache: {
      async get(key) {
        const { data, error } = await db.rpc('source_cache_get', { p_key: key });
        if (error) throw error;
        return data;
      },
      async put(key, provider, body, ttlSeconds) {
        const { error } = await db.rpc('source_cache_put', { p_key: key, p_provider: provider, p_body: body as never, p_ttl: `${Math.round(ttlSeconds)} seconds` });
        if (error) console.error('[cache] put failed', error.message);
      },
    },
    spend: {
      async take(provider, credits) {
        const cap = dailyCap(provider);
        if (cap === null) return;
        if (capped.has(provider)) throw new SpendCapError(provider);
        const { data, error } = await db.rpc('reserve_provider_spend', { p_provider: provider, p_amount: credits, p_cap: cap });
        // Without a working counter, no paid request goes out.
        if (error) throw new SpendCapError(provider);
        if (data !== true) {
          capped.add(provider);
          throw new SpendCapError(provider);
        }
      },
      async give(provider, credits) {
        if (dailyCap(provider) === null) return;
        await db.rpc('release_provider_spend', { p_provider: provider, p_amount: credits });
      },
    },
    onCacheHit(provider) {
      hits.set(provider, (hits.get(provider) ?? 0) + 1);
    },
    onFallback(primary, backup, status) {
      fallbacks.push({ primary, backup, status });
    },
    async finish() {
      await Promise.all([
        ...[...hits].map(([provider, n]) => db.rpc('record_cache_hits', { p_provider: provider, p_hits: n })),
        ...[...capped].map((provider) => notifyProviderCap(db, provider).catch(warn('cap warning'))),
        // Out of balance or a refused key needs fixing even while a backup covers for it; an
        // outage only needs knowing about. Both are emailed at most once a day.
        ...fallbacks.map((f) =>
          (f.status ? notifyProviderProblem(db, f.primary, f.status) : notifyBackupUsed(db, f.primary, f.backup)).catch(warn('backup warning')),
        ),
      ]);
    },
  };
}
