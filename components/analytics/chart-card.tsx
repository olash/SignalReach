'use client';
import { useState, type ReactNode } from 'react';
import { ChartBar, Table } from '@phosphor-icons/react/ssr';
import { cn } from '@/lib/utils';

/** Card that owns a chart's title, legend and its table-view twin (the accessible equivalent). */
export function ChartCard({
  title,
  description,
  legend,
  chart,
  table,
  className,
}: {
  title: string;
  description?: ReactNode;
  legend?: ReactNode;
  chart: ReactNode;
  table: ReactNode;
  className?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <figure className={cn('rounded-[24px] bg-panel shadow-card ring-1 ring-ink/[0.06]', className)}>
      <figcaption className="flex items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <h2 className="font-display text-[17px] font-extrabold tracking-[-0.02em]">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
        </div>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-muted ring-1 ring-ink/10 hover:bg-ink/[0.05] hover:text-ink"
          aria-pressed={showTable}
        >
          {showTable ? <ChartBar className="h-4 w-4" weight="bold" /> : <Table className="h-4 w-4" weight="bold" />}
          {showTable ? 'Chart' : 'Table'}
        </button>
      </figcaption>
      {legend && !showTable && <div className="flex flex-wrap gap-4 px-6 pt-3 text-xs font-medium text-muted">{legend}</div>}
      <div className="px-6 pb-6 pt-4">{showTable ? <div className="scrollbar-thin max-h-80 overflow-auto">{table}</div> : chart}</div>
    </figure>
  );
}

export function LegendSwatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} aria-hidden />
      {label}
    </span>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-[13px]">
      <thead>
        <tr className="border-b border-ink/[0.08] text-left text-2xs uppercase tracking-[0.08em] text-muted">
          {head.map((h, i) => (
            <th key={h} className={cn('py-2 font-bold', i > 0 && 'text-right')}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map((r, ri) => (
          <tr key={ri} className="border-b border-ink/[0.06] last:border-0">
            {r.map((c, i) => (
              <td key={i} className={cn('py-1.5', i > 0 ? 'text-right' : 'text-ink')}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function compact(n: number): string {
  if (n < 10_000) return n.toLocaleString('en-US');
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 100_000 ? 1 : 0).replace(/\.0$/, '')}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}
