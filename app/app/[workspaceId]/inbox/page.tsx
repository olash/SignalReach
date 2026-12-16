import type { Metadata } from 'next';
import { InboxScreen } from '@/components/inbox/inbox-screen';
import { VIEW_STATUSES, type InboxSignal, type InboxView, type ScanRunInfo, type SignalStatus } from '@/components/inbox/types';
import { requireWorkspace } from '@/lib/auth';
import { isPlatform } from '@/lib/platforms';

export const metadata: Metadata = { title: 'Inbox' };

const VIEWS: InboxView[] = ['new', 'saved', 'replied', 'all', 'archived'];
const COLUMNS =
  'id, platform, url, title, content, author_handle, author_name, author_url, community, posted_at, created_at, engagement, matched_keywords, score, intent, score_reason, status, notes, replied_at';

export default async function InboxPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ view?: string; platform?: string; q?: string; sort?: string; low?: string; s?: string; welcome?: string }>;
}) {
  const { workspaceId } = await params;
  const sp = await searchParams;
  const { supabase, workspace } = await requireWorkspace(workspaceId);
  const view: InboxView = VIEWS.includes(sp.view as InboxView) ? (sp.view as InboxView) : 'new';
  const platform = isPlatform(sp.platform) ? sp.platform : null;
  const sort = sp.sort === 'recent' ? 'recent' : 'score';
  const showLow = sp.low === '1';
  const term = (sp.q ?? '').replace(/[^\p{L}\p{N}\s'.-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

  let query = supabase.from('signals').select(COLUMNS).eq('workspace_id', workspaceId).in('status', VIEW_STATUSES[view]);
  if (view === 'new' && !showLow) query = query.gte('score', workspace.min_score);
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

  const [list, cNew, cLow, cSaved, cReplied, latestRun, keywords] = await Promise.all([
    query.limit(150),
    count(['new'], (q) => q.gte('score', workspace.min_score)),
    count(['new'], (q) => q.or(`score.lt.${workspace.min_score},score.is.null`)),
    count(['saved']),
    count(VIEW_STATUSES.replied),
    supabase.from('scan_runs').select('id, status, inserted, created_at, finished_at').eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('keywords').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).eq('kind', 'include'),
  ]);

  return (
    <InboxScreen
      key={`${view}|${platform}|${sort}|${showLow}|${term}`}
      workspace={{
        id: workspace.id,
        name: workspace.name,
        minScore: workspace.min_score,
        replyTone: workspace.reply_tone as 'friendly',
        nextScanAt: workspace.next_scan_at,
        lastScanAt: workspace.last_scan_at,
      }}
      signals={(list.data ?? []) as unknown as InboxSignal[]}
      counts={{ new: cNew.count ?? 0, low: cLow.count ?? 0, saved: cSaved.count ?? 0, replied: cReplied.count ?? 0 }}
      filters={{ view, platform, sort, showLow, q: term }}
      initialSelected={sp.s ?? null}
      latestRun={(latestRun.data as ScanRunInfo | null) ?? null}
      hasKeywords={(keywords.count ?? 0) > 0}
      welcome={sp.welcome === '1'}
    />
  );
}
