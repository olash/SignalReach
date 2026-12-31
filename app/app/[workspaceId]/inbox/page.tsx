import type { Metadata } from 'next';
import { InboxScreen } from '@/components/inbox/inbox-screen';
import { MAYBE_BAND, VIEW_STATUSES, type InboxSignal, type InboxView, type ScanReport, type ScanRunInfo, type SignalStatus } from '@/components/inbox/types';
import { requireWorkspace } from '@/lib/auth';
import { isPlatform } from '@/lib/platforms';
import { scansAutomatically } from '@/lib/plans';

export const metadata: Metadata = { title: 'Inbox' };

const VIEWS: InboxView[] = ['new', 'maybe', 'saved', 'replied', 'all', 'archived'];
const COLUMNS =
  'id, platform, url, title, content, author_handle, author_name, author_url, community, posted_at, created_at, engagement, matched_keywords, score, intent, score_reason, status, notes, replied_at, also_in, details';

export default async function InboxPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ view?: string; platform?: string; q?: string; sort?: string; low?: string; s?: string; welcome?: string }>;
}) {
  const { workspaceId } = await params;
  const sp = await searchParams;
  const { supabase, workspace, ownerLimits } = await requireWorkspace(workspaceId);
  const view: InboxView = VIEWS.includes(sp.view as InboxView) ? (sp.view as InboxView) : 'new';
  const platform = isPlatform(sp.platform) ? sp.platform : null;
  const sort = sp.sort === 'recent' ? 'recent' : 'score';
  const showLow = sp.low === '1';
  const term = (sp.q ?? '').replace(/[^\p{L}\p{N}\s'.-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

  const min = workspace.min_score;
  const maybeFloor = Math.max(0, min - MAYBE_BAND);
  let query = supabase.from('signals').select(COLUMNS).eq('workspace_id', workspaceId).in('status', VIEW_STATUSES[view]);
  // Posts the AI hasn't scored yet stay in New, marked, rather than hidden below the threshold.
  if (view === 'new' && !showLow) query = query.or(`score.gte.${min},score.is.null`);
  if (view === 'maybe') query = query.gte('score', maybeFloor).lt('score', min);
  if (platform) query = query.eq('platform', platform);
  if (term) query = query.or(`title.ilike."%${term}%",content.ilike."%${term}%",author_handle.ilike."%${term}%"`);
  query =
    sort === 'recent'
      ? query.order('posted_at', { ascending: false, nullsFirst: false })
      : query.order('score', { ascending: false, nullsFirst: false }).order('posted_at', { ascending: false, nullsFirst: false });

  const count = (statuses: SignalStatus[], extra?: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => {
    let q = base().in('status', statuses);
    if (extra) q = extra(q);
    return q;
  };
  function base() {
    return supabase.from('signals').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId);
  }

  const [list, cNew, cMaybe, cLow, cSaved, cReplied, latestRun, lastFinished, runCount, keywords] = await Promise.all([
    query.limit(150),
    count(['new'], (q) => q.or(`score.gte.${min},score.is.null`)),
    count(['new'], (q) => q.gte('score', maybeFloor).lt('score', min)),
    count(['new'], (q) => q.lt('score', maybeFloor)),
    count(['saved']),
    count(VIEW_STATUSES.replied),
    supabase.from('scan_runs').select('id, status, inserted, created_at, finished_at').eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase
      .from('scan_runs')
      .select('id, finished_at, fetched, filtered, by_platform')
      .eq('workspace_id', workspaceId)
      .in('status', ['succeeded', 'partial'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('scan_runs').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).in('status', ['succeeded', 'partial']),
    supabase.from('keywords').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).eq('kind', 'include'),
  ]);

  let report: ScanReport | null = null;
  const done = lastFinished.data;
  if (done?.finished_at) {
    const ofRun = () => base().eq('scan_run_id', done.id);
    const [leads, maybes, unscored] = await Promise.all([
      ofRun().gte('score', min),
      ofRun().gte('score', maybeFloor).lt('score', min),
      ofRun().is('score', null),
    ]);
    report = {
      id: done.id,
      finishedAt: done.finished_at,
      first: (runCount.count ?? 0) <= 1,
      fetched: done.fetched,
      filtered: (done.filtered ?? {}) as ScanReport['filtered'],
      byPlatform: (done.by_platform ?? {}) as ScanReport['byPlatform'],
      leads: leads.count ?? 0,
      maybes: maybes.count ?? 0,
      unscored: unscored.count ?? 0,
    };
  }

  return (
    <InboxScreen
      key={`${view}|${platform}|${sort}|${showLow}|${term}`}
      workspace={{
        id: workspace.id,
        name: workspace.name,
        minScore: min,
        maybeFloor,
        replyTone: workspace.reply_tone as 'friendly',
        // Paid workspaces have a next_scan_at too, but only scan on their own when switched on.
        nextScanAt: scansAutomatically(ownerLimits, workspace.auto_scan) ? workspace.next_scan_at : null,
        lastScanAt: workspace.last_scan_at,
      }}
      signals={(list.data ?? []) as unknown as InboxSignal[]}
      counts={{ new: cNew.count ?? 0, maybe: cMaybe.count ?? 0, low: cLow.count ?? 0, saved: cSaved.count ?? 0, replied: cReplied.count ?? 0 }}
      filters={{ view, platform, sort, showLow, q: term }}
      initialSelected={sp.s ?? null}
      latestRun={(latestRun.data as ScanRunInfo | null) ?? null}
      report={report}
      hasKeywords={(keywords.count ?? 0) > 0}
      welcome={sp.welcome === '1'}
    />
  );
}
