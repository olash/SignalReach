import type { Metadata } from 'next';
import { ListeningScreen } from '@/components/listening/listening-screen';
import { requireWorkspace } from '@/lib/auth';
import { describeInterval } from '@/lib/plans';
import { availablePlatforms } from '@/lib/sources';
import { getUsage } from '@/lib/usage';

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
      runs={(runs ?? []) as never}
      searchStats={stats ?? []}
      limits={{
        keywords: ownerLimits.keywordsPerWorkspace,
        platforms: ownerLimits.platforms,
        interval: describeInterval(ownerLimits.scanIntervalMinutes),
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
