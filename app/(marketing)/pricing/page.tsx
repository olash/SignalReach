import type { Metadata } from 'next';
import Link from 'next/link';
import { PricingTable } from '@/components/pricing-table';
import { buttonClass } from '@/components/ui/button';
import { Faq } from '@/components/marketing/faq';

export const metadata: Metadata = { title: 'Pricing' };

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-5xl px-5 py-16 sm:py-24">
      <div className="mx-auto max-w-xl text-center">
        <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Simple pricing that pays for itself with one client</h1>
        <p className="mt-3 text-[15px] text-muted">Start free with no card. Upgrade when the conversations start turning into revenue.</p>
      </div>
      <div className="mt-12">
        <PricingTable
          renderCta={(plan) => (
            <Link href={plan === 'free' ? '/signup' : `/signup?plan=${plan}`} className={buttonClass(plan === 'pro' ? 'primary' : 'secondary', 'md', 'w-full')}>
              {plan === 'free' ? 'Start free' : `Start with ${plan === 'pro' ? 'Pro' : 'Agency'}`}
            </Link>
          )}
        />
      </div>
      <p className="mt-6 text-center text-xs text-faint">Prices in USD. Cancel any time from Billing; you keep access until the end of the period.</p>
      <div className="mx-auto mt-20 max-w-2xl">
        <Faq />
      </div>
    </div>
  );
}
