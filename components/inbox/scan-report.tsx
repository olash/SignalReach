'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { X } from '@phosphor-icons/react/ssr';
import { PlatformIcon } from '@/components/platform-icon';
import { buttonClass } from '@/components/ui/button';
import { SCAN_FILTER_LABEL, type ScanFilterReason } from '@/lib/pipeline/quality';
import { PLATFORMS, PLATFORM_META } from '@/lib/platforms';
import { ago, cn } from '@/lib/utils';
import type { ScanReport } from './types';

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * What the latest scan did: how many posts it read, how many became leads, what it set aside
 * and why, and where the leads came from. With fewer than three leads it suggests what to change.
 */
export function ScanReportCard({
  report,
  workspaceId,
  minScore,
  onShowMaybe,
}: {
  report: ScanReport;
  workspaceId: string;
  minScore: number;
  onShowMaybe: () => void;
}) {
  const storageKey = `sr-scan-report-${workspaceId}`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read a client-only preference after hydration
    setHidden(window.localStorage.getItem(storageKey) === report.id);
  }, [storageKey, report.id]);
  if (hidden || report.fetched === 0) return null;

  const dismiss = () => {
    window.localStorage.setItem(storageKey, report.id);
    setHidden(true);
  };
  const reasons = Object.entries(report.filtered)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4) as [ScanFilterReason, number][];
  const networks = PLATFORMS.filter((p) => report.byPlatform[p]);
  const thin = report.leads < 3;

  return (
    <section
      className="relative mx-4 mb-3 rounded-[20px] bg-panel px-4 py-3.5 text-[13px] shadow-card ring-1 ring-ink/[0.07] sm:mx-8"
      aria-label="Last scan"
      data-testid="scan-report"
    >
      <button onClick={dismiss} className="absolute right-2.5 top-2.5 rounded-full p-1.5 text-muted hover:bg-ink/[0.06] hover:text-ink" aria-label="Dismiss">
        <X className="h-3.5 w-3.5" weight="bold" />
      </button>
      <p className="pr-8 text-ink">
        <span className="font-bold">
          {report.first ? 'Your first scan' : 'Last scan'} read {plural(report.fetched, 'post')}
        </span>{' '}
        {report.first && <span className="text-muted">(going back as far as a lead stays worth answering)</span>} and found{' '}
        <span className="font-bold">{plural(report.leads, 'lead')}</span>
        {report.maybes > 0 && (
          <>
            {' '}
            and{' '}
            <button onClick={onShowMaybe} className="font-bold underline decoration-ink/30 underline-offset-2 hover:decoration-ink">
              {plural(report.maybes, 'maybe')}
            </button>
          </>
        )}
        <span className="text-muted"> · {ago(report.finishedAt)}</span>
      </p>
      {reasons.length > 0 && (
        <p className="mt-1 text-muted">
          Set aside: {reasons.map(([r, n]) => `${n} ${SCAN_FILTER_LABEL[r] ?? r}`).join(', ')}.
          {report.unscored > 0 && ` ${plural(report.unscored, 'post')} will be scored on the next scan.`}
        </p>
      )}
      {networks.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Leads by network">
          {networks.map((p) => {
            const f = report.byPlatform[p]!;
            return (
              <li
                key={p}
                className={cn('inline-flex items-center gap-1.5 rounded-full py-0.5 pl-1 pr-2.5 text-2xs font-semibold ring-1 ring-ink/10', f.inserted > 0 ? 'text-ink' : 'text-muted')}
                title={`${PLATFORM_META[p].label}: read ${f.fetched}, scored ${f.scored}, new ${f.inserted}`}
              >
                <PlatformIcon platform={p} size={16} className="rounded-full" />
                {PLATFORM_META[p].short} {f.inserted}
              </li>
            );
          })}
        </ul>
      )}
      {thin && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-muted">To find more:</span>
          <Link href={`/app/${workspaceId}/listening`} className={buttonClass('secondary', 'sm')}>
            Add keywords
          </Link>
          {report.maybes > 0 && (
            <button onClick={onShowMaybe} className={buttonClass('ghost', 'sm')}>
              Look through the maybes
            </button>
          )}
          {minScore > 40 && (
            <Link href={`/app/${workspaceId}/listening#threshold`} className={buttonClass('ghost', 'sm')}>
              Lower the {minScore}+ threshold
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
