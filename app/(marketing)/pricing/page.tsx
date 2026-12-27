import type { Metadata } from 'next';
import Link from 'next/link';
import { Hl, MarkerNote } from '@/components/brand/scribbles';
import { Faq } from '@/components/marketing/faq';
import { PricingTable } from '@/components/pricing-table';
import { buttonClass } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Pricing' };

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-[1240px] px-5 pb-20 pt-12 sm:pt-20">
      <div className="relative max-w-3xl">
        <h1 className="font-display text-display-lg font-extrabold text-balance">
          Simple pricing that <Hl animate>pays for itself</Hl>
        </h1>
        <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-muted">
          Start free with no card. Upgrade when the conversations start turning into revenue. One client usually covers a year.
        </p>
        <MarkerNote rotate={5} className="absolute -right-4 top-2 hidden text-[26px] xl:block">
          cancel any time
        </MarkerNote>
      </div>
      <div className="mt-14">
        <PricingTable
          renderCta={(plan) => (
            <Link href={plan === 'free' ? '/signup' : `/signup?plan=${plan}`} className={buttonClass(plan === 'pro' ? 'lemon' : 'secondary', 'md', 'w-full')}>
              {plan === 'free' ? 'Start free' : `Start with ${plan === 'pro' ? 'Pro' : 'Agency'}`}
            </Link>
          )}
        />
      </div>
      <p className="mt-6 text-center text-[13px] text-muted">Prices in USD. Cancel any time from Billing; you keep access until the end of the period.</p>
      <div className="mt-24">
        <Faq />
      </div>
    </div>
  );
}
