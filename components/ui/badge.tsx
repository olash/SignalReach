import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * Tones map to the highlighter set. Text is always ink on a light fill so it passes contrast;
 * colour is never the only cue, so every badge carries a word.
 */
const tones = {
  neutral: 'bg-ink/[0.06] text-ink/80',
  outline: 'bg-panel text-muted ring-1 ring-inset ring-ink/[0.12]',
  lemon: 'bg-lemon text-ink',
  mint: 'bg-mint text-ink',
  sky: 'bg-sky text-ink',
  lilac: 'bg-lilac text-ink',
  peach: 'bg-peach text-ink',
  pink: 'bg-pink text-ink',
  ink: 'bg-ink text-white',
  success: 'bg-success-soft text-success',
  danger: 'bg-danger-soft text-danger',
  // Older names, mapped onto the new palette.
  accent: 'bg-lilac text-ink',
  hot: 'bg-mint text-ink',
  warm: 'bg-peach text-ink',
} as const;

export type BadgeTone = keyof typeof tones;

export function Badge({ tone = 'neutral', className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-semibold', tones[tone], className)}
      {...props}
    />
  );
}
