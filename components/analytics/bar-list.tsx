'use client';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { compact } from './chart-card';

/** Ranked horizontal bars: one hue, value at the tip, details on hover/focus. */
export function BarList({ rows }: { rows: { key: string; label: ReactNode; value: number; detail?: string }[] }) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li
          key={r.key}
          tabIndex={0}
          onPointerEnter={() => setActive(r.key)}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(r.key)}
          onBlur={() => setActive(null)}
          className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ink/40"
          aria-label={`${typeof r.label === 'string' ? r.label : r.key}: ${r.value}${r.detail ? `, ${r.detail}` : ''}`}
        >
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate font-semibold text-ink">{r.label}</span>
            <span className="shrink-0 text-xs text-muted">{active === r.key && r.detail ? r.detail : null}</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-3 flex-1 rounded-full bg-ink/[0.05]">
              {r.value > 0 && (
                <div
                  className="h-full rounded-full transition-opacity"
                  style={{ width: `${(r.value / max) * 100}%`, background: '#6247E0', opacity: active && active !== r.key ? 0.5 : 1 }}
                />
              )}
            </div>
            <span className="w-12 shrink-0 text-right text-xs font-bold tabular-nums text-ink">{compact(r.value)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
