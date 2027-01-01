import type { Platform } from './platforms';

export type PlanTier = 'free' | 'pro' | 'agency';

export interface PlanLimits {
  name: string;
  priceMonthly: number;
  tagline: string;
  workspaces: number;
  keywordsPerWorkspace: number;
  draftsPerMonth: number;
  /** Minutes between automatic scans. */
  scanIntervalMinutes: number;
  /**
   * Automatic scans every scanIntervalMinutes: 'always' (Free, every 3 days) or 'toggle' (Pro and
   * Agency, daily, when the workspace's "Scan automatically" setting is on; off by default).
   * The database's claim_due_workspaces applies the same rule.
   */
  automaticScans: 'always' | 'toggle';
  manualScansPerMonth: number;
  /**
   * Paid searches a month, across all of the owner's workspaces. A search is one paid request
   * (a page of results) on Reddit, X, LinkedIn, YouTube, hiring signals or company news;
   * searches with no results that cost nothing don't count, and nor do Hacker News and Bluesky.
   * When it runs out, the paid platforms pause until the 1st.
   */
  searchesPerMonth: number;
  platforms: Platform[];
  alerts: boolean;
  seats: number;
}

export const PLANS: Record<PlanTier, PlanLimits> = {
  free: {
    name: 'Free',
    priceMonthly: 0,
    tagline: 'See if your market is talking.',
    workspaces: 1,
    keywordsPerWorkspace: 5,
    draftsPerMonth: 15,
    scanIntervalMinutes: 3 * 24 * 60,
    automaticScans: 'always',
    manualScansPerMonth: 10,
    // 5 keywords × 3 paid platforms = 15 a scan; quiet keywords back off, so daily scans fit.
    searchesPerMonth: 300,
    platforms: ['reddit', 'twitter', 'linkedin', 'hackernews', 'bluesky', 'youtube'],
    alerts: false,
    seats: 1,
  },
  pro: {
    name: 'Pro',
    priceMonthly: 29,
    tagline: 'A steady stream of warm conversations.',
    workspaces: 3,
    keywordsPerWorkspace: 25,
    draftsPerMonth: 250,
    scanIntervalMinutes: 24 * 60,
    automaticScans: 'toggle',
    manualScansPerMonth: 200,
    searchesPerMonth: 3000,
    platforms: ['reddit', 'twitter', 'linkedin', 'hackernews', 'bluesky', 'youtube', 'jobs', 'news'],
    alerts: true,
    seats: 1,
  },
  agency: {
    name: 'Agency',
    priceMonthly: 79,
    tagline: 'Run listening for every client.',
    workspaces: 25,
    keywordsPerWorkspace: 50,
    draftsPerMonth: 1000,
    scanIntervalMinutes: 24 * 60,
    automaticScans: 'toggle',
    manualScansPerMonth: 1000,
    searchesPerMonth: 15000,
    platforms: ['reddit', 'twitter', 'linkedin', 'hackernews', 'bluesky', 'youtube', 'jobs', 'news'],
    alerts: true,
    seats: 10,
  },
};

/**
 * The emergency off switch for automatic (scheduled) scans. Set NEXT_PUBLIC_AUTOMATIC_SCANS=off
 * and redeploy to pause them all: the schedulers keep calling and claim nothing, and Scan now
 * still works. Otherwise each plan's rule applies (see `automaticScans` on PlanLimits).
 */
export function automaticScans(): boolean {
  return process.env.NEXT_PUBLIC_AUTOMATIC_SCANS !== 'off';
}

/** True when this workspace scans on its own: Free always, paid plans when its setting is on. */
export function scansAutomatically(limits: Pick<PlanLimits, 'automaticScans'>, autoScan = false): boolean {
  return automaticScans() && (limits.automaticScans === 'always' || autoScan);
}

export function planLimits(plan: PlanTier | null | undefined): PlanLimits {
  return PLANS[plan ?? 'free'] ?? PLANS.free;
}

/** Mirrors the SQL `effective_plan` function so server code and the database agree. */
export function effectivePlan(
  p: { plan: PlanTier; plan_status: string; plan_ends_at: string | null },
  now: Date = new Date(),
): PlanTier {
  if (p.plan === 'free') return 'free';
  if (['active', 'on_trial', 'past_due'].includes(p.plan_status)) return p.plan;
  if (p.plan_status === 'cancelled' && p.plan_ends_at && new Date(p.plan_ends_at) > now) return p.plan;
  return 'free';
}

export function describeInterval(minutes: number): string {
  if (minutes < 60) return `every ${minutes} min`;
  if (minutes === 60) return 'hourly';
  if (minutes < 24 * 60) return `every ${minutes / 60} hours`;
  if (minutes === 24 * 60) return 'daily';
  return `every ${Math.round(minutes / (24 * 60))} days`;
}
