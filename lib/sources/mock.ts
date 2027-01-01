import { createHash } from 'node:crypto';
import { PLATFORMS, type Platform } from '@/lib/platforms';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// Demo/test data source. Produces realistic, keyword-aware posts with a deliberate mix of
// high-intent leads and noise, so scoring, filters and the inbox can be exercised without
// paying for any API. Output is deterministic per keyword + day, so re-scans dedupe properly.

// Every template quotes the keyword so any phrase reads naturally ("…googling "need a designer"…").
// Every search returns two genuine leads (recommendation, hiring, competitor pain, buying) and
// one to three posts of noise, so a demo inbox is never empty and the filters always have work.
const LEADS: { text: string; title?: string }[] = [
  { title: '"{kw}": who do you recommend?', text: 'Spent all morning googling "{kw}" and every result reads like an ad. Team of 12, budget around $200/mo. Who would you actually pick again?' },
  { title: 'Hiring: help with "{kw}" (3-month contract)', text: "We're a B2B SaaS team and need someone who has done \"{kw}\" before. Remote is fine, budget is flexible for the right person. Reply or DM with past work." },
  { title: 'Alternatives? Our vendor for "{kw}" doubled their price', text: 'Our current provider for "{kw}" just doubled the price and support takes a week to answer. Is there a decent alternative people actually like?' },
  { title: 'Budget approved for "{kw}". Now what?', text: 'Finally got sign-off to spend on "{kw}" this quarter. Who have you hired or bought from that was worth it? Agencies and freelancers both welcome.' },
  { text: 'Need to sort out "{kw}" before our launch on Friday. Happy to pay for help if someone has done it before. Where do I even start?' },
];
const NOISE: { text: string; title?: string }[] = [
  { text: 'How do you all handle "{kw}" without burning hours every week? Feels like there must be a better way.' },
  { text: 'What does your stack look like for "{kw}" in 2026? Curious what has changed since last year.' },
  { title: 'Show: I built a tool for "{kw}"', text: 'Just launched my own tool for "{kw}" after 6 months of building! Would love feedback from this community 🚀' },
  { text: 'Hot take: "{kw}" is overrated. Most early-stage teams do not need it at all.' },
  { text: 'Freelancer here offering "{kw}" services. Portfolio in bio, currently open to new clients.' },
  { text: 'Wrote up a long thread on the history of "{kw}". Not selling anything, just nerding out.' },
];

/** Demo posts link to a real search for the keyword on that platform, so "open thread" works. */
function searchUrl(platform: Platform, keyword: string): string {
  const q = encodeURIComponent(keyword);
  switch (platform) {
    case 'reddit':
      return `https://www.reddit.com/search/?q=${q}&sort=new`;
    case 'twitter':
      return `https://x.com/search?q=${q}&f=live`;
    case 'linkedin':
      return `https://www.linkedin.com/search/results/content/?keywords=${q}`;
    case 'hackernews':
      return `https://hn.algolia.com/?q=${q}&sort=byDate`;
    case 'bluesky':
      return `https://bsky.app/search?q=${q}`;
    case 'youtube':
      return `https://www.youtube.com/results?search_query=${q}`;
    case 'jobs':
      return `https://www.linkedin.com/jobs/search/?keywords=${q}`;
    case 'news':
      return `https://news.google.com/search?q=${q}`;
  }
}

// Job listings and company news read like listings, not posts.
const COMPANIES = ['Northwind', 'Lumen Labs', 'Brightline', 'Cobalt Health', 'Fernway', 'Tidewater Foods'];
const JOBS = ['Contract {kw} (3 months, remote)', 'Freelance {kw}', 'Senior {kw}', 'Part-time {kw}'];
const NEWS = ['{co} raises $4M seed round to grow its team', '{co} lands $2.5M to expand to three new cities', '{co} secures Series A from Accel'];

const AUTHORS = [
  ['maya_builds', 'Maya Chen'], ['ops_daniel', 'Daniel Ortiz'], ['founder_priya', 'Priya Nair'],
  ['jt_growth', 'J.T. Walsh'], ['nadia.k', 'Nadia Karimi'], ['sam_ships', 'Sam Okafor'],
  ['lena_pm', 'Lena Fischer'], ['tobi_dev', 'Tobi Adeyemi'], ['rhea.io', 'Rhea Gupta'],
  ['marco_saas', 'Marco Rossi'], ['kofi_designs', 'Kofi Mensah'], ['ivy_cto', 'Ivy Larsen'],
];

const COMMUNITIES: Record<Platform, string[]> = {
  reddit: ['r/SaaS', 'r/startups', 'r/smallbusiness', 'r/Entrepreneur', 'r/marketing'],
  twitter: [],
  linkedin: ['Head of Operations at Northwind', 'Founder at Lumen Labs', 'VP Sales at Brightline'],
  hackernews: ['Hacker News'],
  bluesky: [],
  youtube: ['Best tools compared (2027)', 'How I hired for this in a week', 'Honest review after 6 months'],
  jobs: ['Remote', 'London, UK', 'New York, NY'],
  news: ['TechCrunch', 'EU-Startups', 'The Business Journals'],
};

/** A job listing or headline for the demo: every one passes the free checks. */
function mockListing(platform: 'jobs' | 'news', keyword: string, h: number, now: Date, windowMs: number, i: number, day: string): SourcePost {
  const company = COMPANIES[(h >>> 4) % COMPANIES.length];
  const place = COMMUNITIES[platform][(h >>> 8) % COMMUNITIES[platform].length];
  const title = platform === 'jobs'
    ? JOBS[(h + i) % JOBS.length].replaceAll('{kw}', keyword)
    : NEWS[(h + i) % NEWS.length].replaceAll('{co}', company);
  return {
    platform,
    externalId: `mock-${platform}-${(h >>> 0).toString(36)}-${day}`,
    url: searchUrl(platform, platform === 'jobs' ? keyword : company),
    title,
    content: platform === 'jobs' ? `${company} is hiring: ${title} (${place}).` : `${title} (${place})`,
    authorHandle: company,
    authorName: company,
    authorUrl: null,
    authorAvatar: null,
    community: place,
    postedAt: new Date(now.getTime() - ((h >>> 3) % windowMs)).toISOString(),
    engagement: {},
  };
}

function hash(input: string): number {
  return parseInt(createHash('sha256').update(input).digest('hex').slice(0, 8), 16);
}

export function mockPostsFor(platform: Platform, keyword: string, since: Date, now = new Date(), limit = 5): SourcePost[] {
  const day = now.toISOString().slice(0, 10);
  const seed = hash(`${platform}|${keyword.toLowerCase()}|${day}`);
  const count = Math.min(limit, 3 + (seed % 3));
  const windowMs = Math.max(60_000, now.getTime() - since.getTime());
  const posts: SourcePost[] = [];
  // Walk the templates from a per-keyword start, offset by platform, so the same keyword
  // doesn't produce the same post on every network.
  const start = hash(`${keyword.toLowerCase()}|${day}`) + Math.max(0, PLATFORMS.indexOf(platform)) * 2;
  for (let i = 0; i < count; i++) {
    const h = hash(`${seed}|${i}`);
    if (platform === 'jobs' || platform === 'news') {
      posts.push(mockListing(platform, keyword, h, now, windowMs, i, day));
      continue;
    }
    const tpl = i < 2 ? LEADS[(start + i) % LEADS.length] : NOISE[(start + i) % NOISE.length];
    const [handle, name] = AUTHORS[(h >>> 4) % AUTHORS.length];
    const communities = COMMUNITIES[platform];
    const community = communities.length ? communities[(h >>> 8) % communities.length] : null;
    const postedAt = new Date(now.getTime() - ((h >>> 3) % windowMs));
    const id = `mock-${platform}-${(h >>> 0).toString(36)}-${day}`;
    const text = tpl.text.replaceAll('{kw}', keyword);
    posts.push({
      platform,
      externalId: id,
      url: searchUrl(platform, keyword),
      title: platform === 'reddit' || platform === 'hackernews' ? (tpl.title?.replaceAll('{kw}', keyword) ?? null) : null,
      context: platform === 'youtube' ? (community ?? undefined) : undefined,
      content: text,
      authorHandle: handle,
      authorName: name,
      authorUrl: null,
      authorAvatar: null,
      community,
      postedAt: postedAt.toISOString(),
      engagement: { likes: h % 40, replies: (h >>> 2) % 15 },
    });
  }
  return posts;
}

export function createMockAdapter(platform: Platform): SourceAdapter {
  return {
    platform,
    provider: 'demo',
    // Company news is one search a scan, as with the real source.
    scope: platform === 'news' || platform === 'jobs' ? 'workspace' : 'keyword',
    async search({ query, since, limit }: SearchParams) {
      return mockPostsFor(platform, query, since, new Date(), limit);
    },
  };
}
