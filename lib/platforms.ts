export const PLATFORMS = ['reddit', 'twitter', 'linkedin', 'hackernews', 'bluesky', 'youtube', 'jobs', 'news'] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface PlatformMeta {
  id: Platform;
  label: string;
  short: string;
  /** Brand colour for small badges. */
  color: string;
  /** Max characters for a reply that still reads natively. */
  replyLimit: number;
  replyGuidance: string;
  beta?: boolean;
  /** No data provider yet. Marketing copy and the pricing table say "coming soon". */
  comingSoon?: boolean;
  /**
   * A company to contact, not a conversation to join (job listings, company news): the draft is
   * a short outreach note, and these items skip the checks for buyer requests.
   */
  outreach?: boolean;
  /** One line for the platform toggles: what this source finds. */
  blurb?: string;
  /** Off for new workspaces until turned on: a search here costs more credits than elsewhere. */
  optIn?: boolean;
}

export const PLATFORM_META: Record<Platform, PlatformMeta> = {
  reddit: {
    id: 'reddit',
    label: 'Reddit',
    short: 'Reddit',
    color: '#FF4500',
    replyLimit: 1200,
    replyGuidance:
      'Reddit comment. Lead with genuinely useful help; no marketing language; plain text, no hashtags. ' +
      'If you mention your own product, disclose that you made it. Never include a link unless the author asked for tools.',
  },
  twitter: {
    id: 'twitter',
    label: 'X (Twitter)',
    short: 'X',
    color: '#0F1419',
    replyLimit: 270,
    replyGuidance: 'X reply. Must be under 270 characters. Punchy, human, no hashtags, at most one emoji.',
    // ScrapeCreators' X search ranks by popularity, not date, so fewer fresh posts come through.
    beta: true,
  },
  linkedin: {
    id: 'linkedin',
    label: 'LinkedIn',
    short: 'LinkedIn',
    color: '#0A66C2',
    replyLimit: 700,
    replyGuidance:
      'LinkedIn comment. Professional but warm, 2–4 short sentences, no hashtags, no "Great post!" openers.',
    beta: true,
  },
  hackernews: {
    id: 'hackernews',
    label: 'Hacker News',
    short: 'HN',
    color: '#FF6600',
    replyLimit: 1000,
    replyGuidance:
      'Hacker News comment. Technical, understated, zero marketing speak, no emoji. Disclose affiliation if you mention your product.',
  },
  bluesky: {
    id: 'bluesky',
    label: 'Bluesky',
    short: 'Bluesky',
    color: '#1185FE',
    replyLimit: 290,
    replyGuidance: 'Bluesky reply. Under 290 characters, conversational, no hashtags.',
  },
  youtube: {
    id: 'youtube',
    label: 'YouTube',
    short: 'YouTube',
    color: '#FF0000',
    replyLimit: 500,
    replyGuidance:
      'YouTube comment reply. Friendly and brief, 1–3 sentences, answer their question first, no links, no hashtags. ' +
      'If you mention your own product or service, say it is yours.',
    blurb: 'Questions and requests in the comments of popular videos in your niche.',
    optIn: true,
    beta: true,
  },
  jobs: {
    id: 'jobs',
    label: 'Hiring signals',
    short: 'Jobs',
    color: '#0E7490',
    replyLimit: 900,
    replyGuidance:
      'A short outreach note to the company (email or LinkedIn message), not a public reply. 60–120 words. ' +
      'Name the role they posted, say in one sentence how you could help (as a contractor, or to cover the work until the hire starts), ' +
      'and suggest a short call. No flattery, no links.',
    blurb: 'Companies on LinkedIn Jobs hiring for the work you do: contract roles first.',
    outreach: true,
    optIn: true,
    beta: true,
  },
  news: {
    id: 'news',
    label: 'Company news',
    short: 'News',
    color: '#7C3AED',
    replyLimit: 900,
    replyGuidance:
      'A short outreach note to the company (email or LinkedIn message), prompted by the news. 60–120 words. ' +
      'Mention the news in one specific sentence without gushing, connect it to one way you help companies at that moment, ' +
      'and suggest a short call. No links.',
    blurb: 'Funding rounds and launches at the kind of company that buys from you.',
    outreach: true,
    optIn: true,
    beta: true,
  },
};

export function isPlatform(v: unknown): v is Platform {
  return typeof v === 'string' && (PLATFORMS as readonly string[]).includes(v);
}
