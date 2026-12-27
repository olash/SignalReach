'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compact } from './chart-card';

/** Validated chart hue (deep lilac, 3:1+ on white). "Other" is a context gray. */
export const SERIES_HIGH = '#6247E0';
export const SERIES_OTHER = '#CBC9C1';

interface Day {
  day: string;
  total: number;
  high: number;
}

const PLOT_H = 180;
const AXIS_H = 22;
const LEFT = 36;

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => v / s <= 4) ?? pow * 10;
  return Math.ceil(v / step) * step;
}

function fmtDay(key: string, withWeekday = false): string {
  const d = new Date(key + 'T00:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...(withWeekday ? { weekday: 'short' } : {}) });
}

/** Rounded data-end (top), square at the baseline. */
function columnPath(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/** Stacked columns per day: high-intent (lilac, bottom) and the rest (de-emphasis gray, top). */
export function DailyChart({ data }: { data: Day[] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = useMemo(() => niceMax(Math.max(1, ...data.map((d) => d.total))), [data]);
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const plotW = width - LEFT;
  const band = plotW / data.length;
  const colW = Math.max(2, Math.min(24, band * 0.62));
  const y = (v: number) => PLOT_H - (v / max) * PLOT_H;
  const labelEvery = Math.ceil(data.length / Math.max(2, Math.floor(plotW / 64)));
  const a = active !== null ? data[active] : null;

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowRight') setActive((i) => Math.min(data.length - 1, (i ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setActive((i) => Math.max(0, (i ?? data.length) - 1));
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  }

  return (
    <div ref={wrap} className="relative">
      <svg
        width={width}
        height={PLOT_H + AXIS_H + 8}
        role="img"
        aria-label={`Signals per day for the last ${data.length} days. Use the table view for exact values, or arrow keys to step through days.`}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40"
      >
        <g transform="translate(0,4)">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={LEFT} x2={width} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'rgb(var(--line-strong))' : 'rgb(var(--line))'} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={LEFT - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[10px] tabular-nums">
                {compact(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = LEFT + band * i + band / 2;
            const x = cx - colW / 2;
            const hHigh = (d.high / max) * PLOT_H;
            const hOther = ((d.total - d.high) / max) * PLOT_H;
            const gap = d.high > 0 && d.total - d.high > 0 ? 2 : 0;
            const dim = active !== null && active !== i;
            return (
              <g key={d.day} opacity={dim ? 0.45 : 1}>
                {/* Bottom segment is square on both ends unless it is the top of the stack. */}
                {d.high > 0 &&
                  (hOther > 0 ? (
                    <rect x={x} y={PLOT_H - hHigh} width={colW} height={hHigh} fill={SERIES_HIGH} />
                  ) : (
                    <path d={columnPath(x, PLOT_H - hHigh, colW, hHigh, 4)} fill={SERIES_HIGH} />
                  ))}
                {hOther > 0 && <path d={columnPath(x, PLOT_H - hHigh - gap - Math.max(0, hOther - gap), colW, Math.max(1, hOther - gap), 4)} fill={SERIES_OTHER} />}
                {i % labelEvery === 0 && (
                  <text x={cx} y={PLOT_H + 16} textAnchor="middle" className="fill-muted text-[10px]">
                    {fmtDay(d.day)}
                  </text>
                )}
                {/* Hit target: the whole band, taller than the mark. */}
                <rect x={LEFT + band * i} y={0} width={band} height={PLOT_H} fill="transparent" onPointerMove={() => setActive(i)} />
              </g>
            );
          })}
        </g>
      </svg>
      {a && active !== null && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 min-w-[160px] rounded-xl bg-panel px-3 py-2.5 text-xs shadow-pop"
          style={{ left: Math.min(width - 160, Math.max(0, LEFT + band * active + band / 2 - 75)) }}
        >
          <p className="font-medium text-muted">{fmtDay(a.day, true)}</p>
          <p className="mt-1 flex items-center gap-2">
            <span className="h-0.5 w-3 rounded" style={{ background: SERIES_HIGH }} />
            <span className="font-semibold text-ink">{a.high}</span>
            <span className="text-muted">high intent</span>
          </p>
          <p className="mt-0.5 flex items-center gap-2">
            <span className="h-0.5 w-3 rounded" style={{ background: SERIES_OTHER }} />
            <span className="font-semibold text-ink">{a.total - a.high}</span>
            <span className="text-muted">other</span>
          </p>
          <p className="mt-1 border-t border-line pt-1 text-muted">
            <span className="font-semibold text-ink">{a.total}</span> total
          </p>
        </div>
      )}
    </div>
  );
}

export { fmtDay };
