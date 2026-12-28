import 'server-only';
import type { createClient } from '@/lib/supabase/server';

/** First day of the current UTC month, matching `date_trunc('month', now())` in consume_usage. */
export function currentPeriod(now = new Date()): string {
  return `${now.toISOString().slice(0, 7)}-01`;
}

export async function getUsage(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { data } = await supabase.from('usage_counters').select('drafts, manual_scans, searches').eq('user_id', userId).eq('period', currentPeriod()).maybeSingle();
  return { drafts: data?.drafts ?? 0, manualScans: data?.manual_scans ?? 0, searches: data?.searches ?? 0 };
}
