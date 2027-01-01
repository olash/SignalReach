import { env } from '@/lib/env';
import { parseKeyword } from '@/lib/pipeline/matching';
import { fetchJson, num, str, toIso } from './http';
import { LURKAPI, lurkGet } from './lurkapi';
import { paidGet } from './paid';
import type { Persona } from '@/lib/ai/types';
import { bareName, hasDomain, isSingleWord, joinWithin, quote } from './queries';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

/** Shape of a Reddit post (`t3` thing). Both the official API and most resellers return it. */
interface RedditPost {
  id?: string;
  name?: string;
  title?: string;
  selftext?: string;
  body?: string;
  author?: string;
  subreddit?: string;
  subreddit_name_prefixed?: string;
  permalink?: string;
  url?: string;
  created_utc?: number;
  created?: number;
  score?: number;
  ups?: number;
  num_comments?: number;
  over_18?: boolean;
  stickied?: boolean;
}

export function mapRedditPost(p: RedditPost): SourcePost | null {
  const id = str(p.id) ?? str(p.name)?.replace(/^t3_/, '') ?? null;
  const title = str(p.title);
  const body = str(p.selftext) ?? str(p.body);
  if (!id || (!title && !body)) return null;
  if (p.over_18 || p.stickied) return null;
  if (body === '[removed]' || body === '[deleted]') return null;
  const author = str(p.author);
  const sub = str(p.subreddit) ?? str(p.subreddit_name_prefixed)?.replace(/^r\//, '') ?? null;
  const permalink = str(p.permalink);
  return {
    platform: 'reddit',
    externalId: id,
    url: permalink ? `https://www.reddit.com${permalink.startsWith('/') ? '' : '/'}${permalink}` : str(p.url),
    title,
    content: body ?? title ?? '',
    authorHandle: author,
    authorName: author,
    authorUrl: author && author !== '[deleted]' ? `https://www.reddit.com/user/${author}` : null,
    authorAvatar: null,
    community: sub ? `r/${sub}` : null,
    postedAt: toIso(p.created_utc ?? p.created),
    engagement: { score: num(p.score ?? p.ups), replies: num(p.num_comments) },
  };
}

// Words buyers put in a post title. Reddit's search matches word forms, so "recommend" also
// finds "recommendations" and "hiring" finds "hire" (which is why "for hire" is excluded).
const TITLE_ASKS = ['need', 'looking', 'seeking', 'recommend', 'hiring', 'anyone', 'advice', 'help', 'alternative', 'suggestions', 'switching', 'frustrated'];
// Software questions are worded as choices: "What notetaker do you use?", "Gong vs Chorus?".
const TITLE_CHOOSES = ['what', 'which', 'best', 'vs', 'worth', 'tool', 'app', 'software'];
// Title phrases that mark a seller. Searching without them costs nothing and frees result slots.
const TITLE_SELLS = ['"for hire"', 'offering', '"hire me"'];
// Communities that fill results with job-board mirrors and co-founder searches.
const NOISY_SUBREDDITS = ['jobboardsearch', 'cofounderhunt', 'cofoundermatch', 'StartupNinjas'];
// Spellings that mean the same thing (the keyword filter treats them as equal too).
const TITLE_VARIANTS: Record<string, string[]> = { website: ['website', 'web'], web: ['web', 'website'], developer: ['developer', 'dev'], dev: ['dev', 'developer'] };
/** Reddit rejects longer queries. */
const REDDIT_QUERY_MAX = 500;

function titleTerm(term: string): string {
  return isSingleWord(term) && !term.includes('.') ? `title:${term.replace(/[^\p{L}\p{N}_-]/gu, '')}` : `title:${quote(term)}`;
}

function withExclusions(q: string, exclude: readonly string[]): string {
  for (const ex of exclude.slice(0, 5)) {
    const phrase = ex.replace(/"/g, '').trim();
    if (!phrase) continue;
    if (q.length + phrase.length + 7 > REDDIT_QUERY_MAX) break;
    q += ` NOT "${phrase}"`;
  }
  return q;
}

/**
 * Builds the Reddit search for a keyword. A plain search matches the words anywhere in long
 * posts and returns the newest 25, which in testing were almost never requests. This one asks
 * for one of the keyword's terms in the title ("ux designer", "logo"), a request word in the
 * title ("need", "looking", "recommendations"...), and no seller phrases, so each paid search
 * returns posts that ask for something. Without terms, every subject word of the keyword must
 * be in the title. Quoted phrases and explicit operators are passed through untouched.
 */
export function redditSearchQuery(
  keyword: string,
  exclude: readonly string[] = [],
  terms: readonly string[] = [],
  opts: { persona?: Persona; competitors?: readonly string[] } = {},
): string {
  const k = keyword.trim();
  if (/["()]|\b(AND|OR|NOT)\b/.test(k)) return k;
  const saas = opts.persona === 'saas';
  // Site-wide, a bare name ("Chorus", "Granola") finds pedals and recipes, so only names that
  // carry a domain are searched here; the community search covers the rest.
  const names = (opts.competitors ?? []).filter(hasDomain).map((c) => c.toLowerCase());
  let subjectPart: string;
  if (terms.length || names.length) {
    subjectPart = `(${[...names, ...terms].slice(0, 6).map(titleTerm).join(' OR ')})`;
  } else {
    const { subject } = parseKeyword(k);
    if (subject.length === 0) return k;
    subjectPart = subject
      .map((w) => {
        const forms = TITLE_VARIANTS[w] ?? [w];
        return forms.length > 1 ? `(${forms.map((f) => `title:${f}`).join(' OR ')})` : `title:${w}`;
      })
      .join(' AND ');
  }
  const asks = saas ? [...TITLE_ASKS, ...TITLE_CHOOSES] : TITLE_ASKS;
  let q = `${subjectPart} AND (${asks.map((w) => `title:${w}`).join(' OR ')}) ${TITLE_SELLS.map((w) => `NOT title:${w}`).join(' ')}`;
  for (const sub of NOISY_SUBREDDITS) if (q.length + sub.length + 15 < REDDIT_QUERY_MAX - 60) q += ` NOT subreddit:${sub}`;
  return withExclusions(q, exclude);
}

/**
 * Searches the communities where these buyers ask for things, title and body: "ux designer"
 * anywhere in a post in r/startups or r/SaaS. Busy communities post too much to read whole.
 */
export function redditCommunityQuery(
  terms: readonly string[],
  communities: readonly string[],
  exclude: readonly string[] = [],
  competitors: readonly string[] = [],
): string | null {
  const subjects = [...competitors.map(bareName), ...terms];
  if (subjects.length === 0 || communities.length === 0) return null;
  const subs = `(${communities.slice(0, 8).map((c) => `subreddit:${c.replace(/^\/?r\//i, '')}`).join(' OR ')})`;
  const words = `(${joinWithin(subjects.slice(0, 8).map((t) => (isSingleWord(t) ? t : quote(t))), 220)})`;
  return withExclusions(`${subs} AND ${words} ${TITLE_SELLS.map((w) => `NOT title:${w}`).join(' ')}`, exclude);
}

export function redditTimeWindow(since: Date): string {
  const hours = (Date.now() - since.getTime()) / 36e5;
  if (hours <= 1) return 'hour';
  if (hours <= 24) return 'day';
  if (hours <= 24 * 7) return 'week';
  return 'month';
}

/** Pulls an array of posts out of whatever envelope a reseller uses. */
export function extractRedditPosts(data: unknown): RedditPost[] {
  if (!data || typeof data !== 'object') return [];
  const d = data as Record<string, unknown>;
  const candidates = [d.posts, d.data, d.results, d.items, (d.data as Record<string, unknown> | undefined)?.children];
  for (const c of candidates) {
    if (Array.isArray(c)) {
      return c.map((item) => {
        const i = item as Record<string, unknown>;
        return (i && typeof i === 'object' && 'data' in i && i.kind ? i.data : i) as RedditPost;
      });
    }
  }
  return [];
}

// ─── Official Reddit Data API (use once Reddit approves commercial access) ──
let redditToken: { token: string; expires: number } | null = null;

async function getRedditToken(signal?: AbortSignal): Promise<string> {
  if (redditToken && redditToken.expires > Date.now()) return redditToken.token;
  const basic = Buffer.from(`${env.redditClientId()}:${env.redditClientSecret()}`).toString('base64');
  const data = await fetchJson<{ access_token: string; expires_in: number }>(
    'https://www.reddit.com/api/v1/access_token',
    {
      provider: 'reddit-official',
      method: 'POST',
      headers: {
        authorization: `Basic ${basic}`,
        'content-type': 'application/x-www-form-urlencoded',
        'user-agent': env.redditUserAgent(),
      },
      body: 'grant_type=client_credentials',
      signal,
      retries: 0,
    },
  );
  redditToken = { token: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 };
  return redditToken.token;
}

export const redditOfficialAdapter: SourceAdapter = {
  platform: 'reddit',
  provider: 'reddit-official',
  cost: 1,
  async search({ query, terms, competitors, persona, since, limit, exclude, signal }: SearchParams) {
    const token = await getRedditToken(signal);
    const params = new URLSearchParams({
      q: redditSearchQuery(query, exclude, terms, { persona, competitors }),
      sort: 'new',
      t: redditTimeWindow(since),
      limit: String(Math.min(limit, 100)),
      type: 'link',
      raw_json: '1',
    });
    const data = await fetchJson(`https://oauth.reddit.com/search?${params}`, {
      provider: 'reddit-official',
      headers: { authorization: `Bearer ${token}`, 'user-agent': env.redditUserAgent() },
      signal,
    });
    return extractRedditPosts(data).map(mapRedditPost).filter((p): p is SourcePost => p !== null);
  },
};

// ─── ScrapeCreators (interim provider while official access is pending) ────

/** Posts per page of ScrapeCreators' Reddit search; a full page may have more behind it. */
const REDDIT_PAGE = 25;

/**
 * The newest "[Hiring]" posts in gig communities ("[Hiring] need someone to make a logo for my
 * bakery"), whatever words they use: matched against the plan afterwards, loosely.
 */
export function redditGigQuery(boards: readonly string[], exclude: readonly string[] = []): string | null {
  const subs = [...new Set(boards.map((b) => b.replace(/^\/?r\//i, '').trim()).filter(Boolean))].slice(0, 6);
  if (subs.length === 0) return null;
  return withExclusions(`(${subs.map((b) => `subreddit:${b}`).join(' OR ')}) AND title:hiring`, exclude);
}

export const redditScrapeCreatorsAdapter: SourceAdapter = {
  platform: 'reddit',
  provider: 'scrapecreators',
  cost: 1,
  metered: true,
  // A title search across Reddit and a title-and-body search in the buyers' communities, plus
  // the gig boards for one keyword: at most 3 pages each on a first scan, 2 after. Most stop at
  // the first page; `meter` counts what was used so the rest goes back to the allowance.
  requests: ({ deep, gigBoards }) => (2 + (gigBoards?.length ? 1 : 0)) * (deep ? 3 : 2),
  async search(p: SearchParams) {
    const { query, terms = [], communities = [], competitors = [], persona, deep, since, limit, exclude, gigBoards } = p;
    const timeframe = redditTimeWindow(since);
    // Results are newest first, 25 a page. A full page whose oldest post is still inside the
    // window has more behind it: a first scan reads up to 3 pages, a later one up to 2.
    const maxPages = deep ? 3 : 2;
    const run = async (q: string, via?: SourcePost['via']) => {
      const out: SourcePost[] = [];
      let after: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        const params = new URLSearchParams({ query: q, sort: 'new', timeframe });
        if (after) params.set('after', after);
        const { data } = await paidGet<unknown>(
          {
            provider: 'scrapecreators',
            url: `https://api.scrapecreators.com/v1/reddit/search?${params}`,
            headers: { 'x-api-key': env.scrapeCreatorsKey()! },
            // Gig boards are read for their newest posts, so they go stale sooner.
            ttlSeconds: via ? 15 * 60 : 30 * 60,
          },
          p,
        );
        const raw = extractRedditPosts(data);
        const found = raw.map(mapRedditPost).filter((x): x is SourcePost => x !== null);
        const posts = via ? found.map((x) => ({ ...x, via })) : found;
        out.push(...posts);
        after = redditNextPage(data);
        if (!after || raw.length < REDDIT_PAGE) break;
        // Only pay for the next page when this one had something worth reading.
        if (p.worthMore && !p.worthMore(posts)) break;
        const oldest = Math.min(...posts.map((x) => (x.postedAt ? Date.parse(x.postedAt) : Infinity)));
        if (!Number.isFinite(oldest) || oldest <= since.getTime()) break;
      }
      return out.slice(0, Math.max(limit, REDDIT_PAGE) * maxPages);
    };
    const community = redditCommunityQuery(terms.length || competitors.length ? terms : [query], communities, exclude, competitors);
    const gigs = gigBoards?.length ? redditGigQuery(gigBoards, exclude) : null;
    const [titled, local, gig] = await Promise.all([
      run(redditSearchQuery(query, exclude, terms, { persona, competitors })),
      community ? run(community) : [],
      gigs ? run(gigs, 'gig-board') : [],
    ]);
    return [...titled, ...local, ...gig];
  },
};

/** The cursor for the next page of a ScrapeCreators Reddit search, if there is one. */
export function redditNextPage(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const d = data as { after?: unknown; data?: { after?: unknown } };
  const after = d.after ?? d.data?.after;
  return typeof after === 'string' && after ? after : undefined;
}

// ─── LurkAPI: the backup, reading the newest posts of the buyers' communities ───
// LurkAPI's Reddit search returns 7 posts a credit without their text and ignores title: and
// subreddit: filters, so the backup reads community feeds instead: the 25 newest posts with
// text for 1 credit, the same as ScrapeCreators returns for them.

/** Feeds the backup reads in one scan: the gig boards, then the buyers' communities. */
const BACKUP_GIG_FEEDS = 3;
const BACKUP_COMMUNITY_FEEDS = 4;

const subName = (s: string) => s.replace(/^\/?r\//i, '').trim();

/**
 * Reddit through LurkAPI subreddit feeds. Every keyword's search asks for the same feeds, so
 * one adapter (made per scan) reads each feed once and later searches return nothing new; the
 * scan matches the posts against every keyword.
 */
export function createRedditLurkAdapter(): SourceAdapter {
  const taken = { gig: new Set<string>(), community: new Set<string>() };
  const claim = (kind: 'gig' | 'community', names: readonly string[], max: number) => {
    const out: string[] = [];
    for (const raw of names) {
      const name = subName(raw);
      const key = name.toLowerCase();
      if (!/^[A-Za-z0-9_]{2,21}$/.test(name) || taken.gig.has(key) || taken.community.has(key)) continue;
      if (taken[kind].size >= max) break;
      taken[kind].add(key);
      out.push(name);
    }
    return out;
  };
  return {
    platform: 'reddit',
    provider: LURKAPI,
    cost: 1,
    metered: true,
    requests: ({ gigBoards }) => BACKUP_COMMUNITY_FEEDS + Math.min(BACKUP_GIG_FEEDS, gigBoards?.length ?? 0),
    async search(p: SearchParams) {
      // Claimed before any request, so searches running side by side never read a feed twice.
      const gigs = claim('gig', p.gigBoards ?? [], BACKUP_GIG_FEEDS);
      const communities = claim('community', p.communities ?? [], BACKUP_COMMUNITY_FEEDS);
      const read = async (subreddit: string, via?: SourcePost['via']) => {
        const { data } = await lurkGet<unknown>('/v1/reddit/subreddit', { subreddit, sort: 'new', trim: 'true' }, 15 * 60, p);
        const posts = extractRedditPosts(data)
          .map(mapRedditPost)
          .filter((x): x is SourcePost => x !== null && (!x.postedAt || Date.parse(x.postedAt) >= p.since.getTime()));
        return via ? posts.map((x) => ({ ...x, via })) : posts;
      };
      const pages = await Promise.all([...gigs.map((g) => read(g, 'gig-board')), ...communities.map((c) => read(c))]);
      return pages.flat();
    },
  };
}
