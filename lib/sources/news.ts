import { createHash } from 'node:crypto';
import { normalize } from '@/lib/pipeline/matching';
import { NEWS_TRIGGER } from '@/lib/pipeline/quality';
import { str, toIso } from './http';
import { HOUR, LURKAPI, lurkGet } from './lurkapi';
import { quote } from './queries';
import type { SearchParams, SourceAdapter, SourcePost } from './types';

// Company news through LurkAPI's Google News search: companies like the ones that buy from
// this business, at a moment they need help (they just raised money or launched). One request
// a scan covers every keyword (up to about 100 headlines for 1 credit), and workspaces with
// the same audience share it through the cache.

interface LurkArticle {
  title?: string;
  source?: string;
  source_url?: string;
  google_news_url?: string;
  url?: string;
  published_at?: string;
}

/** Money raised is when a company starts spending; launches pull in every product and brand launch. */
const TRIGGER_WORDS = ['"raises"', '"seed round"', '"series a"', '"pre-seed"'];
/** Headlines kept a scan: the AI reads each one. */
const MAX_ARTICLES = 25;

export function newsQuery(audience: readonly string[]): string {
  const who = audience.length ? audience.slice(0, 3).map((a) => (/\s/.test(a) ? quote(a) : a)) : ['startup'];
  return `(${TRIGGER_WORDS.join(' OR ')}) (${who.join(' OR ')})`;
}

export function newsWindow(since: Date, now = Date.now()): 'last-day' | 'last-week' | 'last-month' {
  const hours = (now - since.getTime()) / 36e5;
  if (hours <= 24) return 'last-day';
  if (hours <= 24 * 7) return 'last-week';
  return 'last-month';
}

/**
 * Which company a headline is about, so the same story from five outlets is one lead: the
 * word before "raises" / "launches" ("Unmannd raises $5M" and "Defence startup UNMANND raises…").
 */
export function storyKeys(title: string): string[] {
  const t = normalize(title);
  const keys = new Set<string>();
  // "UNMANND raises", "Savitar Raises": the word before the verb…
  const verb = t.match(/(\S+)\s+(?:rais|secur|clos|land|bag|nab|snag|launch)\w*/);
  if (verb && !GENERIC.has(verb[1])) keys.add(verb[1]);
  // …and "fintech startup Tradomate", "SaaS company Savitar": the name after what it is.
  for (const m of t.matchAll(/\b(?:startup|start-up|company|firm|platform|maker|provider|app|scaleup)\s+(\S+)/g)) if (!GENERIC.has(m[1])) keys.add(m[1]);
  return keys.size ? [...keys] : [t];
}

/** Words that come before "raises" or after "startup" without naming the company. */
const GENERIC = new Set(['startup', 'company', 'firm', 'platform', 'it', 'and', 'that', 'which', 'who', 'reportedly', 'also', 'now', 'officially', 'inc', 'ltd', 'industries', 'enterprises', 'technologies', 'labs', 'raises', 'raised', 'has', 'is', 'to', 'in', 'for', 'of', 'with', 'the', 'a', 'an']);

export function mapArticle(a: LurkArticle): SourcePost | null {
  const title = str(a.title);
  const url = str(a.google_news_url) ?? str(a.url);
  if (!title || !url) return null;
  const source = str(a.source);
  return {
    platform: 'news',
    externalId: createHash('sha1').update(url).digest('hex').slice(0, 20),
    url,
    title,
    content: source ? `${title} (${source})` : title,
    authorHandle: null,
    authorName: source,
    authorUrl: str(a.source_url),
    authorAvatar: null,
    community: source,
    postedAt: toIso(a.published_at),
    engagement: {},
  };
}

export const newsAdapter: SourceAdapter = {
  platform: 'news',
  provider: LURKAPI,
  cost: 1,
  metered: true,
  scope: 'workspace',
  requests: () => 1,
  async search(p: SearchParams) {
    const { data } = await lurkGet<{ articles?: LurkArticle[] }>(
      '/v1/google/news',
      { query: newsQuery(p.audience ?? []), date_posted: newsWindow(p.since), language: 'en' },
      3 * HOUR,
      p,
    );
    const seen = new Set<string>();
    const out: SourcePost[] = [];
    const articles = (data?.articles ?? [])
      .map(mapArticle)
      .filter((x): x is SourcePost => x !== null && NEWS_TRIGGER.test(x.title ?? '') && (!x.postedAt || Date.parse(x.postedAt) >= p.since.getTime()))
      .sort((a, b) => Date.parse(b.postedAt ?? '') - Date.parse(a.postedAt ?? ''));
    for (const post of articles) {
      const keys = storyKeys(post.title ?? '');
      if (keys.some((k) => seen.has(k))) continue;
      for (const k of keys) seen.add(k);
      out.push(post);
      if (out.length >= MAX_ARTICLES) break;
    }
    return out;
  },
};
