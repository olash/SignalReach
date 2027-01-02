import type { Metadata } from 'next';
import Link from 'next/link';
import { Contact, Country, LegalPage, Operator, Section } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'What SignalReach collects, why, who processes it, how long it is kept and how to delete it.',
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={
        <p>
          SignalReach is run by <Operator /> (<Country />), &ldquo;we&rdquo; below. This page explains what we collect when you use SignalReach, why, who
          helps us process it, how long we keep it and what you can ask us to do with it. We don&apos;t sell personal data and we don&apos;t use
          advertising or tracking cookies.
        </p>
      }
    >
      <Section title="What we collect from you">
        <ul>
          <li>
            <strong>Your account:</strong> your name, email address and a hashed password (or, if you sign in with Google, your name, email and profile
            picture from Google). If you turn on two-step sign-in, the authenticator details needed to check your codes.
          </li>
          <li>
            <strong>Your workspaces:</strong> what you type in and what we read from the website you give us: your offer, ideal customer, competitors,
            keywords, reply tone and signature, alert settings (including any Slack or Discord webhook address you add) and the email addresses of people you
            invite.
          </li>
          <li>
            <strong>What you do in the app:</strong> which signals you save, dismiss or reply to, your notes, the drafts you generate, and scan and usage
            counts (so we can apply your plan&apos;s limits).
          </li>
          <li>
            <strong>Billing:</strong> your plan, renewal dates and the customer and subscription references from Lemon Squeezy. We never see or store your
            card details.
          </li>
          <li>
            <strong>Technical logs:</strong> our hosting and sign-in providers log IP addresses, browser details and requests to keep the service secure and
            working. We also keep short-lived counters (deleted within 2 days) to stop abuse.
          </li>
        </ul>
      </Section>

      <Section title="Public posts we find for you">
        <p>
          SignalReach searches public posts on Reddit, X, LinkedIn, Hacker News, Bluesky, YouTube, LinkedIn Jobs and Google News for the keywords you set.
          When a post matches, we store what you need to judge and answer it: the text, the link, when it was posted, the community it was posted in, and the
          author&apos;s public name, handle and profile link. We only show these posts to members of the workspace that found them. We never post or send
          anything for you.
        </p>
        <p>
          If you wrote a post that appears in SignalReach and want it removed, write to <Contact /> with the link and we&apos;ll delete it. We process these
          posts on the basis of our users&apos; legitimate interest in finding and answering people who ask publicly for what they offer.
        </p>
      </Section>

      <Section title="Why we use it">
        <ul>
          <li>To run SignalReach: find and score posts, write drafts, send the alerts and digests you turn on, and apply your plan.</li>
          <li>To take payments and keep the records tax law requires (through Lemon Squeezy).</li>
          <li>To keep the service secure, stop abuse and fix problems.</li>
          <li>To email you about your account, billing and important changes. We don&apos;t send marketing email without your consent.</li>
        </ul>
        <p>
          Where the GDPR or similar laws apply, we rely on our contract with you for the first two, our legitimate interests for security and service
          email, and your consent where we ask for it.
        </p>
      </Section>

      <Section title="Who processes it for us">
        <ul>
          <li>
            <strong>Supabase:</strong> database and sign-in, hosted in the EU (Ireland).
          </li>
          <li>
            <strong>Vercel:</strong> hosting; the app&apos;s servers run in the EU (Dublin).
          </li>
          <li>
            <strong>Google (Gemini API):</strong> the AI that reads your website and offer, plans searches, scores posts and writes drafts.
          </li>
          <li>
            <strong>Resend:</strong> sends our emails (sign-in links, digests and alerts).
          </li>
          <li>
            <strong>Lemon Squeezy:</strong> sells the subscriptions as the merchant of record and handles payments, tax and invoices under its own privacy
            policy.
          </li>
          <li>
            <strong>Cloudflare Turnstile:</strong> checks the sign-up and sign-in forms for bots.
          </li>
          <li>
            <strong>Search providers</strong> (ScrapeCreators, SocialData, LurkAPI, and the public Bluesky and Hacker News search): receive the search terms
            built from your keywords, such as phrases, job titles and community names, and return public posts. They don&apos;t receive your account details.
          </li>
          <li>
            <strong>Slack or Discord:</strong> only if you add a webhook, we send matching signals there.
          </li>
        </ul>
        <p>
          Some of these providers process data outside your country, including in the United States. Where the law requires it, those transfers rely on the
          provider&apos;s standard contractual clauses or an equivalent safeguard.
        </p>
      </Section>

      <Section title="How long we keep it">
        <ul>
          <li>Your account, workspaces, signals and drafts: for as long as your account exists.</li>
          <li>
            When you delete your account (Settings &rarr; Account), we delete it together with your workspaces, keywords, signals, drafts and usage records.
            Copies in backups disappear as the backups expire.
          </li>
          <li>Search results we cache to avoid paying twice for the same search: a few hours at most.</li>
          <li>Billing records held by Lemon Squeezy: as long as tax law requires.</li>
        </ul>
      </Section>

      <Section title="Cookies">
        <p>
          We use only the cookies needed to keep you signed in and to protect sign-in. There are no analytics or advertising cookies, so there is nothing to
          accept or decline.
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          You can see and change most of your data in the app, and delete your account at any time in Settings &rarr; Account. You can also ask us for a copy
          of your data, to correct or delete it, to restrict or object to how we use it, or to move it elsewhere: write to <Contact /> from your account&apos;s
          email address and we&apos;ll answer within 30 days. If you think we&apos;ve handled your data badly, you can complain to your local data protection
          authority.
        </p>
      </Section>

      <Section title="Children">
        <p>SignalReach is a tool for businesses and isn&apos;t meant for anyone under 16.</p>
      </Section>

      <Section title="Changes and contact">
        <p>
          If we change this policy in a way that matters, we&apos;ll update the date at the top and email account owners before it takes effect. Questions go
          to <Contact />. See also the <Link href="/terms">Terms of Service</Link>.
        </p>
      </Section>
    </LegalPage>
  );
}
