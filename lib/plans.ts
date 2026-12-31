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
  /** Scans run on their own every scanIntervalMinutes (while automatic scans are switched on). Free scans on demand. */
  automaticScans: boolean;
  manualScansPerMonth: number;
  /**
   * Paid searches a month, across all of the owner's workspaces. A search is one paid request
   * (a page of results) on Reddit, X or LinkedIn; searches with no results that cost nothing
   * don't count, and nor do Hacker News and Bluesky. When it runs out, those three platforms
   * pause until the 1st.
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
    scanIntervalMinutes: 24 * 60,
    automaticScans: false,
    manualScansPerMonth: 10,
    // 5 keywords × 3 paid platforms = 15 a scan; quiet keywords back off, so daily scans fit.
    searchesPerMonth: 300,
    platforms: ['reddit', 'twitter', 'linkedin', 'hackernews', 'bluesky'],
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
    automaticScans: true,
    manualScansPerMonth: 200,
    searchesPerMonth: 3000,
    platforms: ['reddit', 'twitter', 'linkedin', 'hackernews', 'bluesky'],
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
    automaticScans: true,
    manualScansPerMonth: 1000,
    searchesPerMonth: 15000,
    platforms: ['reddit', 'twitter', 'linkedin', 'hackernews', 'bluesky'],
    alerts: true,
    seats: 10,
  },
};

/**
 * The master switch for automatic (scheduled) scans. Off: scans run only when someone presses
 * Scan now, plus one when a workspace is created. Set NEXT_PUBLIC_AUTOMATIC_SCANS=on and
 * redeploy to turn them on; the schedulers keep calling and pick it up from then. Even then
 * only plans with `automaticScans` scan on their own (the database claims only those).
 */
export function automaticScans(): boolean {
  return process.env.NEXT_PUBLIC_AUTOMATIC_SCANS === 'on';
}

/** True when workspaces on this plan scan on their own right now. */
export function scansAutomatically(limits: Pick<PlanLimits, 'automaticScans'>): boolean {
  return automaticScans() && limits.automaticScans;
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
