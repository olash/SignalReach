import { scorePosts, type OfferProfile, type PostToScore } from '@/lib/ai';
import { env } from '@/lib/env';
import { sendWebhookAlert, type AlertSignal } from '@/lib/notify';
import { effectivePlan, planLimits } from '@/lib/plans';
import { PLATFORM_META, type Platform } from '@/lib/platforms';
import { getAdapter as defaultGetAdapter, type SourceAdapter, type SourcePost } from '@/lib/sources';
import type { AdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import { mapWithConcurrency } from '@/lib/utils';
import { isCommunityExcluded, isExcluded, matchedKeywords, parseKeyword } from './matching';
import { assessPost, type ScanFilterReason } from './quality';

type ScanTrigger = Database['public']['Enums']['scan_trigger'];

export interface ScanOptions {
  trigger: ScanTrigger;
  scanRunId?: string;
  createdBy?: string | null;
  getAdapter?: (p: Platform) => SourceAdapter | null;
  now?: Date;
  perQueryLimit?: number;
}

export interface ScanSummary {
  scanRunId: string;
  status: Database['public']['Enums']['scan_status'];
  fetched: number;
  matched: number;
  inserted: number;
  /** Posts removed before scoring, by reason. */
  filtered: Partial<Record<ScanFilterReason, number>>;
  /** Paid searches a scheduled scan skipped because they kept finding nothing useful. */
  skipped: number;
  errors: { platform: Platform; provider: string; keyword?: string; message: string }[];
}

const MAX_LOOKBACK_MS = 7 * 24 * 3600 * 1000;
const OVERLAP_MS = 2 * 3600 * 1000;
/** The longest a scheduled scan waits before trying a quiet search again. */
const MAX_BACKOFF_MS = 6 * 24 * 3600 * 1000;
/** Scheduled runs drift by a few minutes; a search that is due within this is not skipped. */
const SKIP_SLACK_MS = 30 * 60 * 1000;

export function scanWindowStart(lastScanAt: string | null, now: Date): Date {
  const floor = now.getTime() - MAX_LOOKBACK_MS;
  if (!lastScanAt) return new Date(floor);
  return new Date(Math.max(floor, new Date(lastScanAt).getTime() - OVERLAP_MS));
}

/**
 * When a paid search may run again on a schedule, after `emptyStreak` searches in a row found
 * nothing useful: from the second empty search on, wait 2, 4, 8... scan intervals, up to 6 days.
 * Manual scans always search.
 */
export function nextSearchAt(emptyStreak: number, intervalMinutes: number, now: Date): Date | null {
  if (emptyStreak < 2) return null;
  const wait = Math.min(MAX_BACKOFF_MS, intervalMinutes * 60_000 * 2 ** (emptyStreak - 1));
  return new Date(now.getTime() + wait);
}

type SearchStats = Database['public']['Tables']['search_stats']['Row'];

interface Job {
  platform: Platform;
  adapter: SourceAdapter;
  keyword: string;
  since: Date;
  ok: boolean;
  returned: number;
  kept: number;
  useful: number;
}

/**
 * Runs one scan for one workspace: fetch → dedupe → filter → AI score → store → alert.
 * Uses the service-role client; callers must have authorised the trigger already.
 */
export async function runScan(db: AdminClient, workspaceId: string, opts: ScanOptions): Promise<ScanSummary> {
  const now = opts.now ?? new Date();
  const getAdapter = opts.getAdapter ?? defaultGetAdapter;

  const { data: ws, error: wsErr } = await db
    .from('workspaces')
    .select('*, owner:profiles!workspaces_owner_id_fkey(plan, plan_status, plan_ends_at)')
    .eq('id', workspaceId)
    .single();
  if (wsErr || !ws) throw new Error(`Workspace ${workspaceId} not found: ${wsErr?.message}`);

  const owner = ws.owner as unknown as { plan: 'free' | 'pro' | 'agency'; plan_status: string; plan_ends_at: string | null };
  const limits = planLimits(effectivePlan(owner, now));

  // Create or claim the scan_run row.
  let scanRunId = opts.scanRunId;
  if (scanRunId) {
    await db.from('scan_runs').update({ status: 'running', started_at: now.toISOString() }).eq('id', scanRunId);
  } else {
    const { data: run, error } = await db
      .from('scan_runs')
      .insert({ workspace_id: workspaceId, trigger: opts.trigger, status: 'running', started_at: now.toISOString(), created_by: opts.createdBy ?? null })
      .select('id')
      .single();
    if (error || !run) throw new Error(`Could not create scan run: ${error?.message}`);
    scanRunId = run.id;
  }

  const errors: ScanSummary['errors'] = [];
  let fetched = 0;
  let matched = 0;
  let inserted = 0;
  let skipped = 0;
  const filtered: ScanSummary['filtered'] = {};

  try {
    const { data: kwRows } = await db.from('keywords').select('term, kind').eq('workspace_id', workspaceId);
    const includes = (kwRows ?? []).filter((k) => k.kind === 'include').map((k) => k.term).slice(0, limits.keywordsPerWorkspace);
    const excludes = (kwRows ?? []).filter((k) => k.kind === 'exclude').map((k) => k.term);

    // How each keyword has done on each platform. Optional: a scan still runs without it.
    const stats = new Map<string, SearchStats>();
    const statsKey = (platform: Platform, term: string) => `${platform}\u0000${term}`;
    try {
      const { data, error } = await db.from('search_stats').select('*').eq('workspace_id', workspaceId);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) stats.set(statsKey(r.platform, r.term), r);
    } catch (err) {
      console.error(`search_stats read failed for ${workspaceId}: ${(err as Error).message}`);
    }

    const platforms = (ws.platforms as Platform[]).filter((p) => limits.platforms.includes(p));
    let jobs: Job[] = [];
    for (const platform of platforms) {
      const adapter = getAdapter(platform);
      if (!adapter) {
        errors.push({ platform, provider: 'none', message: 'No data provider is configured for this platform' });
        continue;
      }
      for (const keyword of includes) {
        const st = stats.get(statsKey(platform, keyword));
        // Credits are only saved where searches cost something; free sources always run.
        const waiting = st?.next_search_at && new Date(st.next_search_at).getTime() - now.getTime() > SKIP_SLACK_MS;
        if (opts.trigger === 'schedule' && (adapter.cost ?? 0) > 0 && waiting) {
          skipped++;
          continue;
        }
        // Each search covers the time since it last ran, so a skipped search catches up later.
        let since = scanWindowStart(st?.last_searched_at ?? ws.last_scan_at, now);
        // Some providers surface posts late, so they get a wider window.
        if (adapter.minLookbackMs) since = new Date(Math.min(since.getTime(), now.getTime() - adapter.minLookbackMs));
        jobs.push({ platform, adapter, keyword, since, ok: false, returned: 0, kept: 0, useful: 0 });
      }
    }

    // Paid searches come out of the account owner's monthly allowance. If it runs short, the
    // searches that have been finding things go first; free sources always run.
    const paidCost = (list: Job[]) => list.reduce((n, j) => n + (j.adapter.cost ?? 0), 0);
    const paid = jobs.filter((j) => (j.adapter.cost ?? 0) > 0);
    const want = paidCost(paid);
    let reserved = 0;
    if (want > 0) {
      const { data: granted, error } = await db.rpc('reserve_searches', { p_user: ws.owner_id, p_want: want, p_limit: limits.searchesPerMonth });
      if (error) {
        // Fail open: a counter outage shouldn't stop scans. The next scan counts again.
        console.error(`reserve_searches failed for ${workspaceId}: ${error.message}`);
      } else {
        reserved = granted ?? 0;
        if (reserved < want) {
          const streak = (j: Job) => stats.get(statsKey(j.platform, j.keyword))?.empty_streak ?? 0;
          let budget = reserved;
          const keep = new Set<Job>();
          for (const j of [...paid].sort((a, b) => streak(a) - streak(b))) {
            const cost = j.adapter.cost ?? 0;
            if (cost <= budget) {
              keep.add(j);
              budget -= cost;
            }
          }
          const dropped = paid.filter((j) => !keep.has(j));
          jobs = jobs.filter((j) => (j.adapter.cost ?? 0) === 0 || keep.has(j));
          const names = [...new Set(dropped.map((j) => PLATFORM_META[j.platform].label))].join(', ');
          const resumes = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
          errors.push({
            platform: dropped[0].platform,
            provider: 'allowance',
            message: `This month's ${limits.searchesPerMonth.toLocaleString('en-US')} searches on the ${limits.name} plan are used up, so ${dropped.length} search${dropped.length === 1 ? '' : 'es'} on ${names} didn't run. They start again on ${resumes}. Free sources keep running.`,
          });
        }
      }
    }

    // 1. Fetch
    const found = new Map<string, { post: SourcePost; jobs: Job[]; inWindow: Job[] }>();
    await mapWithConcurrency(jobs, 4, async (job) => {
      try {
        const posts = await job.adapter.search({ query: job.keyword, since: job.since, limit: opts.perQueryLimit ?? 25, exclude: excludes });
        job.ok = true;
        job.returned = posts.length;
        fetched += posts.length;
        for (const post of posts) {
          const key = `${post.platform}:${post.externalId}`;
          const entry = found.get(key) ?? { post, jobs: [], inWindow: [] };
          entry.jobs.push(job);
          if (!post.postedAt || new Date(post.postedAt) >= job.since) entry.inWindow.push(job);
          found.set(key, entry);
        }
      } catch (err) {
        errors.push({ platform: job.platform, provider: job.adapter.provider, keyword: job.keyword, message: (err as Error).message.slice(0, 300) });
      }
    });

    // Searches that failed never reached the provider's meter, so give them back.
    const failed = paidCost(jobs.filter((j) => !j.ok && (j.adapter.cost ?? 0) > 0));
    if (reserved > 0 && failed > 0) {
      const { error } = await db.rpc('release_searches', { p_user: ws.owner_id, p_count: Math.min(failed, reserved) });
      if (error) console.error(`release_searches failed for ${workspaceId}: ${error.message}`);
    }

    // 2–3. Dedupe, then filter: time window, keywords, exclusions, and what kind of post it is.
    // Everything here is free; only what survives reaches the AI.
    const bump = (reason: ScanFilterReason) => (filtered[reason] = (filtered[reason] ?? 0) + 1);
    type Candidate = SourcePost & { matched: string[]; jobs: Job[] };
    const candidates: Candidate[] = [];
    for (const { post: p, inWindow } of found.values()) {
      if (inWindow.length === 0) {
        bump('old');
        continue;
      }
      const text = `${p.title ?? ''}\n${p.content}`;
      const hits = text.trim().length < 15 ? [] : matchedKeywords(text, includes);
      if (hits.length === 0) {
        bump('no_match');
        continue;
      }
      if (isExcluded(text, excludes) || isCommunityExcluded(p.community, ws.excluded_communities)) {
        bump('excluded');
        continue;
      }
      const verdict = assessPost(
        { title: p.title, content: p.content, community: p.community, hasLink: p.hasLink },
        { competitors: ws.competitors, subjectStems: hits.flatMap((k) => parseKeyword(k).subjectStems) },
      );
      if (!verdict.keep) {
        bump(verdict.reason);
        continue;
      }
      for (const j of inWindow) j.kept++;
      candidates.push({ ...p, matched: hits, jobs: inWindow });
    }

    // 4. Skip posts we already stored (saves AI cost on overlapping windows)
    const known = new Set<string>();
    for (const platform of new Set(candidates.map((c) => c.platform))) {
      const ids = candidates.filter((c) => c.platform === platform).map((c) => c.externalId);
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await db
          .from('signals')
          .select('external_id')
          .eq('workspace_id', workspaceId)
          .eq('platform', platform)
          .in('external_id', ids.slice(i, i + 200));
        for (const r of data ?? []) known.add(`${platform}:${r.external_id}`);
      }
    }
    const fresh = candidates.filter((c) => !known.has(`${c.platform}:${c.externalId}`));
    matched = fresh.length;

    // 5. AI scoring
    const offer: OfferProfile = {
      persona: ws.persona,
      productName: ws.product_name,
      offerSummary: ws.offer_summary,
      idealCustomer: ws.ideal_customer,
      painPoints: ws.pain_points,
      competitors: ws.competitors,
    };
    const toScore: PostToScore[] = fresh.map((c) => ({
      id: `${c.platform}:${c.externalId}`,
      platform: c.platform,
      title: c.title,
      content: c.content,
      community: c.community,
    }));
    const { results } = await scorePosts(offer, toScore);

    // A search was useful if it found a new post worth replying to (unscored counts, so an AI
    // outage doesn't make every search look empty).
    for (const c of fresh) {
      const score = results.get(`${c.platform}:${c.externalId}`)?.score;
      if (score === undefined || score === null || score >= ws.min_score) for (const j of c.jobs) j.useful++;
    }

    // 6. Store
    const rows = fresh.map((c) => {
      const s = results.get(`${c.platform}:${c.externalId}`);
      return {
        workspace_id: workspaceId,
        scan_run_id: scanRunId!,
        platform: c.platform,
        external_id: c.externalId,
        url: c.url,
        title: c.title,
        content: c.content.slice(0, 10_000),
        author_handle: c.authorHandle,
        author_name: c.authorName,
        author_url: c.authorUrl,
        author_avatar: c.authorAvatar,
        community: c.community,
        posted_at: c.postedAt,
        engagement: c.engagement,
        matched_keywords: c.matched,
        score: s?.score ?? null,
        intent: s?.intent ?? null,
        score_reason: s?.reason ?? null,
      };
    });
    const insertedRows: (AlertSignal & { score: number | null })[] = [];
    for (let i = 0; i < rows.length; i += 200) {
      const { data, error } = await db
        .from('signals')
        .upsert(rows.slice(i, i + 200), { onConflict: 'workspace_id,platform,external_id', ignoreDuplicates: true })
        .select('id, platform, title, content, url, score, score_reason, author_handle');
      if (error) throw new Error(`Saving signals failed: ${error.message}`);
      insertedRows.push(...((data ?? []) as AlertSignal[]));
    }
    inserted = insertedRows.length;

    await saveSearchStats(jobs, stats, includes);

    // 7. Alerts
    if (limits.alerts && ws.slack_webhook_url) {
      const hot = insertedRows.filter((r) => (r.score ?? 0) >= ws.alert_min_score).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      if (hot.length) {
        try {
          await sendWebhookAlert(ws.slack_webhook_url, ws.name, hot, `${env.siteUrl()}/app/${workspaceId}/inbox`);
          await db.from('signals').update({ alerted_at: now.toISOString() }).in('id', hot.map((h) => h.id));
        } catch (err) {
          errors.push({ platform: hot[0].platform, provider: 'alerts', message: `Alert delivery failed: ${(err as Error).message}` });
        }
      }
    }
  } catch (err) {
    errors.push({ platform: 'reddit', provider: 'pipeline', message: (err as Error).message });
    await finish('failed');
    throw err;
  }

  const sourceErrors = errors.filter((e) => !['none', 'alerts', 'allowance'].includes(e.provider));
  const status: ScanSummary['status'] =
    sourceErrors.length === 0 ? 'succeeded' : fetched > 0 ? 'partial' : 'failed';
  await finish(status);
  return { scanRunId: scanRunId!, status, fetched, matched, inserted, filtered, skipped, errors };

  async function saveSearchStats(ran: Job[], prior: Map<string, SearchStats>, terms: string[]) {
    try {
      const rows = ran
        .filter((j) => j.ok)
        .map((j) => {
          const prev = prior.get(`${j.platform}\u0000${j.keyword}`);
          const streak = j.useful > 0 ? 0 : (prev?.empty_streak ?? 0) + 1;
          const paid = (j.adapter.cost ?? 0) > 0;
          return {
            workspace_id: workspaceId,
            platform: j.platform,
            term: j.keyword,
            searches: (prev?.searches ?? 0) + 1,
            returned: (prev?.returned ?? 0) + j.returned,
            kept: (prev?.kept ?? 0) + j.kept,
            useful: (prev?.useful ?? 0) + j.useful,
            empty_streak: streak,
            last_searched_at: now.toISOString(),
            last_useful_at: j.useful > 0 ? now.toISOString() : (prev?.last_useful_at ?? null),
            next_search_at: paid ? (nextSearchAt(streak, limits.scanIntervalMinutes, now)?.toISOString() ?? null) : null,
            updated_at: new Date().toISOString(),
          };
        });
      if (rows.length) {
        const { error } = await db.from('search_stats').upsert(rows, { onConflict: 'workspace_id,platform,term' });
        if (error) throw new Error(error.message);
      }
      // Forget keywords that were removed, so adding one back starts fresh.
      for (const r of prior.values()) {
        if (!terms.includes(r.term)) await db.from('search_stats').delete().eq('workspace_id', workspaceId).eq('platform', r.platform).eq('term', r.term);
      }
    } catch (err) {
      console.error(`search_stats write failed for ${workspaceId}: ${(err as Error).message}`);
    }
  }

  async function finish(status: ScanSummary['status']) {
    const finishedAt = new Date();
    await db
      .from('scan_runs')
      .update({ status, finished_at: finishedAt.toISOString(), fetched, matched, inserted, filtered, skipped, errors })
      .eq('id', scanRunId!);
    await db
      .from('workspaces')
      .update({
        last_scan_at: now.toISOString(),
        next_scan_at: new Date(now.getTime() + limits.scanIntervalMinutes * 60_000).toISOString(),
        scan_lock_until: null,
      })
      .eq('id', workspaceId);
  }
}
