'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { PageHeader } from '@/components/app/page-header';
import { PlatformIcon } from '@/components/platform-icon';
import { buttonClass } from '@/components/ui/button';
import { Segmented } from '@/components/ui/misc';
import { PLATFORM_META, type Platform } from '@/lib/platforms';
import { cn } from '@/lib/utils';
import { BarList } from './bar-list';
import { ChartCard, DataTable, LegendSwatch, compact } from './chart-card';
import { DailyChart, SERIES_HIGH, SERIES_OTHER, fmtDay } from './daily-chart';

export interface AnalyticsData {
  days: number;
  kpis: Record<'total' | 'high' | 'engaged' | 'won', { value: number; prev: number }>;
  daily: { day: string; total: number; high: number }[];
  funnel: { stage: string; value: number }[];
  platforms: { platform: Platform; total: number; high: number }[];
  keywords: { keyword: string; total: number; high: number; engaged: number }[];
}

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–');

export function AnalyticsScreen({ workspaceId, data }: { workspaceId: string; data: AnalyticsData }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const empty = data.kpis.total.value === 0 && data.kpis.total.prev === 0;

  return (
    <div>
      <PageHeader title="Analytics" description="What your listening is finding, and what turns into conversations." />
      <div className="mx-auto max-w-6xl space-y-5 px-5 py-6 sm:px-6">
        <div className="flex items-center gap-3">
          <Segmented
            value={String(data.days)}
            onChange={(v) => start(() => router.push(`${pathname}?days=${v}`, { scroll: false }))}
            options={[
              { value: '7', label: 'Last 7 days' },
              { value: '30', label: 'Last 30 days' },
              { value: '90', label: 'Last 90 days' },
            ]}
          />
        </div>

        {empty ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-panel px-6 py-16 text-center">
            <p className="text-[15px] font-semibold">No data yet</p>
            <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">Analytics fill in as scans find signals and you work them through your pipeline.</p>
            <Link href={`/app/${workspaceId}/listening`} className={buttonClass('secondary', 'sm', 'mt-4')}>
              Check your keywords
            </Link>
          </div>
        ) : (
          <div className={cn('space-y-5 transition-opacity', pending && 'opacity-50')}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="kpis">
              <StatTile label="Signals found" {...data.kpis.total} days={data.days} />
              <StatTile label="High intent (70+)" {...data.kpis.high} days={data.days} sub={`${pct(data.kpis.high.value, data.kpis.total.value)} of signals`} />
              <StatTile label="Replied" {...data.kpis.engaged} days={data.days} sub={`${pct(data.kpis.engaged.value, data.kpis.high.value)} of high intent`} />
              <StatTile label="Won" {...data.kpis.won} days={data.days} sub={`${pct(data.kpis.won.value, data.kpis.engaged.value)} of replies`} />
            </div>

            <ChartCard
              title="Signals per day"
              description="High-intent signals scored 70 or more."
              legend={
                <>
                  <LegendSwatch color={SERIES_HIGH} label="High intent" />
                  <LegendSwatch color={SERIES_OTHER} label="Other" />
                </>
              }
              chart={<DailyChart data={data.daily} />}
              table={<DataTable head={['Day', 'High intent', 'Other', 'Total']} rows={[...data.daily].reverse().map((d) => [fmtDay(d.day), d.high, d.total - d.high, d.total])} />}
            />

            <div className="grid gap-5 lg:grid-cols-2">
              <ChartCard
                title="Conversion funnel"
                description="Signals found in this period and how far they got."
                chart={
                  <BarList
                    rows={data.funnel.map((f, i) => ({
                      key: f.stage,
                      label: f.stage,
                      value: f.value,
                      detail: i === 0 ? undefined : `${pct(f.value, data.funnel[i - 1].value)} of previous stage`,
                    }))}
                  />
                }
                table={<DataTable head={['Stage', 'Signals', 'From previous']} rows={data.funnel.map((f, i) => [f.stage, f.value, i === 0 ? '–' : pct(f.value, data.funnel[i - 1].value)])} />}
              />
              <ChartCard
                title="By platform"
                description="Where your signals come from."
                chart={
                  data.platforms.length ? (
                    <BarList
                      rows={data.platforms.map((p) => ({
                        key: p.platform,
                        label: (
                          <span className="inline-flex items-center gap-2">
                            <PlatformIcon platform={p.platform} size={16} /> {PLATFORM_META[p.platform].label}
                          </span>
                        ),
                        value: p.total,
                        detail: `${p.high} high intent (${pct(p.high, p.total)})`,
                      }))}
                    />
                  ) : (
                    <p className="text-[13px] text-muted">No signals in this period.</p>
                  )
                }
                table={<DataTable head={['Platform', 'Signals', 'High intent', 'Share high']} rows={data.platforms.map((p) => [PLATFORM_META[p.platform].label, p.total, p.high, pct(p.high, p.total)])} />}
              />
            </div>

            <section className="rounded-xl border border-line bg-panel shadow-card">
              <header className="px-5 pt-4">
                <h2 className="text-sm font-semibold">Keyword performance</h2>
                <p className="mt-0.5 text-[13px] text-muted">Which phrases bring in high-intent conversations. Prune the ones that only bring noise.</p>
              </header>
              <div className="overflow-x-auto px-5 pb-4 pt-3">
                {data.keywords.length === 0 ? (
                  <p className="py-4 text-[13px] text-muted">No keyword matches in this period.</p>
                ) : (
                  <table className="w-full text-[13px]" data-testid="keyword-table">
                    <thead>
                      <tr className="border-b border-line text-left text-2xs uppercase tracking-wide text-muted">
                        <th className="py-2 font-medium">Keyword</th>
                        <th className="py-2 text-right font-medium">Signals</th>
                        <th className="py-2 text-right font-medium">High intent</th>
                        <th className="hidden py-2 pl-6 font-medium sm:table-cell">Share high intent</th>
                        <th className="py-2 text-right font-medium">Replied</th>
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {data.keywords.map((k) => {
                        const share = k.total ? k.high / k.total : 0;
                        return (
                          <tr key={k.keyword} className="border-b border-line last:border-0">
                            <td className="py-2 pr-4 font-medium text-ink">{k.keyword}</td>
                            <td className="py-2 text-right">{k.total}</td>
                            <td className="py-2 text-right">{k.high}</td>
                            <td className="hidden py-2 pl-6 sm:table-cell">
                              <span className="flex items-center gap-2">
                                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-accent-soft">
                                  <span className="block h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
                                </span>
                                <span className="text-xs text-muted">{Math.round(share * 100)}%</span>
                              </span>
                            </td>
                            <td className="py-2 text-right">{k.engaged}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function StatTile({ label, value, prev, days, sub }: { label: string; value: number; prev: number; days: number; sub?: string }) {
  const delta = prev > 0 ? Math.round(((value - prev) / prev) * 100) : null;
  return (
    <div className="rounded-xl border border-line bg-panel px-4 py-3.5 shadow-card">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-ink">{compact(value)}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs">
        {delta === null ? (
          <span className="text-faint">No prior period</span>
        ) : (
          <span className={cn('inline-flex items-center gap-0.5 font-medium', delta > 0 ? 'text-[#047857]' : delta < 0 ? 'text-danger' : 'text-muted')}>
            {delta > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : delta < 0 ? <ArrowDownRight className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
            {delta > 0 ? '+' : ''}
            {delta}% <span className="font-normal text-muted">vs previous {days}d</span>
          </span>
        )}
      </div>
      {sub && <p className="mt-0.5 text-xs text-faint">{sub}</p>}
    </div>
  );
}
