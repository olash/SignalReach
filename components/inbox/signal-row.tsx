'use client';
import { memo } from 'react';
import { PlatformIcon } from '@/components/platform-icon';
import { INTENT_LABEL, ScoreBadge } from '@/components/score';
import { cn, timeAgo } from '@/lib/utils';
import type { InboxSignal } from './types';

export const SignalRow = memo(function SignalRow({
  signal,
  active,
  checked,
  onSelect,
  onCheck,
}: {
  signal: InboxSignal;
  active: boolean;
  checked: boolean;
  onSelect: (id: string) => void;
  onCheck: (id: string, value: boolean) => void;
}) {
  const s = signal;
  const headline = (s.title || s.content).replace(/\s+/g, ' ');
  return (
    <div
      role="option"
      aria-selected={active}
      data-signal-id={s.id}
      onClick={() => onSelect(s.id)}
      className={cn(
        'group relative flex cursor-pointer gap-3 border-b border-line px-4 py-3 transition-colors',
        active ? 'bg-accent-soft/60' : 'hover:bg-subtle/70',
      )}
    >
      {active && <span className="absolute inset-y-0 left-0 w-0.5 bg-accent" />}
      <div className="relative mt-0.5 h-[18px] w-[18px] shrink-0">
        <PlatformIcon platform={s.platform} size={18} className={cn('transition-opacity', checked ? 'opacity-0' : 'group-hover:opacity-0')} />
        <input
          type="checkbox"
          aria-label="Select signal"
          checked={checked}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onCheck(s.id, e.target.checked)}
          className={cn('absolute inset-0 h-[18px] w-[18px] cursor-pointer accent-[rgb(var(--accent))]', checked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className={cn('line-clamp-2 flex-1 text-[13px] leading-snug', s.status === 'new' ? 'font-medium text-ink' : 'text-ink/80')}>{headline}</p>
          <ScoreBadge score={s.score} className="mt-px" />
        </div>
        <p className="mt-1 flex items-center gap-1.5 truncate text-2xs text-muted">
          <span className="truncate">{s.community ?? s.author_handle ?? s.platform}</span>
          <span className="text-faint">·</span>
          <span className="shrink-0">{timeAgo(s.posted_at ?? s.created_at)}</span>
          {s.intent && s.intent !== 'other' && (
            <>
              <span className="text-faint">·</span>
              <span className="truncate">{INTENT_LABEL[s.intent]}</span>
            </>
          )}
          {s.status !== 'new' && s.status !== 'archived' && (
            <span className="ml-auto shrink-0 rounded bg-subtle px-1.5 py-px text-2xs font-medium capitalize text-muted">{s.status}</span>
          )}
        </p>
      </div>
    </div>
  );
});
