import type { Metadata } from 'next';
import Link from 'next/link';
import { Contact, Country, LegalPage, Operator, Section } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'The agreement between you and SignalReach: accounts, acceptable use, plans, payment, liability and cancelling.',
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={
        <p>
          These terms are the agreement between you and <Operator /> (<Country />), &ldquo;we&rdquo; below, for using SignalReach. By creating an account you
          accept them. If you use SignalReach for a company, you accept them for that company.
        </p>
      }
    >
      <Section title="What SignalReach does">
        <p>
          SignalReach searches public posts for the keywords you choose, scores how likely each one is to be a buyer, and helps you write a reply or
          message. It never posts, comments or sends messages for you: you decide what to send, where and to whom.
        </p>
      </Section>

      <Section title="Your account">
        <ul>
          <li>You must be at least 16 and give accurate details. Keep your password private; you&apos;re responsible for what happens in your account.</li>
          <li>One free account per person. You&apos;re responsible for the people you invite to your workspaces and what they do there.</li>
          <li>Tell us at <Contact /> if you think someone else has got into your account.</li>
        </ul>
      </Section>

      <Section title="Acceptable use">
        <p>When you use SignalReach, you agree not to:</p>
        <ul>
          <li>send spam, mass unsolicited messages or anything misleading, abusive or harassing;</li>
          <li>break the rules of the platforms where you reply (Reddit, X, LinkedIn, Hacker News, Bluesky, YouTube and others) or the laws on marketing messages where you and the recipient are;</li>
          <li>collect, sell or publish the posts or personal details you find here, or use them for anything other than answering the people who wrote them;</li>
          <li>get around plan limits, share accounts to avoid paying, or open accounts to collect free searches;</li>
          <li>probe, overload, copy or reverse engineer SignalReach, or access it through automated means other than the ones we provide.</li>
        </ul>
        <p>We may suspend or close accounts that do, and we&apos;ll tell you why unless the law or security stops us.</p>
      </Section>

      <Section title="Plans, searches and sources">
        <ul>
          <li>
            Each plan includes a monthly allowance of searches, set out on the <Link href="/pricing">pricing page</Link>. When it runs out, the paid sources
            pause until the 1st of the next month.
          </li>
          <li>
            SignalReach depends on third-party sources that can change, slow down or stop without notice. Sources marked beta may change or be removed. We
            don&apos;t guarantee any number or quality of leads, or that every relevant post will be found.
          </li>
          <li>Drafts and scores are written by AI and can be wrong. Read every draft before you send it.</li>
        </ul>
      </Section>

      <Section title="Payment">
        <ul>
          <li>
            Paid plans are monthly subscriptions sold by Polar (polar.sh), our merchant of record, which charges you, handles tax and sends invoices. Their
            terms apply to the payment itself.
          </li>
          <li>Subscriptions renew each month until you cancel. You can cancel any time from Billing; you keep your plan until the end of the paid month.</li>
          <li>We may change prices with at least 30 days&apos; notice by email; the new price applies from your next renewal after that.</li>
          <li>
            Refunds follow our <Link href="/refunds">Refund Policy</Link>.
          </li>
        </ul>
      </Section>

      <Section title="Your content">
        <p>
          You own what you put into SignalReach: your offer details, keywords, notes and drafts. You let us store and process it, including with the providers
          listed in our <Link href="/privacy">Privacy Policy</Link>, only to run the service for you. The public posts we find belong to their authors.
        </p>
      </Section>

      <Section title="Availability and changes">
        <p>
          We work to keep SignalReach running and your data safe, but we provide it &ldquo;as is&rdquo;, without a promise that it will always be available or
          error-free. We may improve or change features; if a change takes away something important from a paid plan, we&apos;ll tell you first and you can
          cancel.
        </p>
      </Section>

      <Section title="Liability">
        <p>
          As far as the law allows, we aren&apos;t liable for indirect or consequential losses, such as lost profits, lost deals or lost data, and our total
          liability to you for any claim is limited to what you paid us in the 12 months before it. Nothing in these terms limits liability that the law
          doesn&apos;t allow to be limited, or rights you have as a consumer that can&apos;t be waived.
        </p>
      </Section>

      <Section title="Ending the agreement">
        <p>
          You can stop using SignalReach and delete your account at any time in Settings &rarr; Account. We may end your access for a serious or repeated
          breach of these terms. Sections on liability, your content and governing law continue after the agreement ends.
        </p>
      </Section>

      <Section title="Governing law and changes">
        <p>
          These terms are governed by the laws of <Country />, and disputes go to its courts, unless the law where you live as a consumer gives you the right
          to bring them there. If we change these terms in a way that matters, we&apos;ll update the date above and email account owners at least 14 days
          before the change applies. Questions go to <Contact />.
        </p>
      </Section>
    </LegalPage>
  );
}
