import { createHash } from 'node:crypto';
import { fetchJson } from './http';
import { SourceError, type SearchParams } from './types';

export interface PaidGet {
  provider: string;
  url: string;
  /** Sent with the request, never part of the cache key. */
  headers: Record<string, string>;
  /** Credits one request costs. Default 1. */
  credits?: number;
  /** How long the response may be reused, by any workspace. */
  ttlSeconds: number;
  /** A status the provider answers for free meaning "nothing found" (returned as null). */
  emptyStatus?: number;
}

/** Cache key: the provider and full request URL (keys travel in headers, never in the URL). */
export function cacheKey(provider: string, url: string): string {
  return createHash('sha256').update(`${provider} ${url}`).digest('hex');
}

/**
 * Every paid request goes through here: a fresh cached copy is reused at no cost; otherwise the
 * request must fit the provider's daily spend cap, is counted in `meter` once charged, and is
 * cached for other workspaces. Requests that fail uncharged give their credits back.
 */
export async function paidGet<T>(req: PaidGet, p: Pick<SearchParams, 'services' | 'meter' | 'signal'>): Promise<{ data: T | null; cached: boolean }> {
  const credits = req.credits ?? 1;
  const s = p.services;
  const key = cacheKey(req.provider, req.url);
  if (s?.cache) {
    const hit = (await s.cache.get(key).catch(() => null)) as { v: T | null } | null;
    if (hit && typeof hit === 'object' && 'v' in hit) {
      s.onCacheHit?.(req.provider);
      return { data: hit.v, cached: true };
    }
  }
  await s?.spend?.take(req.provider, credits);
  let data: T | null;
  try {
    data = await fetchJson<T>(req.url, { provider: req.provider, headers: req.headers, signal: p.signal });
    if (p.meter) p.meter.requests += 1;
  } catch (err) {
    await s?.spend?.give(req.provider, credits).catch(() => undefined);
    if (!(req.emptyStatus && err instanceof SourceError && err.status === req.emptyStatus)) throw err;
    data = null;
  }
  await s?.cache?.put(key, req.provider, { v: data }, req.ttlSeconds).catch(() => undefined);
  return { data, cached: false };
}
