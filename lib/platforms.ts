export const PLATFORMS = ['reddit', 'twitter', 'linkedin', 'hackernews', 'bluesky'] as const;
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
};

export function isPlatform(v: unknown): v is Platform {
  return typeof v === 'string' && (PLATFORMS as readonly string[]).includes(v);
}
