import { scorePosts, type OfferProfile, type PostToScore } from '@/lib/ai';
import { env } from '@/lib/env';
import { sendWebhookAlert, type AlertSignal } from '@/lib/notify';
import { effectivePlan, planLimits } from '@/lib/plans';
import type { Platform } from '@/lib/platforms';
import { getAdapter as defaultGetAdapter, type SourceAdapter, type SourcePost } from '@/lib/sources';
import type { AdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import { mapWithConcurrency } from '@/lib/utils';
import { isCommunityExcluded, isExcluded, matchedKeywords } from './matching';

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
  errors: { platform: Platform; provider: string; keyword?: string; message: string }[];
}

const MAX_LOOKBACK_MS = 7 * 24 * 3600 * 1000;
const OVERLAP_MS = 2 * 3600 * 1000;

export function scanWindowStart(lastScanAt: string | null, now: Date): Date {
  const floor = now.getTime() - MAX_LOOKBACK_MS;
  if (!lastScanAt) return new Date(floor);
  return new Date(Math.max(floor, new Date(lastScanAt).getTime() - OVERLAP_MS));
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

  try {
    const { data: kwRows } = await db.from('keywords').select('term, kind').eq('workspace_id', workspaceId);
    const includes = (kwRows ?? []).filter((k) => k.kind === 'include').map((k) => k.term).slice(0, limits.keywordsPerWorkspace);
    const excludes = (kwRows ?? []).filter((k) => k.kind === 'exclude').map((k) => k.term);

    const since = scanWindowStart(ws.last_scan_at, now);
    const platforms = (ws.platforms as Platform[]).filter((p) => limits.platforms.includes(p));
    const jobs: { platform: Platform; adapter: SourceAdapter; keyword: string }[] = [];
    // Some providers surface posts late, so they get a wider window than "since the last scan".
    const windowStart = new Map<Platform, Date>();
    for (const platform of platforms) {
      const adapter = getAdapter(platform);
      if (!adapter) {
        errors.push({ platform, provider: 'none', message: 'No data provider is configured for this platform' });
        continue;
      }
      const start = adapter.minLookbackMs
        ? new Date(Math.min(since.getTime(), now.getTime() - adapter.minLookbackMs))
        : since;
      windowStart.set(platform, start);
      for (const keyword of includes) jobs.push({ platform, adapter, keyword });
    }

    // 1. Fetch
    const raw: SourcePost[] = [];
    await mapWithConcurrency(jobs, 4, async (job) => {
      try {
        const posts = await job.adapter.search({ query: job.keyword, since: windowStart.get(job.platform) ?? since, limit: opts.perQueryLimit ?? 25 });
        raw.push(...posts);
      } catch (err) {
        errors.push({ platform: job.platform, provider: job.adapter.provider, keyword: job.keyword, message: (err as Error).message.slice(0, 300) });
      }
    });
    fetched = raw.length;

    // 2. Dedupe within this run
    const unique = new Map<string, SourcePost>();
    for (const p of raw) unique.set(`${p.platform}:${p.externalId}`, p);

    // 3. Filter: time window, keywords, exclusions
    type Candidate = SourcePost & { matched: string[] };
    const candidates: Candidate[] = [];
    for (const p of unique.values()) {
      if (p.postedAt && new Date(p.postedAt) < (windowStart.get(p.platform) ?? since)) continue;
      const text = `${p.title ?? ''}\n${p.content}`;
      if (text.trim().length < 15) continue;
      const hits = matchedKeywords(text, includes);
      if (hits.length === 0) continue;
      if (isExcluded(text, excludes)) continue;
      if (isCommunityExcluded(p.community, ws.excluded_communities)) continue;
      candidates.push({ ...p, matched: hits });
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

  const sourceErrors = errors.filter((e) => e.provider !== 'none' && e.provider !== 'alerts');
  const status: ScanSummary['status'] =
    sourceErrors.length === 0 ? 'succeeded' : fetched > 0 ? 'partial' : 'failed';
  await finish(status);
  return { scanRunId: scanRunId!, status, fetched, matched, inserted, errors };

  async function finish(status: ScanSummary['status']) {
    const finishedAt = new Date();
    await db
      .from('scan_runs')
      .update({ status, finished_at: finishedAt.toISOString(), fetched, matched, inserted, errors })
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
