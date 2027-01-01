import { env } from '@/lib/env';
import { paidGet } from './paid';
import type { SearchParams } from './types';

/** Provider id for LurkAPI (lurkapi.com): 1 credit a request, charged even when nothing is found. */
export const LURKAPI = 'lurkapi';
const BASE = 'https://api.lurkapi.com';

/**
 * One LurkAPI request through the shared cache and daily cap. Parameters are sorted so the same
 * request always has the same cache key; empty ones are left out. A 404 ("not found") comes back
 * as null and is cached like any answer, so it isn't paid for again.
 */
export function lurkGet<T>(
  path: string,
  params: Record<string, string | undefined>,
  ttlSeconds: number,
  p: Pick<SearchParams, 'services' | 'meter' | 'signal'>,
): Promise<{ data: T | null; cached: boolean }> {
  const query = new URLSearchParams(
    Object.entries(params)
      .filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== '')
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  return paidGet<T>(
    { provider: LURKAPI, url: `${BASE}${path}?${query}`, headers: { 'x-api-key': env.lurkApiKey() ?? '' }, ttlSeconds, emptyStatus: 404 },
    p,
  );
}

export const HOUR = 3600;
