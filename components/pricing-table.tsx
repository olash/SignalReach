import { Check, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { describeInterval, PLANS, type PlanTier } from '@/lib/plans';
import { PLATFORM_META } from '@/lib/platforms';
import { cn } from '@/lib/utils';

const ORDER: PlanTier[] = ['free', 'pro', 'agency'];

export function planFeatures(plan: PlanTier): { label: string; included: boolean }[] {
  const p = PLANS[plan];
  return [
    { label: `${p.workspaces} workspace${p.workspaces === 1 ? '' : 's'}${plan === 'agency' ? ' (one per client)' : ''}`, included: true },
    { label: `${p.keywordsPerWorkspace} keywords per workspace`, included: true },
    { label: `Automatic scans ${describeInterval(p.scanIntervalMinutes)}`, included: true },
    { label: `${p.draftsPerMonth.toLocaleString()} AI reply drafts / month`, included: true },
    { label: p.platforms.length === 5 ? 'All 5 platforms incl. LinkedIn' : p.platforms.map((x) => PLATFORM_META[x].short).join(', '), included: true },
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
              'relative flex flex-col rounded-2xl border bg-panel p-6 shadow-card',
              featured ? 'border-ink/80 ring-1 ring-ink/80' : 'border-line',
            )}
          >
            {featured && (
              <span className="absolute -top-2.5 left-6 rounded-full bg-ink px-2.5 py-0.5 text-2xs font-medium text-white">Most popular</span>
            )}
            <div className="flex items-baseline justify-between">
              <h3 className="text-[15px] font-semibold">{p.name}</h3>
              {current === plan && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-2xs font-medium text-accent">Current plan</span>}
            </div>
            <p className="mt-1 text-[13px] text-muted">{p.tagline}</p>
            <p className="mt-5 flex items-baseline gap-1">
              <span className="text-4xl font-semibold tracking-tight">${p.priceMonthly}</span>
              <span className="text-sm text-muted">/ month</span>
            </p>
            <div className="mt-5">{renderCta(plan)}</div>
            <ul className="mt-6 space-y-2.5 text-[13px]">
              {planFeatures(plan).map((f) => (
                <li key={f.label} className={cn('flex items-start gap-2', !f.included && 'text-faint')}>
                  {f.included ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-hot" /> : <Minus className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                  {f.label}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
