import { aiMode, scorePosts, suggestSearchPlan, type OfferProfile, type Persona, type PostToScore, type ScoringExamples } from '@/lib/ai';
import { env } from '@/lib/env';
import { sendWebhookAlert, type AlertSignal } from '@/lib/notify';
import { effectivePlan, planLimits } from '@/lib/plans';
import { PLATFORM_META, type Platform } from '@/lib/platforms';
import { getAdapter as defaultGetAdapter, isAccountProblem, type SourceAdapter, type SourcePost } from '@/lib/sources';
import { notifyProviderProblem } from '@/lib/server/provider-health';
import { createProviderServices } from '@/lib/server/provider-services';
import type { AdminClient } from '@/lib/supabase/admin';
import type { Database, Json } from '@/lib/supabase/database.types';
import { mapWithConcurrency } from '@/lib/utils';
import { contentKeys } from './dedupe';
import { gigMatches, isCommunityExcluded, isCompetitorAccount, isExcluded, keywordMatches, matchTopics, normalize } from './matching';
import { assessListing, assessPost, type ScanFilterReason } from './quality';
import { finishPlan, gigBoardsFor, planAudience, planRoles, rulesPlan, storedPlan, type PlanInput, type SearchPlan } from './search-plan';

type ScanTrigger = Database['public']['Enums']['scan_trigger'];

export interface ScanOptions {
  trigger: ScanTrigger;
  scanRunId?: string;
  createdBy?: string | null;
  getAdapter?: (p: Platform) => SourceAdapter | null;
  now?: Date;
  perQueryLimit?: number;
  /** Ask the AI for a new search plan when the stored one is stale (default true). */
  buildPlan?: boolean;
  /** Called with every fetched post and what happened to it (the lead evaluation uses this). */
  onPost?: (post: SourcePost, outcome: ScanFilterReason | 'kept') => void;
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
  /** What the scan searched for. */
  plan: SearchPlan;
  /** The same counts for each platform. */
  byPlatform: Partial<Record<Platform, PlatformFunnel>>;
}

export interface PlatformFunnel {
  fetched: number;
  filtered: Partial<Record<ScanFilterReason, number>>;
  /** New posts sent to the AI. */
  scored: number;
  inserted: number;
}

const DAY_MS = 24 * 3600 * 1000;
const OVERLAP_MS = 2 * 3600 * 1000;
/**
 * How old a post can be and still be worth replying to. Software questions stay open for weeks;
 * a freelance gig is usually filled within days.
 */
export const MAX_AGE_DAYS: Record<Persona, number> = { saas: 30, agency: 21, freelancer: 14 };
/** Unscored posts (the AI was down) older than this aren't retried. */
const RESCORE_WINDOW_MS = 7 * DAY_MS;
/** The longest a scheduled scan waits before trying a quiet search again. */
const MAX_BACKOFF_MS = 6 * 24 * 3600 * 1000;
/** Scheduled runs drift by a few minutes; a search that is due within this is not skipped. */
const SKIP_SLACK_MS = 30 * 60 * 1000;

/**
 * Where a search starts: the persona's maximum age the first time a keyword is searched on a
 * platform, then the last search (with a little overlap).
 */
/**
 * For each keyword in order, the plan terms that no earlier keyword already has (compared
 * without case or punctuation). A keyword whose plan has no terms maps to an empty list.
 */
export function uniqueSearchTerms(keywords: readonly string[], topicOf: ReadonlyMap<string, { terms: readonly string[] }>): Map<string, string[]> {
  const taken = new Set<string>();
  const out = new Map<string, string[]>();
  for (const k of keywords) {
    const mine: string[] = [];
    for (const t of topicOf.get(k)?.terms ?? []) {
      const key = normalize(t);
      if (!key || taken.has(key)) continue;
      taken.add(key);
      mine.push(t);
    }
    out.set(k, mine);
  }
  return out;
}

export function scanWindowStart(lastSearchedAt: string | null, now: Date, maxAgeDays = 7): Date {
  const floor = now.getTime() - maxAgeDays * DAY_MS;
  if (!lastSearchedAt) return new Date(floor);
  return new Date(Math.max(floor, new Date(lastSearchedAt).getTime() - OVERLAP_MS));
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

/**
 * Orders paid searches for a short allowance: new searches first (they haven't had a chance),
 * then the most useful leads per credit spent, then the shortest run of empty searches.
 */
export function compareYield(a: Pick<SearchStats, 'searches' | 'useful' | 'credits_used' | 'empty_streak'> | undefined, b: typeof a): number {
  const score = (st: typeof a) => (!st || st.searches === 0 ? Infinity : st.useful / Math.max(st.credits_used, st.searches, 1));
  const sa = score(a);
  const sb = score(b);
  if (sa !== sb) return sa > sb ? -1 : 1;
  return (a?.empty_streak ?? 0) - (b?.empty_streak ?? 0);
}

/** Leads the business kept (saved, replied, won...) count as wanted; ones it archived unreplied, as not. */
const KEPT_STATUSES = ['saved', 'replied', 'conversation', 'won', 'lost'] as const;
/** Archived posts below this score taught nothing the AI didn't already think. */
const SKIPPED_MIN_SCORE = 50;

/**
 * What this business did with recent leads, as short texts for the scoring prompt: the AI scores
 * new posts like the ones it kept or skipped. Fails open: no examples if the read fails.
 */
export async function loadScoringExamples(db: AdminClient, workspaceId: string, max = 4): Promise<ScoringExamples> {
  const text = (r: { title: string | null; content: string }) => `${r.title ? `${r.title} — ` : ''}${r.content}`.replace(/\s+/g, ' ').trim().slice(0, 200);
  const [kept, skipped] = await Promise.all([
    db
      .from('signals')
      .select('title, content')
      .eq('workspace_id', workspaceId)
      .or(`status.in.(${KEPT_STATUSES.join(',')}),replied_at.not.is.null`)
      .order('updated_at', { ascending: false })
      .limit(max),
    db
      .from('signals')
      .select('title, content')
      .eq('workspace_id', workspaceId)
      .eq('status', 'archived')
      .is('replied_at', null)
      .gte('score', SKIPPED_MIN_SCORE)
      .order('updated_at', { ascending: false })
      .limit(max),
  ]);
  return { kept: (kept.data ?? []).map(text), skipped: (skipped.data ?? []).map(text) };
}

/**
 * Paid credits a search used: what its provider counted (searches with no results can be free),
 * or for providers that don't count, its whole reservation if it ran and nothing if it failed.
 */
export function usedCost(j: Pick<Job, 'adapter' | 'cost' | 'meter' | 'ok'>): number {
  if (j.cost <= 0) return 0;
  if (j.adapter.metered || j.meter.requests > 0) return Math.min(j.cost, (j.adapter.cost ?? 0) * j.meter.requests);
  return j.ok ? j.cost : 0;
}

interface Job {
  platform: Platform;
  adapter: SourceAdapter;
  keyword: string;
  since: Date;
  /** First search of this keyword on this platform: wider and deeper. */
  deep: boolean;
  round: number;
  /** Paid credits reserved for this search: the most it can use. */
  cost: number;
  /** Gig communities read with this search (one Reddit search a scan carries them). */
  gigBoards?: string[];
  /** Paid requests the search actually made, for providers that count them. */
  meter: { requests: number };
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
  const byPlatform: ScanSummary['byPlatform'] = {};
  const funnel = (p: Platform) => (byPlatform[p] ??= { fetched: 0, filtered: {}, scored: 0, inserted: 0 });
  let plan: SearchPlan = rulesPlan({ persona: ws.persona as Persona, keywords: [] }, now);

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

    const persona = ws.persona as Persona;
    const maxAgeDays = MAX_AGE_DAYS[persona] ?? 21;
    const oldest = now.getTime() - maxAgeDays * DAY_MS;
    const offer: OfferProfile = {
      persona,
      productName: ws.product_name,
      offerSummary: ws.offer_summary,
      idealCustomer: ws.ideal_customer,
      painPoints: ws.pain_points,
      competitors: ws.competitors,
      serviceArea: ws.service_area,
      notOffered: ws.not_offered,
    };
    plan = await loadPlan(offer, includes, ws.search_plan, opts.buildPlan ?? true);
    const topicOf = new Map(plan.topics.map((t) => [t.keyword, t]));
    // Which competitors each keyword searches for: the ones it names. Competitors no keyword
    // names go with the keywords that name some, or with the first keyword.
    const competitorsOf = new Map<string, string[]>();
    for (const k of includes) {
      const nk = normalize(k);
      competitorsOf.set(k, plan.competitors.filter((c) => nk.includes(normalize(c))));
    }
    const unnamed = plan.competitors.filter((c) => ![...competitorsOf.values()].some((list) => list.includes(c)));
    if (unnamed.length && includes.length) {
      const named = includes.filter((k) => competitorsOf.get(k)!.length > 0);
      const hosts = named.length ? named : [includes[0]];
      unnamed.forEach((c, i) => competitorsOf.get(hosts[i % hosts.length])!.push(c));
    }

    // Keywords often share terms ("product designer" under four of them). Each keyword searches
    // only the terms no earlier keyword searches, so the same query isn't paid for twice; a
    // keyword left with nothing new to search (no terms, no competitors) is skipped. Matching
    // still uses every keyword's full terms.
    const searchTermsOf = uniqueSearchTerms(includes, topicOf);
    const searched = includes.filter((k) => !topicOf.get(k)?.terms.length || searchTermsOf.get(k)!.length > 0 || competitorsOf.get(k)!.length > 0);
    const audience = planAudience(plan, offer);
    const roles = planRoles(plan, { persona });

    const platforms = (ws.platforms as Platform[]).filter((p) => limits.platforms.includes(p));
    let jobs: Job[] = [];
    for (const platform of platforms) {
      const adapter = getAdapter(platform);
      if (!adapter) {
        errors.push({ platform, provider: 'none', message: 'No data provider is configured for this platform' });
        continue;
      }
      // A source whose one search covers every keyword (company news) runs once, under the first.
      // One with a cap on searches a scan takes the keywords searched longest ago first.
      const lastSearched = (k: string) => stats.get(statsKey(platform, k))?.last_searched_at ?? '';
      const candidates = adapter.scope === 'workspace' ? searched.slice(0, 1) : adapter.maxSearchesPerScan ? [...searched].sort((a, b) => lastSearched(a).localeCompare(lastSearched(b))) : searched;
      let taken = 0;
      for (const keyword of candidates) {
        if (adapter.maxSearchesPerScan && taken >= adapter.maxSearchesPerScan) break;
        const st = stats.get(statsKey(platform, keyword));
        // Credits are only saved where searches cost something; free sources always run.
        const waiting = st?.next_search_at && new Date(st.next_search_at).getTime() - now.getTime() > SKIP_SLACK_MS;
        if (opts.trigger === 'schedule' && (adapter.cost ?? 0) > 0 && waiting) {
          skipped++;
          continue;
        }
        // The first search of a keyword on a platform reaches back as far as a lead stays useful.
        // After that each search covers the time since it last ran, so a skipped search catches up.
        // A new plan (new keywords or offer) gets a deep search too.
        const deep = !st?.last_searched_at || new Date(st.last_searched_at) < new Date(plan.builtAt);
        let since = scanWindowStart(deep ? null : st!.last_searched_at, now, maxAgeDays);
        // Some providers surface posts late, so they get a wider window.
        if (adapter.minLookbackMs) since = new Date(Math.max(oldest, Math.min(since.getTime(), now.getTime() - adapter.minLookbackMs)));
        const cost = (adapter.cost ?? 0) * (adapter.requests?.({ deep, persona }) ?? 1);
        jobs.push({ platform, adapter, keyword, since, deep, round: st?.searches ?? 0, cost, meter: { requests: 0 }, ok: false, returned: 0, kept: 0, useful: 0 });
        taken++;
      }
      // Service businesses also read the newest "[Hiring]" posts of gig boards, once a scan,
      // with the first Reddit search that runs.
      const boards = platform === 'reddit' ? gigBoardsFor(persona, plan.subreddits) : [];
      const host = boards.length ? jobs.find((j) => j.platform === platform) : undefined;
      if (host) {
        host.gigBoards = boards;
        host.cost = (adapter.cost ?? 0) * (adapter.requests?.({ deep: host.deep, gigBoards: boards, persona }) ?? 1);
      }
    }

    // Paid searches come out of the account owner's monthly allowance. If it runs short, the
    // searches that have been finding things go first; free sources always run.
    const paidCost = (list: Job[]) => list.reduce((n, j) => n + j.cost, 0);
    const paid = jobs.filter((j) => j.cost > 0);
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
          let budget = reserved;
          const keep = new Set<Job>();
          for (const j of [...paid].sort((a, b) => compareYield(stats.get(statsKey(a.platform, a.keyword)), stats.get(statsKey(b.platform, b.keyword))))) {
            if (j.cost <= budget) {
              keep.add(j);
              budget -= j.cost;
            }
          }
          const dropped = paid.filter((j) => !keep.has(j));
          jobs = jobs.filter((j) => j.cost === 0 || keep.has(j));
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

    // The free checks a post must pass before anything is paid for it (the AI, or the next page
    // of results): null when it could be a lead, otherwise why not.
    type Match = NonNullable<ReturnType<typeof matchTopics>>;
    const screen = (p: SourcePost): { reason: ScanFilterReason } | { match: Match } => {
      if (PLATFORM_META[p.platform].outreach) return screenListing(p);
      const text = `${p.title ?? ''}\n${p.content}`;
      let match = text.trim().length < 15 ? null : matchTopics(text, plan.topics, plan.competitors);
      // A comment can be about the video without naming its subject ("which of these is best
      // for a team of 5?"): it matches through the video, and any request in it counts.
      let throughContext = false;
      if (p.context && (!match || (match.keywords.length === 0 && match.competitors.length === 0)) && p.content.trim().length >= 15) {
        match = matchTopics(p.context, plan.topics, plan.competitors);
        throughContext = true;
      }
      // A gig-board request names what it needs in its own words ("logo for my bakery").
      if (match && p.via === 'gig-board' && match.keywords.length === 0 && match.competitors.length === 0) match = gigMatches(text, plan.topics);
      if (!match || (match.keywords.length === 0 && match.competitors.length === 0)) return { reason: 'no_match' };
      if (isExcluded(text, excludes) || isCommunityExcluded(p.community, ws.excluded_communities)) return { reason: 'excluded' };
      if (isCompetitorAccount(p.authorHandle, p.authorName, plan.competitors)) return { reason: 'seller' };
      const verdict = assessPost(
        { title: p.title, content: p.content, community: p.community, hasLink: p.hasLink },
        { competitors: match.competitors, subjectStems: throughContext ? undefined : match.stems, persona },
      );
      return verdict.keep ? { match } : { reason: verdict.reason };
    };
    // Job listings must be for the work the business does; news must be about a company at a
    // moment it needs help. Neither is a request, so the buyer checks don't apply.
    const screenListing = (p: SourcePost): { reason: ScanFilterReason } | { match: Match } => {
      const text = `${p.title ?? ''}\n${p.content}`;
      if (isExcluded(text, excludes) || isCommunityExcluded(p.community, ws.excluded_communities)) return { reason: 'excluded' };
      if (isCompetitorAccount(p.authorHandle, p.authorName, plan.competitors)) return { reason: 'seller' };
      let match: Match;
      if (p.platform === 'jobs') {
        // The role is in the title; descriptions name every skill under the sun. Searches are by
        // role, so a listing matches a role, or failing that a keyword's terms.
        const role = roles.find((r) => keywordMatches(p.title ?? '', r));
        match = role ? { keywords: [role], competitors: [], stems: [] } : matchTopics(p.title ?? '', plan.topics, []);
        if (match.keywords.length === 0) return { reason: 'no_match' };
      } else {
        const found = audience.filter((a) => normalize(text).includes(normalize(a)));
        match = { keywords: found.length ? found : ['company news'], competitors: [], stems: [] };
      }
      const verdict = assessListing({ platform: p.platform === 'jobs' ? 'jobs' : 'news', title: p.title, authorName: p.authorName, persona });
      return verdict.keep ? { match } : { reason: verdict.reason };
    };
    // Another page is worth paying for only if this one had a post that could be a lead.
    const worthMore = (posts: SourcePost[]) => posts.some((p) => (!p.postedAt || Date.parse(p.postedAt) >= oldest) && 'match' in screen(p));
    const services = createProviderServices(db);

    // 1. Fetch
    const found = new Map<string, { post: SourcePost; jobs: Job[]; inWindow: Job[] }>();
    // Providers that refused the account (out of balance, bad key): the operator is emailed.
    const refused = new Map<string, number>();
    await mapWithConcurrency(jobs, 4, async (job) => {
      try {
        const topic = topicOf.get(job.keyword);
        const posts = await job.adapter.search({
          query: job.keyword,
          terms: topic?.terms.length ? searchTermsOf.get(job.keyword) : topic?.terms,
          competitors: competitorsOf.get(job.keyword) ?? [],
          communities: plan!.subreddits,
          persona,
          deep: job.deep,
          round: job.round,
          since: job.since,
          limit: opts.perQueryLimit ?? 25,
          exclude: excludes,
          gigBoards: job.gigBoards,
          audience,
          roles,
          location: ws.service_area,
          meter: job.meter,
          worthMore,
          services,
        });
        job.ok = true;
        job.returned = posts.length;
        fetched += posts.length;
        funnel(job.platform).fetched += posts.length;
        for (const post of posts) {
          const key = `${post.platform}:${post.externalId}`;
          const entry = found.get(key) ?? { post, jobs: [], inWindow: [] };
          entry.jobs.push(job);
          // A post we haven't seen is worth reading until it's too old to reply to.
          if (!post.postedAt || new Date(post.postedAt).getTime() >= oldest) entry.inWindow.push(job);
          found.set(key, entry);
        }
      } catch (err) {
        errors.push({ platform: job.platform, provider: job.adapter.provider, keyword: job.keyword, message: (err as Error).message.slice(0, 300) });
        if (isAccountProblem(err) && err.status) refused.set(err.provider, err.status);
      }
    });
    for (const [provider, status] of refused) {
      await notifyProviderProblem(db, provider, status).catch((err) => console.error('[scan] provider warning failed', (err as Error).message));
    }
    await services.finish().catch((err) => console.error('[scan] usage record failed', (err as Error).message));

    // Give back what wasn't used: searches that failed never reached the provider's meter, and
    // a search that stopped at its first page used less than its reservation.
    const unused = jobs.reduce((n, j) => n + (j.cost - usedCost(j)), 0);
    if (reserved > 0 && unused > 0) {
      const { error } = await db.rpc('release_searches', { p_user: ws.owner_id, p_count: Math.min(unused, reserved) });
      if (error) console.error(`release_searches failed for ${workspaceId}: ${error.message}`);
    }

    // 2–3. Dedupe, then filter: time window, keywords, exclusions, and what kind of post it is.
    // Everything here is free; only what survives reaches the AI.
    let current: SourcePost | null = null;
    const bump = (reason: ScanFilterReason, platform: Platform) => {
      if (current) opts.onPost?.(current, reason);
      filtered[reason] = (filtered[reason] ?? 0) + 1;
      const f = funnel(platform).filtered;
      f[reason] = (f[reason] ?? 0) + 1;
    };
    type Candidate = SourcePost & { matched: string[]; jobs: Job[]; key: string; keys: string[]; alsoIn: string[] };
    const byKey = new Map<string, Candidate>();
    for (const { post: p, inWindow } of found.values()) {
      current = p;
      if (inWindow.length === 0) {
        bump('old', p.platform);
        continue;
      }
      const verdict = screen(p);
      if ('reason' in verdict) {
        bump(verdict.reason, p.platform);
        continue;
      }
      const { match } = verdict;
      // The same text posted in several communities, or again later, is one lead.
      const keys = contentKeys(p);
      const twin = keys.map((k) => byKey.get(k)).find(Boolean);
      if (twin) {
        for (const k of keys) if (!byKey.has(k)) byKey.set(k, twin);
        bump('duplicate', p.platform);
        if (p.community && p.community !== twin.community && !twin.alsoIn.includes(p.community)) twin.alsoIn.push(p.community);
        for (const j of inWindow) if (!twin.jobs.includes(j)) twin.jobs.push(j);
        continue;
      }
      const candidate: Candidate = { ...p, matched: [...match.keywords, ...match.competitors], jobs: [...inWindow], key: keys[0], keys, alsoIn: [] };
      for (const k of keys) byKey.set(k, candidate);
      opts.onPost?.(p, 'kept');
    }
    current = null;
    const candidates = [...new Set(byKey.values())];
    for (const c of candidates) for (const j of c.jobs) j.kept++;

    // 4. Skip posts we already stored, by id or by text (saves AI cost on overlapping windows)
    const known = new Set<string>();
    const knownKeys = new Set<string>();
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
    const keys = [...new Set(candidates.flatMap((c) => c.keys))];
    for (let i = 0; i < keys.length; i += 200) {
      const { data } = await db.from('signals').select('content_key').eq('workspace_id', workspaceId).in('content_key', keys.slice(i, i + 200));
      for (const r of data ?? []) if (r.content_key) knownKeys.add(r.content_key);
    }
    const fresh = candidates.filter((c) => {
      if (known.has(`${c.platform}:${c.externalId}`)) return false;
      if (c.keys.some((k) => knownKeys.has(k))) {
        bump('duplicate', c.platform);
        return false;
      }
      return true;
    });
    matched = fresh.length;
    for (const c of fresh) funnel(c.platform).scored++;

    // 5. AI scoring, with posts an earlier scan couldn't score.
    const { data: unscored } = await db
      .from('signals')
      .select('id, platform, title, content, community')
      .eq('workspace_id', workspaceId)
      .is('score', null)
      .gte('created_at', new Date(now.getTime() - RESCORE_WINDOW_MS).toISOString())
      .limit(60);
    const toScore: PostToScore[] = [
      ...fresh.map((c) => ({ id: `${c.platform}:${c.externalId}`, platform: c.platform, title: c.title, content: c.content, community: c.community })),
      ...(unscored ?? []).map((r) => ({ id: `retry:${r.id}`, platform: r.platform, title: r.title, content: r.content, community: r.community })),
    ];
    const examples = toScore.length ? await loadScoringExamples(db, workspaceId) : undefined;
    const { results } = await scorePosts(offer, toScore, examples);
    for (const r of unscored ?? []) {
      const s = results.get(`retry:${r.id}`);
      if (!s) continue;
      await db.from('signals').update({ score: s.score, intent: s.intent, score_reason: s.reason, details: s.details ?? {} }).eq('id', r.id);
    }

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
        content_key: c.key,
        also_in: c.alsoIn,
        score: s?.score ?? null,
        intent: s?.intent ?? null,
        score_reason: s?.reason ?? null,
        details: s?.details ?? {},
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
    for (const r of insertedRows) funnel(r.platform).inserted++;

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
  return { scanRunId: scanRunId!, status, fetched, matched, inserted, filtered, skipped, errors, plan, byPlatform };

  /** The stored plan if it is current; otherwise a new one, saved for next time. */
  async function loadPlan(offer: OfferProfile, keywords: string[], stored: unknown, useAi: boolean): Promise<SearchPlan> {
    const input: PlanInput = { ...offer, keywords };
    const ai = useAi && aiMode() === 'gemini';
    const current = storedPlan(stored, input, ai);
    if (current) return current;
    const next = finishPlan(ai ? await suggestSearchPlan(offer, keywords) : null, input, now);
    const { error } = await db.from('workspaces').update({ search_plan: next as unknown as Json }).eq('id', workspaceId);
    if (error) console.error(`search_plan save failed for ${workspaceId}: ${error.message}`);
    return next;
  }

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
            credits_used: (prev?.credits_used ?? 0) + usedCost(j),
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
      .update({ status, finished_at: finishedAt.toISOString(), fetched, matched, inserted, filtered, skipped, errors, by_platform: byPlatform as NonNullable<Json> })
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
