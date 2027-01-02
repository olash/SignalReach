import type { Metadata } from 'next';
import Link from 'next/link';
import { Contact, LegalPage, Section } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Refund Policy',
  description: 'Cancel any time, a full refund within 14 days of your first payment, and how to ask.',
};

export default function RefundsPage() {
  return (
    <LegalPage
      title="Refund Policy"
      intro={<p>Short version: cancel whenever you like, and if SignalReach isn&apos;t for you, ask within 14 days of your first payment for your money back.</p>}
    >
      <Section title="Cancelling">
        <p>
          You can cancel a paid plan at any time from Billing &rarr; Manage subscription. You won&apos;t be charged again, and you keep your plan until the end
          of the month you&apos;ve paid for. After that the account moves to the Free plan; your workspaces and signals stay.
        </p>
      </Section>

      <Section title="Refunds">
        <ul>
          <li>
            <strong>First payment:</strong> if you ask within 14 days of your first payment for a plan, we refund it in full.
          </li>
          <li>
            <strong>Renewals:</strong> we don&apos;t refund part-used months, except where the law requires it or where SignalReach didn&apos;t work for a
            large part of that month because of a problem on our side.
          </li>
          <li>
            <strong>Changing plan:</strong> upgrades and downgrades made through Manage subscription are prorated automatically.
          </li>
        </ul>
        <p>If the law where you live gives you more rights, such as a right to withdraw from the purchase, those rights still apply.</p>
      </Section>

      <Section title="How to ask">
        <p>
          Write to <Contact /> from the email address on your account and say which payment you&apos;d like refunded. Refunds are paid by Lemon Squeezy, our
          merchant of record, to the card or account you paid with; how long they take to appear depends on your bank.
        </p>
        <p>
          See also the <Link href="/terms">Terms of Service</Link>.
        </p>
      </Section>
    </LegalPage>
  );
}
