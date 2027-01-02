'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowSquareOut, CheckCircle, Confetti } from '@phosphor-icons/react/ssr';
import { toast } from 'sonner';
import { PageHeader } from '@/components/app/page-header';
import { PricingTable } from '@/components/pricing-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { cancelPlan, openBillingPortal, resumePlan, startCheckout } from '@/lib/actions/billing';
import { PLANS, type PlanTier } from '@/lib/plans';
import { cn } from '@/lib/utils';

const STATUS_LABEL: Record<string, { label: string; tone: 'success' | 'peach' | 'danger' | 'neutral' }> = {
  active: { label: 'Active', tone: 'success' },
  on_trial: { label: 'Trial', tone: 'success' },
  past_due: { label: 'Payment due', tone: 'peach' },
  cancelled: { label: 'Cancelled', tone: 'peach' },
  paused: { label: 'Paused', tone: 'neutral' },
  unpaid: { label: 'Unpaid', tone: 'danger' },
  expired: { label: 'Expired', tone: 'neutral' },
};

const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : null);

export function BillingScreen({
  plan,
  status,
  storedPlan,
  renewsAt,
  endsAt,
  hasSubscription,
  usage,
  limits,
  billingConfigured,
  intent,
  upgraded,
}: {
  plan: PlanTier;
  status: string;
  storedPlan: PlanTier;
  renewsAt: string | null;
  endsAt: string | null;
  hasSubscription: boolean;
  usage: { drafts: number; manualScans: number; searches: number; workspaces: number };
  limits: { drafts: number; manualScans: number; searches: number; workspaces: number };
  billingConfigured: boolean;
  intent: 'pro' | 'agency' | null;
  upgraded: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState<PlanTier | 'portal' | 'cancel' | 'resume' | null>(null);
  const st = STATUS_LABEL[status] ?? { label: status, tone: 'neutral' as const };

  async function checkout(target: 'pro' | 'agency') {
    if (plan !== 'free' && hasSubscription) {
      const up = PLANS[target].priceMonthly > PLANS[plan].priceMonthly;
      const note = up
        ? 'You pay the difference for the rest of this billing period now.'
        : 'The unused part of this billing period is credited to your next invoice.';
      if (!window.confirm(`Switch to ${PLANS[target].name} ($${PLANS[target].priceMonthly}/month)? ${note}`)) return;
    }
    setLoading(target);
    const res = await startCheckout(target);
    if (!res.ok) {
      setLoading(null);
      toast.error(res.error);
      return;
    }
    if ('url' in res.data) {
      window.location.assign(res.data.url);
      return;
    }
    setLoading(null);
    toast.success(`You're now on ${PLANS[target].name}.`);
    router.refresh();
  }

  async function cancel() {
    const until = fmtDate(renewsAt) ?? 'the end of this billing period';
    if (!window.confirm(`Cancel ${PLANS[plan].name}? You keep it until ${until}, then move to Free. You won't be charged again.`)) return;
    setLoading('cancel');
    const res = await cancelPlan();
    setLoading(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Cancelled. You keep ${PLANS[plan].name} until ${fmtDate(res.data.endsAt) ?? until}.`);
    router.refresh();
  }

  async function resume() {
    setLoading('resume');
    const res = await resumePlan();
    setLoading(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`${PLANS[plan].name} will renew as usual.`);
    router.refresh();
  }

  async function portal() {
    setLoading('portal');
    const res = await openBillingPortal();
    if (!res.ok) {
      setLoading(null);
      toast.error(res.error);
      return;
    }
    window.location.assign(res.data.url);
  }

  return (
    <div>
      <PageHeader title="Billing" description="Your plan, usage and invoices." />
      <div className="max-w-6xl space-y-6 px-4 pb-10 sm:px-8">
        {upgraded && (
          <div className="flex items-start gap-3 rounded-2xl bg-mint px-4 py-3 text-[13px]">
            <CheckCircle className="mt-0.5 h-4 w-4" weight="fill" />
            <p>
              <span className="font-bold">Thanks for upgrading.</span> Your plan updates as soon as the payment is confirmed, usually within a few seconds. Refresh if it still shows the old plan.
            </p>
          </div>
        )}
        {intent && plan === 'free' && !upgraded && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-lemon px-4 py-3">
            <p className="flex items-center gap-2 text-[13px]">
              <Confetti className="h-4 w-4" weight="fill" /> Your workspace is ready. Finish upgrading to {PLANS[intent].name} to unlock everything.
            </p>
            <Button size="sm" variant="accent" onClick={() => checkout(intent)} loading={loading === intent} disabled={!billingConfigured}>
              Continue to checkout
            </Button>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-[1fr_1.2fr]">
          <Card>
            <CardHeader title="Current plan" />
            <CardBody>
              <div className="flex items-baseline gap-2">
                <p className="font-display text-[34px] font-extrabold leading-none tracking-[-0.027em]">{PLANS[plan].name}</p>
                {storedPlan !== 'free' && <Badge tone={st.tone}>{st.label}</Badge>}
              </div>
              <p className="mt-1 text-[13px] text-muted">
                {plan === 'free'
                  ? storedPlan !== 'free'
                    ? `Your ${PLANS[storedPlan].name} subscription has ended.`
                    : 'Free forever. Upgrade any time.'
                  : status === 'cancelled' && endsAt
                    ? `Cancelled. You keep ${PLANS[plan].name} until ${fmtDate(endsAt)}.`
                    : renewsAt
                      ? `$${PLANS[plan].priceMonthly}/month · renews ${fmtDate(renewsAt)}`
                      : `$${PLANS[plan].priceMonthly}/month`}
              </p>
              {status === 'past_due' && <p className="mt-2 rounded-xl bg-peach-soft px-3 py-2 text-[13px] font-medium text-ink">Your last payment failed. Update your card to keep your plan.</p>}
              {hasSubscription && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {plan !== 'free' && status === 'cancelled' && (
                    <Button size="sm" variant="lemon" onClick={resume} loading={loading === 'resume'} disabled={!billingConfigured} data-testid="resume-plan">
                      Resume {PLANS[plan].name}
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={portal} loading={loading === 'portal'} disabled={!billingConfigured}>
                    Manage subscription &amp; invoices <ArrowSquareOut className="h-4 w-4" weight="bold" />
                  </Button>
                </div>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Usage this month" description="Resets on the 1st (UTC)." />
            <CardBody className="space-y-4">
              <Meter label="AI reply drafts" used={usage.drafts} limit={limits.drafts} />
              <Meter label="Manual scans" used={usage.manualScans} limit={limits.manualScans} />
              <Meter label="Searches on paid sources (Reddit, X, LinkedIn, YouTube, jobs, news)" used={usage.searches} limit={limits.searches} />
              <Meter label="Workspaces" used={usage.workspaces} limit={limits.workspaces} />
            </CardBody>
          </Card>
        </div>

        <div>
          <h2 className="mb-4 font-display text-[22px] font-extrabold tracking-[-0.018em]">Plans</h2>
          <PricingTable
            current={plan}
            renderCta={(tier) =>
              tier === plan ? (
                <Button variant="secondary" className="w-full" disabled>
                  Current plan
                </Button>
              ) : tier === 'free' ? (
                hasSubscription && plan !== 'free' ? (
                  status === 'cancelled' ? (
                    <Button variant="ghost" className="w-full" disabled>
                      {endsAt ? `Free from ${fmtDate(endsAt)}` : 'Free when your plan ends'}
                    </Button>
                  ) : (
                    <Button variant="ghost" className="w-full" onClick={cancel} loading={loading === 'cancel'} disabled={!billingConfigured} data-testid="cancel-plan">
                      Cancel plan
                    </Button>
                  )
                ) : (
                  <Button variant="ghost" className="w-full" disabled>
                    Free
                  </Button>
                )
              ) : plan !== 'free' && hasSubscription ? (
                <Button
                  variant={tier === 'pro' ? 'lemon' : 'primary'}
                  className="w-full"
                  onClick={() => checkout(tier)}
                  loading={loading === tier}
                  disabled={!billingConfigured || status === 'cancelled'}
                  data-testid={`switch-${tier}`}
                >
                  Switch to {PLANS[tier].name}
                </Button>
              ) : (
                <Button
                  variant={tier === 'pro' ? 'lemon' : 'primary'}
                  className="w-full"
                  onClick={() => checkout(tier)}
                  loading={loading === tier}
                  disabled={!billingConfigured}
                  data-testid={`upgrade-${tier}`}
                >
                  Upgrade to {PLANS[tier].name}
                </Button>
              )
            }
          />
          {!billingConfigured && <p className="mt-3 text-center text-xs text-muted">Upgrades aren&apos;t open yet. Everything on Free keeps working in the meantime.</p>}
        </div>
      </div>
    </div>
  );
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pctUsed = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <div>
      <div className="flex justify-between text-[13px]">
        <span className="font-semibold">{label}</span>
        <span className="tabular-nums text-muted">
          {used.toLocaleString()} / {limit.toLocaleString()}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/[0.07]" role="progressbar" aria-label={label} aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit}>
        <div className={cn('h-full rounded-full', pctUsed >= 90 ? 'bg-danger' : 'bg-ink')} style={{ width: `${pctUsed}%` }} />
      </div>
    </div>
  );
}
