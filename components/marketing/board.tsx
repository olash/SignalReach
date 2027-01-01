import { ArrowBendUpLeft, Copy } from '@phosphor-icons/react/ssr';
import type { ReactNode } from 'react';
import { Hl, MarkerNote } from '@/components/brand/scribbles';
import { PlatformIcon } from '@/components/platform-icon';
import { IntentChip, ScoreBadge } from '@/components/score';
import type { Intent } from '@/lib/ai/types';
import type { Platform } from '@/lib/platforms';
import { automaticScans } from '@/lib/plans';
import { cn } from '@/lib/utils';

type Tone = 'lemon' | 'mint' | 'sky' | 'lilac' | 'peach' | 'pink';

const INTENT_HL: Record<Intent, Tone> = {
  buying: 'lemon',
  hiring: 'mint',
  recommendation: 'sky',
  competitor_pain: 'peach',
  question: 'lilac',
  other: 'lilac',
};

export interface Convo {
  platform: Platform;
  where: string;
  when: string;
  score: number;
  intent: Intent;
  /** Text before, highlighted part, text after. */
  text: [string, string, string?];
  note?: string;
}

/** Illustrative conversations. Handles and products are invented. */
export const CONVOS: Convo[] = [
  {
    platform: 'reddit',
    where: 'r/SaaS',
    when: '12m',
    score: 94,
    intent: 'hiring',
    text: ['Our trial-to-paid is stuck at 4%. ', 'Looking for a freelance designer to redo onboarding, budget around $3k', ', need it in 3 weeks.'],
    note: 'budget + deadline',
  },
  {
    platform: 'bluesky',
    where: '@mayabuilds.bsky.social',
    when: '38m',
    score: 86,
    intent: 'competitor_pain',
    text: ['Third missed deadline this month. ', 'Honestly ready to fire our Webflow agency.', ' Anyone you’d actually recommend?'],
  },
  {
    platform: 'linkedin',
    where: 'Head of Growth · fintech',
    when: '1h',
    score: 78,
    intent: 'recommendation',
    text: ['We’re evaluating tools to monitor brand mentions. ', 'What are people using that isn’t enterprise-priced?', ''],
  },
  {
    platform: 'hackernews',
    where: 'Ask HN',
    when: '2h',
    score: 61,
    intent: 'question',
    text: ['', 'How did you find your first 10 B2B customers', ' without a sales team?'],
  },
  {
    platform: 'bluesky',
    where: '@studio.ola',
    when: '3h',
    score: 88,
    intent: 'buying',
    text: ['Is there anything like Heatmapr that doesn’t cost $200 a month? ', 'Happy to pay, just not that much.', ''],
    note: 'ready to pay',
  },
  {
    platform: 'reddit',
    where: 'r/smallbusiness',
    when: '5h',
    score: 72,
    intent: 'recommendation',
    text: ['Bakery owner here. ', 'Who do you use for bookkeeping that actually answers emails?', ''],
  },
  {
    platform: 'linkedin',
    where: 'Devon Okafor',
    when: '6h',
    score: 83,
    intent: 'hiring',
    text: ['', 'Need a Next.js contractor for a 2-week sprint', ' starting Monday. DMs open.'],
  },
];

export function ConvoCard({ c, className, compact = false }: { c: Convo; className?: string; compact?: boolean }) {
  const tone = INTENT_HL[c.intent];
  return (
    <article className={cn('rounded-card border border-ink/[0.08] bg-panel p-4 shadow-lift', className)}>
      <header className="flex items-center gap-2 text-xs text-muted">
        <PlatformIcon platform={c.platform} size={18} />
        <span className="truncate font-semibold text-ink">{c.where}</span>
        <span aria-hidden>·</span>
        <span>{c.when}</span>
        <ScoreBadge score={c.score} className="ml-auto" />
      </header>
      <p className={cn('mt-3 text-ink text-pretty', compact ? 'text-[13px] leading-[1.55]' : 'text-[15px] leading-[1.55]')}>
        {c.text[0]}
        <Hl tone={tone}>{c.text[1]}</Hl>
        {c.text[2]}
      </p>
      <footer className="mt-3 flex items-center justify-between gap-2">
        <IntentChip intent={c.intent} />
        {!compact && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted">
            <ArrowBendUpLeft className="h-3.5 w-3.5" weight="bold" /> Draft reply
          </span>
        )}
      </footer>
    </article>
  );
}

function DraftCard() {
  return (
    <article className="rounded-card bg-ink p-4 text-white shadow-lift">
      <p className="text-xs font-semibold text-white/65">Your draft · friendly</p>
      <p className="mt-2.5 text-[14px] leading-[1.6] text-white/90">
        4% usually means people never reach the &ldquo;aha&rdquo; moment. I&rsquo;d cut setup to one step and show sample data first. I redid onboarding
        for two B2B tools this year and I&rsquo;m happy to share the teardown.
      </p>
      <div className="mt-4 flex items-center gap-2">
        <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-lemon px-3 text-xs font-bold text-ink">
          <Copy className="h-3.5 w-3.5" weight="bold" /> Copy &amp; open thread
        </span>
        <span className="text-xs font-semibold text-white/60">You post it. Always.</span>
      </div>
    </article>
  );
}

function QuoteCard({ children, tone }: { children: ReactNode; tone: 'lilac' | 'mint' | 'peach' }) {
  const bg = { lilac: 'bg-lilac', mint: 'bg-mint', peach: 'bg-peach' }[tone];
  return <article className={cn('rounded-card p-5 text-ink shadow-lift', bg)}>{children}</article>;
}

/** The landing page board: a Pinterest-style wall of real-looking conversations. */
export function ConversationBoard() {
  return (
    <div className="masonry columns-1 sm:columns-2 lg:columns-3 xl:columns-4" aria-label="Example conversations SignalReach would find">
      <div className="relative">
        <ConvoCard c={CONVOS[0]} />
        <span className="pointer-events-none absolute -right-2 -top-7 hidden rotate-3 sm:block">
          <MarkerNote rotate={4}>budget + deadline = hot</MarkerNote>
        </span>
      </div>
      <QuoteCard tone="lilac">
        <p className="font-display text-[26px] font-extrabold leading-[1.02] tracking-[-0.022em]">
          6 networks.
          <br />1 inbox.
          <br />0 doomscrolling.
        </p>
        <p className="mt-3 text-[13px] font-medium leading-relaxed text-ink/75">Reddit, X, LinkedIn, Hacker News, Bluesky and YouTube, read for you {automaticScans() ? 'on a schedule or in one click' : 'in one click'}.</p>
      </QuoteCard>
      <ConvoCard c={CONVOS[1]} />
      <DraftCard />
      <ConvoCard c={CONVOS[4]} />
      <ConvoCard c={CONVOS[2]} />
      <QuoteCard tone="mint">
        <p className="text-xs font-semibold text-ink/70">Why it scored 94</p>
        <p className="mt-2 text-[15px] font-semibold leading-snug">Explicit budget, a deadline and exactly the service you offer. Reply today.</p>
      </QuoteCard>
      <ConvoCard c={CONVOS[6]} />
      <ConvoCard c={CONVOS[3]} />
      <ConvoCard c={CONVOS[5]} />
      <div className="hidden xl:block">
        <QuoteCard tone="peach">
          <p className="font-display text-[22px] font-extrabold leading-[1.05] tracking-[-0.022em]">Noise filtered out today: job boards, self-promo, memes.</p>
        </QuoteCard>
      </div>
    </div>
  );
}
