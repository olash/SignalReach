'use client';
import { memo } from 'react';
import { PlatformIcon } from '@/components/platform-icon';
import { IntentChip, ScoreBadge } from '@/components/score';
import { cn, timeAgo } from '@/lib/utils';
import { HighlightText } from './highlight-text';
import type { InboxSignal } from './types';

const hasDetails = (s: InboxSignal) => !!(s.details?.budget || s.details?.deadline || s.details?.location);

const STATUS_CHIP: Partial<Record<InboxSignal['status'], string>> = {
  saved: 'Saved',
  replied: 'Replied',
  conversation: 'In conversation',
  won: 'Won',
  lost: 'Lost',
};

/** Budget, deadline and location the AI found, as short chips. */
export function DetailChips({ details, className }: { details: InboxSignal['details'] | null | undefined; className?: string }) {
  const chips = [details?.budget, details?.deadline, details?.location].filter((c): c is string => !!c && c.trim().length > 0);
  if (chips.length === 0) return null;
  return (
    <span className={cn('flex flex-wrap items-center gap-1', className)}>
      {chips.map((c) => (
        <span key={c} className="max-w-[14rem] truncate rounded-full bg-lemon/60 px-1.5 py-px text-[10px] font-bold text-ink">
          {c}
        </span>
      ))}
    </span>
  );
}

function Unscored() {
  return (
    <span className="rounded-full px-1.5 py-px text-[10px] font-semibold text-muted ring-1 ring-inset ring-ink/15" title="The AI couldn't score this yet; it is retried on the next scan.">
      Not scored yet
    </span>
  );
}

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
  const unread = s.status === 'new';
  return (
    <div
      role="option"
      aria-selected={active}
      data-signal-id={s.id}
      onClick={() => onSelect(s.id)}
      className={cn(
        'group relative mx-2 my-1 flex cursor-pointer gap-3 rounded-2xl px-3.5 py-3 transition-[background-color,box-shadow]',
        active ? 'bg-panel shadow-card ring-1 ring-ink/[0.14]' : 'hover:bg-panel/70',
      )}
    >
      {active && <span aria-hidden className="absolute -left-2 top-3 bottom-3 w-1 rounded-r-full bg-ink" />}
      <div className="relative mt-0.5 h-6 w-6 shrink-0">
        <PlatformIcon platform={s.platform} size={24} className={cn('rounded-full transition-opacity', checked ? 'opacity-0' : 'group-hover:opacity-0')} />
        <input
          type="checkbox"
          aria-label="Select signal"
          checked={checked}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onCheck(s.id, e.target.checked)}
          className={cn('absolute inset-0.5 h-5 w-5 cursor-pointer accent-[rgb(var(--ink))]', checked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-xs text-muted">
          {unread && (
            <>
              <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink" />
              <span className="sr-only">Unread.</span>
            </>
          )}
          <span className={cn('truncate', unread ? 'font-bold text-ink' : 'font-semibold')}>{s.community ?? s.author_handle ?? s.platform}</span>
          <span aria-hidden>·</span>
          <span className="shrink-0">{timeAgo(s.posted_at ?? s.created_at)}</span>
          <ScoreBadge score={s.score} className="ml-auto" />
        </div>
        <p className={cn('mt-1 line-clamp-2 text-[14px] leading-[1.5]', unread ? 'text-ink' : 'text-ink/75')}>
          <HighlightText text={headline} terms={s.matched_keywords ?? []} intent={s.intent} max={2} />
        </p>
        {(s.intent && s.intent !== 'other') || STATUS_CHIP[s.status] || s.score === null || hasDetails(s) ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {s.score === null && <Unscored />}
            {s.intent && s.intent !== 'other' && <IntentChip intent={s.intent} size="xs" />}
            <DetailChips details={s.details} />
            {STATUS_CHIP[s.status] && (
              <span className="rounded-full bg-ink/[0.06] px-1.5 py-px text-[10px] font-semibold text-muted">{STATUS_CHIP[s.status]}</span>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
});

/** Pinterest-style card for the board layout. */
export const SignalCard = memo(function SignalCard({
  signal,
  active,
  onSelect,
}: {
  signal: InboxSignal;
  active: boolean;
  onSelect: (id: string) => void;
}) {
  const s = signal;
  const body = (s.title ? `${s.title}. ${s.content}` : s.content).replace(/\s+/g, ' ');
  return (
    <button
      type="button"
      data-signal-id={s.id}
      onClick={() => onSelect(s.id)}
      className={cn(
        'block w-full rounded-card bg-panel p-4 text-left shadow-card ring-1 transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-lift',
        active ? 'ring-2 ring-ink' : 'ring-ink/[0.07]',
      )}
    >
      <span className="flex items-center gap-2 text-xs text-muted">
        <PlatformIcon platform={s.platform} size={20} className="rounded-full" />
        <span className="truncate font-bold text-ink">{s.community ?? s.author_handle ?? s.platform}</span>
        <span aria-hidden>·</span>
        <span className="shrink-0">{timeAgo(s.posted_at ?? s.created_at)}</span>
        <ScoreBadge score={s.score} className="ml-auto" />
      </span>
      <span className="mt-3 line-clamp-[9] block text-[14px] leading-[1.55] text-ink">
        <HighlightText text={body} terms={s.matched_keywords ?? []} intent={s.intent} max={3} />
      </span>
      {s.score_reason && <span className="mt-3 block border-l-2 border-ink/15 pl-2.5 text-xs leading-relaxed text-muted">{s.score_reason}</span>}
      <span className="mt-3 flex flex-wrap items-center gap-1.5">
        {s.score === null && <Unscored />}
        {s.intent && s.intent !== 'other' && <IntentChip intent={s.intent} size="xs" />}
        <DetailChips details={s.details} />
        {STATUS_CHIP[s.status] && <span className="rounded-full bg-ink/[0.06] px-1.5 py-px text-[10px] font-semibold text-muted">{STATUS_CHIP[s.status]}</span>}
      </span>
    </button>
  );
});
