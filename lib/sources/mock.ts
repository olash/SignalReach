import { createHash } from 'node:crypto';
import type { Platform } from '@/lib/platforms';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// Demo/test data source. Produces realistic, keyword-aware posts with a deliberate mix of
// high-intent leads and noise, so scoring, filters and the inbox can be exercised without
// paying for any API. Output is deterministic per keyword + day, so re-scans dedupe properly.

const TEMPLATES: { text: string; title?: string }[] = [
  { title: 'Need a recommendation', text: 'Looking for a {kw} recommendation — our team of 12 has outgrown spreadsheets. Budget is around $200/mo. What are you all using and would you pick it again?' },
  { text: 'Can anyone recommend a good option for {kw}? Tried two tools already and both were clunky. Need something we can set up this week.' },
  { title: 'Contract work', text: "We're hiring for {kw} help on a 3-month contract. Remote is fine. Reply or DM if you've done this for a B2B SaaS before." },
  { title: 'Alternatives?', text: 'Is there a decent alternative for {kw}? Our current vendor just doubled the price and support takes a week to answer.' },
  { text: 'Anyone have hands-on experience with {kw}? I need to make a decision by Friday and the reviews online all read like ads.' },
  { text: 'Struggling with {kw} lately. How do you all handle it without burning hours every week? Feels like there must be a better way.' },
  { text: "What's your stack for {kw} in 2026? Curious what has changed since last year." },
  { title: 'Show: my new tool', text: 'I just launched my own {kw} tool after 6 months of building! Would love feedback from this community 🚀' },
  { text: 'Hot take: {kw} is overrated. Most early-stage teams do not need it at all.' },
  { text: 'Freelancer here offering {kw} services — portfolio in bio, currently open to new clients.' },
  { text: 'Wrote up a long thread on the history of {kw}. Not selling anything, just nerding out.' },
];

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
};

function hash(input: string): number {
  return parseInt(createHash('sha256').update(input).digest('hex').slice(0, 8), 16);
}

export function mockPostsFor(platform: Platform, keyword: string, since: Date, now = new Date(), limit = 5): SourcePost[] {
  const day = now.toISOString().slice(0, 10);
  const seed = hash(`${platform}|${keyword.toLowerCase()}|${day}`);
  const count = Math.min(limit, 3 + (seed % 3));
  const windowMs = Math.max(60_000, now.getTime() - since.getTime());
  const posts: SourcePost[] = [];
  for (let i = 0; i < count; i++) {
    const h = hash(`${seed}|${i}`);
    const tpl = TEMPLATES[h % TEMPLATES.length];
    const [handle, name] = AUTHORS[(h >>> 4) % AUTHORS.length];
    const communities = COMMUNITIES[platform];
    const community = communities.length ? communities[(h >>> 8) % communities.length] : null;
    const postedAt = new Date(now.getTime() - ((h >>> 3) % windowMs));
    const id = `mock-${platform}-${(h >>> 0).toString(36)}-${day}`;
    const text = tpl.text.replaceAll('{kw}', keyword);
    posts.push({
      platform,
      externalId: id,
      url: null,
      title: platform === 'reddit' || platform === 'hackernews' ? (tpl.title ?? text.slice(0, 70)) : null,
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
    async search({ query, since, limit }: SearchParams) {
      return mockPostsFor(platform, query, since, new Date(), limit);
    },
  };
}
