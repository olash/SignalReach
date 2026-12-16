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

export function scoreTone(score: number | null | undefined): 'hot' | 'warm' | 'cold' {
  if (score === null || score === undefined) return 'cold';
  if (score >= 75) return 'hot';
  if (score >= 50) return 'warm';
  return 'cold';
}

export function ScoreBadge({ score, className }: { score: number | null | undefined; className?: string }) {
  const tone = scoreTone(score);
  return (
    <span
      title="Intent score (0–100)"
      className={cn(
        'inline-flex h-5 min-w-[30px] items-center justify-center gap-1 rounded-md px-1.5 text-2xs font-semibold tabular-nums',
        tone === 'hot' && 'bg-hot-soft text-hot',
        tone === 'warm' && 'bg-warm-soft text-warm',
        tone === 'cold' && 'bg-subtle text-muted',
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', tone === 'hot' ? 'bg-hot' : tone === 'warm' ? 'bg-warm' : 'bg-faint')} aria-hidden />
      {score ?? '–'}
    </span>
  );
}

export function ScoreRing({ score, size = 52 }: { score: number | null | undefined; size?: number }) {
  const s = score ?? 0;
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const tone = scoreTone(score);
  const color = tone === 'hot' ? 'rgb(var(--hot))' : tone === 'warm' ? 'rgb(var(--warm))' : 'rgb(var(--faint))';
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--line))" strokeWidth="4" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - s / 100)} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">{score ?? '–'}</span>
    </div>
  );
}
