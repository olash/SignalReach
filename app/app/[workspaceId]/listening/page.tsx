import type { Metadata } from 'next';
import { ListeningScreen } from '@/components/listening/listening-screen';
import { requireWorkspace } from '@/lib/auth';
import { describeInterval, scansAutomatically } from '@/lib/plans';
import { availablePlatforms } from '@/lib/sources';
import { getUsage } from '@/lib/usage';
import type { SearchPlan } from '@/lib/pipeline/search-plan';

export const metadata: Metadata = { title: 'Listening' };

export default async function ListeningPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { supabase, user, workspace, role, ownerLimits } = await requireWorkspace(workspaceId);
  const [{ data: keywords }, { data: runs }, { data: stats }, usage] = await Promise.all([
    supabase.from('keywords').select('id, term, kind, created_at').eq('workspace_id', workspaceId).order('created_at'),
    supabase
      .from('scan_runs')
      .select('id, trigger, status, started_at, finished_at, fetched, matched, inserted, filtered, skipped, errors, created_at')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(12),
    supabase.from('search_stats').select('platform, term, searches, useful, empty_streak, next_search_at').eq('workspace_id', workspaceId),
    getUsage(supabase, user.id),
  ]);
  return (
    <ListeningScreen
      workspace={{
        id: workspace.id,
        platforms: workspace.platforms,
        minScore: workspace.min_score,
        excludedCommunities: workspace.excluded_communities,
        lastScanAt: workspace.last_scan_at,
        nextScanAt: workspace.next_scan_at,
      }}
      canEdit={role !== 'member'}
      keywords={keywords ?? []}
      searchPlan={planView(workspace.search_plan)}
      runs={(runs ?? []) as never}
      searchStats={stats ?? []}
      limits={{
        keywords: ownerLimits.keywordsPerWorkspace,
        platforms: ownerLimits.platforms,
        interval: describeInterval(ownerLimits.scanIntervalMinutes),
        automatic: scansAutomatically(ownerLimits, workspace.auto_scan),
        canToggle: ownerLimits.automaticScans === 'toggle',
        manualScans: ownerLimits.manualScansPerMonth,
        searches: ownerLimits.searchesPerMonth,
        planName: ownerLimits.name,
      }}
      manualScansUsed={usage.manualScans}
      // Searches count against the workspace owner's plan; only the owner can see the counter.
      searchesUsed={workspace.owner_id === user.id ? usage.searches : null}
      available={availablePlatforms()}
    />
  );
}

/** The parts of the stored search plan worth showing, if there is one. */
function planView(value: unknown): { topics: { keyword: string; terms: string[] }[]; competitors: string[]; subreddits: string[] } | null {
  const plan = value as Partial<SearchPlan> | null;
  if (!plan || !Array.isArray(plan.topics)) return null;
  return {
    topics: plan.topics.filter((t) => t && typeof t.keyword === 'string' && Array.isArray(t.terms)).map((t) => ({ keyword: t.keyword, terms: t.terms.slice(0, 6) })),
    competitors: Array.isArray(plan.competitors) ? plan.competitors.slice(0, 8) : [],
    subreddits: Array.isArray(plan.subreddits) ? plan.subreddits.slice(0, 10) : [],
  };
}
