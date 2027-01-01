import { Check, Minus } from '@phosphor-icons/react/ssr';
import type { ReactNode } from 'react';
import { automaticScans, describeInterval, PLANS, type PlanTier } from '@/lib/plans';
import { PLATFORM_META } from '@/lib/platforms';
import { cn } from '@/lib/utils';

const ORDER: PlanTier[] = ['free', 'pro', 'agency'];

function platformsLabel(plan: PlanTier): string {
  const list = PLANS[plan].platforms;
  const live = list.filter((x) => !PLATFORM_META[x].comingSoon).map((x) => PLATFORM_META[x].short);
  const soon = list.filter((x) => PLATFORM_META[x].comingSoon).map((x) => PLATFORM_META[x].short);
  return soon.length ? `${live.join(', ')} · ${soon.join(', ')} coming soon` : live.join(', ');
}

/** The plan's sources that use searches: all but Hacker News and Bluesky, which are free. */
function paidSourcesLabel(plan: PlanTier): string {
  const names = PLANS[plan].platforms.filter((x) => x !== 'hackernews' && x !== 'bluesky').map((x) => PLATFORM_META[x].short);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join('');
}

export function planFeatures(plan: PlanTier): { label: string; included: boolean }[] {
  const p = PLANS[plan];
  return [
    { label: `${p.workspaces} workspace${p.workspaces === 1 ? '' : 's'}${plan === 'agency' ? ' (one per client)' : ''}`, included: true },
    { label: `${p.keywordsPerWorkspace} keywords per workspace`, included: true },
    !automaticScans()
      ? { label: `${p.manualScansPerMonth.toLocaleString('en-US')} scans / month, whenever you choose`, included: true }
      : p.automaticScans === 'always'
        ? { label: `Automatic scans ${describeInterval(p.scanIntervalMinutes)}, plus ${p.manualScansPerMonth.toLocaleString('en-US')} Scan now / month`, included: true }
        : { label: `Automatic scans ${describeInterval(p.scanIntervalMinutes)} (switch on in Settings), plus Scan now any time`, included: true },
    { label: `${p.draftsPerMonth.toLocaleString()} AI reply drafts / month`, included: true },
    { label: platformsLabel(plan), included: true },
    { label: `${p.searchesPerMonth.toLocaleString('en-US')} searches / month on ${paidSourcesLabel(plan)}`, included: true },
    { label: 'Instant Slack & Discord alerts', included: p.alerts },
    { label: p.seats > 1 ? `${p.seats} team seats` : 'Team seats', included: p.seats > 1 },
  ];
}

export function PricingTable({ current, renderCta }: { current?: PlanTier; renderCta: (plan: PlanTier) => ReactNode }) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {ORDER.map((plan) => {
        const p = PLANS[plan];
        const featured = plan === 'pro';
        return (
          <div
            key={plan}
            data-plan={plan}
            className={cn(
              'relative flex flex-col rounded-[28px] p-6 sm:p-7',
              featured ? 'bg-ink text-white shadow-lift' : 'bg-panel text-ink shadow-card ring-1 ring-ink/[0.06]',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-2xl font-extrabold tracking-[-0.018em]">{p.name}</h3>
              {current === plan ? (
                <span className="rounded-full bg-lemon px-2.5 py-0.5 text-2xs font-bold text-ink">Current plan</span>
              ) : (
                featured && <span className="rounded-full bg-lemon px-2.5 py-0.5 text-2xs font-bold text-ink">Most popular</span>
              )}
            </div>
            <p className={cn('mt-1 text-sm', featured ? 'text-white/70' : 'text-muted')}>{p.tagline}</p>
            <p className="mt-6 flex items-baseline gap-1.5">
              <span className="font-display text-[56px] font-extrabold leading-none tracking-[-0.034em]">${p.priceMonthly}</span>
              <span className={cn('text-sm font-medium', featured ? 'text-white/70' : 'text-muted')}>/ month</span>
            </p>
            <div className="mt-6">{renderCta(plan)}</div>
            <ul className="mt-7 space-y-3 text-sm">
              {planFeatures(plan).map((f) => (
                <li
                  key={f.label}
                  className={cn('flex items-start gap-2.5', !f.included && (featured ? 'text-white/45' : 'text-faint'))}
                >
                  {f.included ? (
                    <span className={cn('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full', featured ? 'bg-lemon text-ink' : 'bg-ink text-white')}>
                      <Check className="h-2.5 w-2.5" weight="bold" />
                    </span>
                  ) : (
                    <Minus className="mt-0.5 h-4 w-4 shrink-0" weight="bold" />
                  )}
                  {f.label}
                  {!f.included && <span className="sr-only"> (not included)</span>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
