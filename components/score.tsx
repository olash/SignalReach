import type { Intent } from '@/lib/ai/types';
import { cn } from '@/lib/utils';

export const INTENT_LABEL: Record<Intent, string> = {
  buying: 'Ready to buy',
  recommendation: 'Wants recommendations',
  hiring: 'Hiring',
  competitor_pain: 'Unhappy with competitor',
  question: 'Asking how-to',
  other: 'Other',
};

/** Each intent owns one highlighter colour. The label always travels with it. */
export const INTENT_TONE: Record<Intent, 'lemon' | 'mint' | 'sky' | 'peach' | 'lilac' | 'neutral'> = {
  buying: 'lemon',
  hiring: 'mint',
  recommendation: 'sky',
  competitor_pain: 'peach',
  question: 'lilac',
  other: 'neutral',
};

const TONE_BG: Record<(typeof INTENT_TONE)[Intent], string> = {
  lemon: 'bg-lemon',
  mint: 'bg-mint',
  sky: 'bg-sky',
  peach: 'bg-peach',
  lilac: 'bg-lilac',
  neutral: 'bg-ink/[0.07]',
};

export const INTENT_HL: Record<Intent, string> = {
  buying: 'hl',
  hiring: 'hl hl-mint',
  recommendation: 'hl hl-sky',
  competitor_pain: 'hl hl-peach',
  question: 'hl hl-lilac',
  other: 'hl hl-lilac',
};

export function intentBg(intent: Intent | null | undefined) {
  return TONE_BG[INTENT_TONE[intent ?? 'other'] ?? 'neutral'];
}

export function IntentChip({ intent, className, size = 'sm' }: { intent: Intent | null | undefined; className?: string; size?: 'xs' | 'sm' }) {
  if (!intent) return null;
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full font-semibold text-ink',
        size === 'xs' ? 'px-1.5 py-px text-[10px]' : 'px-2 py-0.5 text-2xs',
        intentBg(intent),
        className,
      )}
    >
      {INTENT_LABEL[intent]}
    </span>
  );
}

export function scoreTone(score: number | null | undefined): 'hot' | 'warm' | 'cold' {
  if (score === null || score === undefined) return 'cold';
  if (score >= 75) return 'hot';
  if (score >= 50) return 'warm';
  return 'cold';
}

export const SCORE_WORD = { hot: 'Hot', warm: 'Warm', cold: 'Cool' } as const;

/** Four ascending bars, like phone signal. */
export function SignalBars({ score, className, size = 12 }: { score: number | null | undefined; className?: string; size?: number }) {
  const filled = score == null ? 0 : Math.max(1, Math.ceil(score / 25));
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" className={cn('shrink-0', className)} aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={i * 3.1}
          y={9 - i * 2.6}
          width="2.2"
          height={3 + i * 2.6}
          rx="0.7"
          fill="currentColor"
          opacity={i < filled ? 1 : 0.22}
        />
      ))}
    </svg>
  );
}

export function ScoreBadge({ score, className }: { score: number | null | undefined; className?: string }) {
  const tone = scoreTone(score);
  return (
    <span
      role="img"
      title="Intent score (0–100)"
      aria-label={`Intent score ${score ?? 'not scored'}, ${SCORE_WORD[tone].toLowerCase()}`}
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-full pl-1.5 pr-2 text-xs font-bold tabular-nums text-ink',
        tone === 'hot' && 'bg-lemon',
        tone === 'warm' && 'bg-ink/[0.07]',
        tone === 'cold' && 'bg-transparent text-muted ring-1 ring-inset ring-ink/10',
        className,
      )}
    >
      <SignalBars score={score} />
      {score ?? '–'}
    </span>
  );
}

/** Large score for the detail pane: number, bars and a word. */
export function ScoreRing({ score, size = 56 }: { score: number | null | undefined; size?: number }) {
  const tone = scoreTone(score);
  return (
    <div
      className={cn(
        'relative flex shrink-0 flex-col items-center justify-center rounded-2xl text-ink',
        tone === 'hot' ? 'bg-lemon' : tone === 'warm' ? 'bg-ink/[0.07]' : 'bg-panel ring-1 ring-inset ring-ink/10',
      )}
      style={{ width: size, height: size }}
      title="Intent score (0–100)"
    >
      <span className="font-display text-[22px] font-extrabold leading-none tracking-[-0.03em] tabular-nums">{score ?? '–'}</span>
      <span className="mt-1 flex items-center gap-1 text-[9px] font-bold uppercase tracking-[0.08em]">
        <SignalBars score={score} size={9} />
        {SCORE_WORD[tone]}
      </span>
    </div>
  );
}
