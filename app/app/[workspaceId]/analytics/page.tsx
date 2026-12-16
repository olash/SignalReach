import type { Metadata } from 'next';
import { AnalyticsScreen, type AnalyticsData } from '@/components/analytics/analytics-screen';
import { requireWorkspace } from '@/lib/auth';
import { PLATFORMS, type Platform } from '@/lib/platforms';

export const metadata: Metadata = { title: 'Analytics' };

const RANGES = [7, 30, 90] as const;
const ENGAGED = ['replied', 'conversation', 'won', 'lost'];

export default async function AnalyticsPage({ params, searchParams }: { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ days?: string }> }) {
  const { workspaceId } = await params;
  const { days: rawDays } = await searchParams;
  const days = RANGES.find((r) => String(r) === rawDays) ?? 30;
  const { supabase } = await requireWorkspace(workspaceId);
  const [daily, status, statusDouble, keywords] = await Promise.all([
    supabase.rpc('workspace_daily_stats', { p_workspace: workspaceId, p_days: days * 2 }),
    supabase.rpc('workspace_status_counts', { p_workspace: workspaceId, p_days: days }),
    supabase.rpc('workspace_status_counts', { p_workspace: workspaceId, p_days: days * 2 }),
    supabase.rpc('workspace_keyword_stats', { p_workspace: workspaceId, p_days: days }),
  ]);

  // Build a continuous day series for the current window (UTC days, oldest first).
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const dayKeys = Array.from({ length: days }, (_, i) => new Date(today.getTime() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10));
  const startKey = dayKeys[0];
  const byDay = new Map(dayKeys.map((d) => [d, { day: d, total: 0, high: 0 }]));
  const platforms = Object.fromEntries(PLATFORMS.map((p) => [p, { total: 0, high: 0 }])) as Record<Platform, { total: number; high: number }>;
  let prevTotal = 0;
  let prevHigh = 0;
  for (const r of daily.data ?? []) {
    const key = String(r.day).slice(0, 10);
    const total = Number(r.total);
    const high = Number(r.high_intent);
    if (key < startKey) {
      prevTotal += total;
      prevHigh += high;
      continue;
    }
    const d = byDay.get(key);
    if (d) {
      d.total += total;
      d.high += high;
    }
    platforms[r.platform as Platform].total += total;
    platforms[r.platform as Platform].high += high;
  }
  const count = (rows: { status: string; total: number }[] | null, statuses: string[]) =>
    (rows ?? []).filter((r) => statuses.includes(r.status)).reduce((n, r) => n + Number(r.total), 0);
  const cur = status.data ?? [];
  const both = statusDouble.data ?? [];
  const engaged = count(cur, ENGAGED);
  const won = count(cur, ['won']);
  const prevEngaged = count(both, ENGAGED) - engaged;
  const prevWon = count(both, ['won']) - won;
  const series = [...byDay.values()];
  const total = series.reduce((n, d) => n + d.total, 0);
  const high = series.reduce((n, d) => n + d.high, 0);

  const data: AnalyticsData = {
    days,
    kpis: {
      total: { value: total, prev: prevTotal },
      high: { value: high, prev: prevHigh },
      engaged: { value: engaged, prev: prevEngaged },
      won: { value: won, prev: prevWon },
    },
    daily: series,
    funnel: [
      { stage: 'Found', value: total },
      { stage: 'Saved or acted on', value: count(cur, ['saved', ...ENGAGED]) },
      { stage: 'Replied', value: engaged },
      { stage: 'In conversation', value: count(cur, ['conversation', 'won']) },
      { stage: 'Won', value: won },
    ],
    platforms: PLATFORMS.map((p) => ({ platform: p, ...platforms[p] }))
      .filter((p) => p.total > 0)
      .sort((a, b) => b.total - a.total),
    keywords: (keywords.data ?? []).map((k) => ({ keyword: k.keyword, total: Number(k.total), high: Number(k.high_intent), engaged: Number(k.engaged) })),
  };
  return <AnalyticsScreen workspaceId={workspaceId} data={data} />;
}
