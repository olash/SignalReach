import { createHash } from 'node:crypto';
import { NOT_PERMANENT } from '@/lib/pipeline/quality';
import { htmlToText, str, toIso } from './http';
import { HOUR, LURKAPI, lurkGet } from './lurkapi';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// Hiring signals: LinkedIn job listings through LurkAPI. A company hiring for the work a
// business does is a lead: a contract role is one a freelancer can take, and an agency can
// deliver the work or cover it until the hire starts. The search plan names the job titles
// ("brand designer", not the keyword "looking for a branding agency", which finds jobs at
// agencies). One search a scan covers every keyword: a few roles (1 credit and 10 listings
// each), in turn from scan to scan, and details (1 credit each, with the employment type and
// description) only for listings that pass the free checks.

interface LurkJob {
  id?: string | number;
  url?: string;
  title?: string;
  company?: { name?: string; url?: string; logo?: string } | string;
  location?: string;
  listedAt?: string;
}

interface LurkJobDetails {
  description?: string;
  employmentType?: string;
  seniority?: string;
}

const PAGE = 10;
/** Roles searched, and paid job details read, a scan. */
export const ROLES_PER_SCAN = 3;
const DETAILS_PER_SCAN = 3;


/** A service area that names a place LinkedIn can search ("London", "Lagos, Nigeria"), not "remote". */
export function jobLocation(area: string | null | undefined): string | undefined {
  const a = (area ?? '').trim();
  if (!a || a.length > 40 || /\b(remote|anywhere|worldwide|global|online|international|everywhere)\b/i.test(a)) return undefined;
  return a;
}

export function datePosted(since: Date, now = Date.now()): 'past-24h' | 'past-week' | 'past-month' {
  const hours = (now - since.getTime()) / 36e5;
  if (hours <= 24) return 'past-24h';
  if (hours <= 24 * 7) return 'past-week';
  return 'past-month';
}

/**
 * The job titles to search this scan, taking turns when there are more than fit. A freelancer
 * asks for contract roles; an agency or software company sees every role in its field.
 */
export function jobsQueries(p: Pick<SearchParams, 'roles' | 'persona' | 'round'>): string[] {
  const roles = [...new Set(p.roles ?? [])];
  const start = roles.length > ROLES_PER_SCAN ? ((p.round ?? 0) * ROLES_PER_SCAN) % roles.length : 0;
  const picked = Array.from({ length: Math.min(ROLES_PER_SCAN, roles.length) }, (_, i) => roles[(start + i) % roles.length]);
  return picked.map((r) => (p.persona === 'freelancer' ? `${r} contract` : r));
}

function companyOf(j: LurkJob): { name: string | null; url: string | null; logo: string | null } {
  if (typeof j.company === 'string') return { name: str(j.company), url: null, logo: null };
  return { name: str(j.company?.name), url: str(j.company?.url), logo: str(j.company?.logo) };
}

export function mapJob(j: LurkJob, details?: LurkJobDetails | null): SourcePost | null {
  const title = str(j.title);
  const url = str(j.url);
  const id = str(j.id === undefined ? undefined : String(j.id)) ?? (url ? createHash('sha1').update(url).digest('hex').slice(0, 16) : null);
  if (!title || !id) return null;
  const company = companyOf(j);
  const location = str(j.location);
  const type = str(details?.employmentType);
  const description = details?.description ? htmlToText(details.description).slice(0, 1500) : '';
  const head = `${company.name ?? 'A company'} is hiring: ${title}${location ? ` (${location})` : ''}.${type ? ` ${type}.` : ''}`;
  return {
    platform: 'jobs',
    externalId: id,
    url: url ?? `https://www.linkedin.com/jobs/view/${encodeURIComponent(id)}/`,
    title,
    content: description ? `${head}\n\n${description}` : head,
    authorHandle: company.name,
    authorName: company.name,
    authorUrl: company.url,
    authorAvatar: company.logo,
    community: location,
    postedAt: toIso(j.listedAt),
    engagement: {},
  };
}

/** One adapter per scan, so the details allowance covers the whole scan. */
export function createJobsAdapter(): SourceAdapter {
  let detailsLeft = DETAILS_PER_SCAN;
  return {
    platform: 'jobs',
    provider: LURKAPI,
    cost: 1,
    metered: true,
    scope: 'workspace',
    // A page of listings a role (two on a first scan) and a few listings' details.
    requests: ({ deep }) => ROLES_PER_SCAN * (deep ? 2 : 1) + DETAILS_PER_SCAN,
    async search(p: SearchParams) {
      const location = jobLocation(p.location);
      const window = datePosted(p.since);
      const listings: LurkJob[] = [];
      const seen = new Set<string>();
      for (const query of jobsQueries(p)) {
        let cursor: string | undefined;
        for (let page = 0; page < (p.deep ? 2 : 1); page++) {
          const { data } = await lurkGet<{ jobs?: LurkJob[]; cursor?: string }>('/v1/linkedin/jobs/search', { query, location, datePosted: window, cursor }, 6 * HOUR, p);
          const jobs = data?.jobs ?? [];
          for (const j of jobs) {
            const key = str(j.id === undefined ? undefined : String(j.id)) ?? str(j.url) ?? '';
            if (key && seen.has(key)) continue;
            seen.add(key);
            listings.push(j);
          }
          cursor = str(data?.cursor) ?? undefined;
          const posts = jobs.map((j) => mapJob(j)).filter((x): x is SourcePost => x !== null);
          if (!cursor || jobs.length < PAGE || (p.worthMore && !p.worthMore(posts))) break;
        }
      }

      // Check before paying for details: the listing must pass the free checks on its title,
      // and roles that aren't permanent hires go first.
      const posts = listings.map((j) => ({ j, post: mapJob(j) })).filter((x): x is { j: LurkJob; post: SourcePost } => x.post !== null);
      const worth = posts.filter((x) => !p.worthMore || p.worthMore([x.post]));
      worth.sort((a, b) => Number(NOT_PERMANENT.test(b.post.title ?? '')) - Number(NOT_PERMANENT.test(a.post.title ?? '')));
      const detailed = new Map<LurkJob, LurkJobDetails | null>();
      for (const { j, post } of worth) {
        if (detailsLeft <= 0) break;
        detailsLeft--;
        // Listings don't change: details are reused for a week.
        const { data } = await lurkGet<LurkJobDetails>('/v1/linkedin/job', { url: post.url ?? post.externalId }, 7 * 24 * HOUR, p).catch(() => ({ data: null }));
        detailed.set(j, data);
      }
      return posts.map(({ j, post }) => (detailed.get(j) ? (mapJob(j, detailed.get(j)) ?? post) : post));
    },
  };
}
