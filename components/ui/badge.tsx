import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const tones = {
  neutral: 'bg-subtle text-muted border-line',
  accent: 'bg-accent-soft text-accent border-accent/20',
  hot: 'bg-hot-soft text-hot border-hot/20',
  warm: 'bg-warm-soft text-warm border-warm/20',
  danger: 'bg-danger-soft text-danger border-danger/20',
  outline: 'bg-panel text-muted border-line',
} as const;

export function Badge({ tone = 'neutral', className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof tones }) {
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-2xs font-medium', tones[tone], className)}
      {...props}
    />
  );
}
