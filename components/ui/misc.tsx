import type { ReactNode } from 'react';
import { cn, initials } from '@/lib/utils';

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] border border-ink/15 border-b-ink/25 bg-panel px-1 font-mono text-[10px] font-medium text-muted',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-ink/[0.06]', className)} />;
}

/** A marker-dot spinner: three dots that take turns being highlighted. */
export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-4 w-4 animate-spin text-muted', className)} role="status" aria-label="Loading">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      {icon && (
        <div className="relative mb-5">
          <span aria-hidden className="absolute -inset-x-3 top-1/2 h-5 -translate-y-1/2 -rotate-3 rounded-[3px] bg-lemon" />
          <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-ink text-white [&_svg]:h-6 [&_svg]:w-6">{icon}</div>
        </div>
      )}
      <h3 className="font-display text-lg font-bold tracking-[-0.015em] text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted text-pretty">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const AVATAR_COLORS = ['bg-lemon', 'bg-mint', 'bg-sky', 'bg-lilac', 'bg-peach', 'bg-pink'];

export function Avatar({ name, src, size = 28, className }: { name: string | null | undefined; src?: string | null; size?: number; className?: string }) {
  const key = (name ?? '?').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} className={cn('shrink-0 rounded-full object-cover', className)} style={{ width: size, height: size }} />;
  }
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-bold text-ink', AVATAR_COLORS[key % AVATAR_COLORS.length], className)}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}
    >
      {initials(name)}
    </span>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'sm',
  className,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; count?: number }[];
  size?: 'xs' | 'sm';
  className?: string;
  label?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn('inline-flex items-center gap-0.5 rounded-full bg-ink/[0.06] p-1', className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full font-semibold transition-colors',
              size === 'xs' ? 'h-6 px-2.5 text-xs' : 'h-7 px-3 text-[13px]',
              active ? 'bg-ink text-white' : 'text-muted hover:text-ink',
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span className={cn('tabular-nums text-2xs', active ? 'text-lemon' : 'text-faint')}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
