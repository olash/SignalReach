import Link from 'next/link';
import {
  ArrowRight,
  BellRinging,
  Briefcase,
  Buildings,
  Check,
  Copy,
  Funnel,
  Globe,
  HandPalm,
  Kanban,
  RocketLaunch,
} from '@phosphor-icons/react/ssr';
import { Hl, MarkerNote, ScribbleArrow, Squiggle } from '@/components/brand/scribbles';
import { ConversationBoard } from '@/components/marketing/board';
import { Faq } from '@/components/marketing/faq';
import { PlatformIcon } from '@/components/platform-icon';
import { PricingTable } from '@/components/pricing-table';
import { IntentChip, ScoreBadge } from '@/components/score';
import { buttonClass } from '@/components/ui/button';
import type { Intent } from '@/lib/ai/types';
import { automaticScans } from '@/lib/plans';
import { PLATFORMS, PLATFORM_META } from '@/lib/platforms';
import { cn } from '@/lib/utils';

const SIGNALS: { intent: Intent; tone: 'lemon' | 'mint' | 'sky' | 'peach' | 'lilac'; quote: [string, string, string] }[] = [
  { intent: 'buying', tone: 'lemon', quote: ['“', 'Happy to pay', ' for anything that does this properly.”'] },
  { intent: 'hiring', tone: 'mint', quote: ['“', 'Looking for a contractor', ' who can start next week.”'] },
  { intent: 'recommendation', tone: 'sky', quote: ['“', 'What do you all use', ' for client onboarding?”'] },
  { intent: 'competitor_pain', tone: 'peach', quote: ['“', 'Our current tool keeps breaking.', ' Thinking of switching.”'] },
  { intent: 'question', tone: 'lilac', quote: ['“', 'How do you even start', ' with cold outreach?”'] },
];

const PERSONAS = [
  {
    icon: Briefcase,
    title: 'Freelancers',
    bg: 'bg-peach',
    body: 'Catch people hiring for your exact skill before the job hits a marketplace and eighty proposals pile up.',
    catch: ['“', 'need a Webflow dev for a 2-week sprint', '”'],
  },
  {
    icon: Buildings,
    title: 'Agencies',
    bg: 'bg-sky',
    body: 'A workspace per client, each with its own voice and keywords. Show clients a pipeline, not a spreadsheet.',
    catch: ['“', 'our agency ghosted us mid-project', '”'],
  },
  {
    icon: RocketLaunch,
    title: 'SaaS founders',
    bg: 'bg-mint',
    body: 'Find “what do you use for…” threads and frustrated competitor users while they are still deciding.',
    catch: ['“', 'any alternative that isn’t $200 a month?', '”'],
  },
];

const PROMISES = [
  { icon: HandPalm, title: 'Nothing is posted for you', body: 'You read, edit and post every reply yourself. No bots, no bans.' },
  { icon: Funnel, title: 'Noise stays out', body: 'Negative keywords, excluded communities and a minimum score filter job boards and self-promo.' },
  { icon: BellRinging, title: 'Hot leads find you', body: 'Slack or Discord alerts the moment something scores high, plus a daily email digest.' },
  { icon: Kanban, title: 'A pipeline, not a feed', body: 'Move conversations from saved to replied to won, and see which replies turn into work.' },
];

export default function Landing() {
  return (
    <>
      {/* ——— Hero ——— */}
      <section className="relative">
        <div className="mx-auto max-w-[1240px] px-5 pb-10 pt-10 sm:pt-16">
          <div className="grid items-end gap-10 lg:grid-cols-[1fr_300px]">
            <div>
              <h1 className="max-w-[15ch] font-display text-display-lg font-extrabold text-ink text-balance">
                Find buyers who are <Hl animate>already asking for you</Hl>
              </h1>
              <p className="mt-6 max-w-[56ch] text-[17px] leading-relaxed text-muted sm:text-lg">
                SignalReach reads Reddit, X, LinkedIn, Hacker News, Bluesky and YouTube for people ready to buy, hire or switch. It highlights the
                line that matters, scores it, and helps you reply while the thread is still warm.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link href="/signup" className={buttonClass('primary', 'lg')}>
                  Start free <ArrowRight className="h-4 w-4" weight="bold" />
                </Link>
                <Link href="#board" className={buttonClass('secondary', 'lg')}>
                  See what it finds
                </Link>
              </div>
              <p className="mt-4 text-[13px] text-muted">Free plan · no card · about two minutes to set up</p>
            </div>
            <div className="relative hidden pb-4 lg:block" aria-hidden>
              <MarkerNote rotate={-6} className="text-[28px] leading-[1.05]">
                they&rsquo;re asking.
                <br />
                you answer.
              </MarkerNote>
              <ScribbleArrow variant="down" className="ml-24 mt-2 h-20 w-12 text-ink" />
            </div>
          </div>
        </div>
      </section>

      {/* ——— The board ——— */}
      <section id="board" className="scroll-mt-20 px-3 sm:px-5">
        <div className="relative mx-auto max-w-[1320px] overflow-hidden rounded-[32px] bg-subtle px-4 pb-4 pt-12 dot-grid sm:px-8 sm:pt-14">
          <ConversationBoard />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-canvas via-canvas/70 to-transparent" />
        </div>
      </section>

      {/* ——— Platforms ——— */}
      <section id="platforms" className="scroll-mt-24">
        <div className="mx-auto flex max-w-[1240px] flex-col items-start gap-5 px-5 py-14 md:flex-row md:items-center md:justify-between">
          <p className="font-display text-xl font-bold tracking-[-0.015em]">
            Listening on <Squiggle className="mt-0.5 h-2 w-28 text-ink" />
          </p>
          <ul className="flex flex-wrap gap-2">
            {PLATFORMS.map((p) => (
              <li key={p} className="inline-flex items-center gap-2 rounded-full bg-panel py-1.5 pl-1.5 pr-4 text-sm font-semibold shadow-card ring-1 ring-ink/[0.06]">
                <PlatformIcon platform={p} size={26} className="rounded-full" />
                {PLATFORM_META[p].label}
                {PLATFORM_META[p].beta && <span className="rounded-full bg-lilac px-1.5 text-2xs font-bold">beta</span>}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ——— How it works ——— */}
      <section id="how" className="scroll-mt-20">
        <div className="mx-auto max-w-[1240px] px-5 py-16 sm:py-24">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <h2 className="max-w-[18ch] font-display text-display-md font-extrabold text-balance">
              From &ldquo;someone needs this&rdquo; to a booked call
            </h2>
            <p className="max-w-sm text-[15px] leading-relaxed text-muted">
              {automaticScans()
                ? 'Three steps. The first takes two minutes. After that, SignalReach scans on its own: every 3 days on Free, or daily on Pro and Agency. Anyone can scan in one click.'
                : 'Three steps. The first takes two minutes. After that, one click reads six networks for you.'}
            </p>
          </div>

          <ol className="mt-12 grid gap-4 lg:grid-cols-3">
            <Step n="1" title="Tell it what you sell" bg="bg-lilac" body="Paste your website. SignalReach writes your offer profile and suggests the phrases buyers actually use.">
              <div className="rounded-2xl bg-panel p-3.5 shadow-card">
                <div className="flex items-center gap-2 rounded-xl bg-canvas px-3 py-2 text-[13px] text-muted">
                  <Globe className="h-4 w-4" weight="bold" /> yourstudio.com
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {['onboarding redesign', 'SaaS UX audit', 'Figma to Webflow', 'hire a product designer'].map((k) => (
                    <span key={k} className="rounded-full bg-ink/[0.06] px-2.5 py-1 text-xs font-semibold">
                      {k}
                    </span>
                  ))}
                </div>
              </div>
            </Step>
            <Step n="2" title="It reads the noise for you" bg="bg-mint" body="Posts from six networks, and on Pro job listings and company news, are read against your offer, scored 0–100 and given a reason you can check.">
              <ul className="space-y-1.5 rounded-2xl bg-panel p-3.5 text-[13px] shadow-card">
                <li className="text-faint line-through decoration-ink/40">Hiring! Remote, unpaid internship…</li>
                <li className="text-faint line-through decoration-ink/40">Check out my new course 🚀</li>
                <li className="flex items-center justify-between gap-2">
                  <span>
                    <Hl>Can anyone recommend a designer</Hl> for…
                  </span>
                  <ScoreBadge score={91} />
                </li>
                <li className="text-faint line-through decoration-ink/40">Top 10 tools of 2027 (thread)</li>
              </ul>
            </Step>
            <Step n="3" title="Reply while it’s warm" bg="bg-sky" body="One click drafts a helpful reply in your voice. Edit it, copy it, post it yourself. Then track it to won.">
              <div className="rounded-2xl bg-ink p-3.5 text-white shadow-card">
                <p className="text-[13px] leading-relaxed text-white/85">Happy to help. I’d start by cutting your signup to one step. Here’s a teardown I did…</p>
                <span className="mt-3 inline-flex h-7 items-center gap-1.5 rounded-full bg-lemon px-3 text-xs font-bold text-ink">
                  <Copy className="h-3.5 w-3.5" weight="bold" /> Copy &amp; open thread
                </span>
              </div>
            </Step>
          </ol>
        </div>
      </section>

      {/* ——— Signal vocabulary ——— */}
      <section className="px-3 sm:px-5">
        <div className="mx-auto grid max-w-[1320px] gap-10 rounded-[32px] bg-panel px-6 py-14 shadow-card ring-1 ring-ink/[0.05] sm:px-12 lg:grid-cols-[0.9fr_1.1fr] lg:py-20">
          <div>
            <h2 className="font-display text-display-md font-extrabold text-balance">
              Five kinds of <Hl tone="mint">signal</Hl>, one colour each
            </h2>
            <p className="mt-5 max-w-md text-[15px] leading-relaxed text-muted">
              Every post SignalReach keeps gets an intent, a score out of 100 and a one-line reason. The colours stay the same everywhere in the app,
              so you can scan an inbox in seconds.
            </p>
            <div className="mt-8 hidden items-center gap-3 lg:flex" aria-hidden>
              <MarkerNote rotate={-3}>yellow means reply today</MarkerNote>
              <ScribbleArrow variant="curve" className="h-10 w-20 text-ink" />
            </div>
          </div>
          <ul className="divide-y divide-ink/[0.08]">
            {SIGNALS.map((s) => (
              <li key={s.intent} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:gap-6">
                <IntentChip intent={s.intent} className="w-fit shrink-0 sm:w-[190px] sm:justify-center sm:py-1 sm:text-xs" />
                <p className="text-[17px] leading-snug text-ink sm:text-lg">
                  {s.quote[0]}
                  <Hl tone={s.tone}>{s.quote[1]}</Hl>
                  {s.quote[2]}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ——— Who it's for ——— */}
      <section>
        <div className="mx-auto max-w-[1240px] px-5 py-16 sm:py-24">
          <h2 className="max-w-[20ch] font-display text-display-md font-extrabold text-balance">Made for people who sell what they know</h2>
          <div className="mt-12 grid gap-4 md:grid-cols-3">
            {PERSONAS.map((p) => (
              <article key={p.title} className={cn('flex flex-col rounded-[28px] p-6 sm:p-7', p.bg)}>
                <p.icon className="h-8 w-8" weight="duotone" />
                <h3 className="mt-8 font-display text-2xl font-extrabold tracking-[-0.018em]">{p.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink/80">{p.body}</p>
                <p className="mt-auto pt-8 text-[13px] font-semibold text-ink/65">You&rsquo;d catch</p>
                <p className="mt-1.5 rounded-2xl bg-panel px-4 py-3 text-[15px] font-medium leading-snug shadow-card">
                  {p.catch[0]}
                  <Hl>{p.catch[1]}</Hl>
                  {p.catch[2]}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ——— Promises ——— */}
      <section className="px-3 sm:px-5">
        <div className="mx-auto max-w-[1320px] rounded-[32px] bg-ink px-6 py-14 text-white sm:px-12 lg:py-20">
          <div className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr]">
            <h2 className="font-display text-display-md font-extrabold text-balance">
              Helpful, not <span className="text-lemon">spammy</span>. That&rsquo;s the whole point.
            </h2>
            <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {PROMISES.map((p) => (
                <li key={p.title}>
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-lemon">
                    <p.icon className="h-6 w-6" weight="duotone" />
                  </span>
                  <h3 className="mt-4 text-[17px] font-bold">{p.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-white/65">{p.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ——— Pricing ——— */}
      <section>
        <div className="mx-auto max-w-[1240px] px-5 py-16 sm:py-24">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <h2 className="max-w-[16ch] font-display text-display-md font-extrabold text-balance">
              Pays for itself with <Hl>one client</Hl>
            </h2>
            <p className="max-w-sm text-[15px] leading-relaxed text-muted">Start free with no card. Upgrade when the conversations start turning into work.</p>
          </div>
          <div className="mt-12">
            <PricingTable
              renderCta={(plan) => (
                <Link href={plan === 'free' ? '/signup' : `/signup?plan=${plan}`} className={buttonClass(plan === 'pro' ? 'lemon' : 'secondary', 'md', 'w-full')}>
                  {plan === 'free' ? 'Start free' : 'Get started'}
                </Link>
              )}
            />
          </div>
        </div>
      </section>

      {/* ——— FAQ ——— */}
      <section className="mx-auto max-w-[1240px] px-5 pb-20">
        <Faq />
      </section>

      {/* ——— Closing ——— */}
      <section className="px-3 pb-3 sm:px-5 sm:pb-5">
        <div className="relative mx-auto max-w-[1320px] overflow-hidden rounded-[32px] bg-lemon px-6 py-16 text-center sm:py-24">
          <h2 className="mx-auto max-w-[14ch] font-display text-display-lg font-extrabold text-ink text-balance">Stop scrolling. Start replying.</h2>
          <p className="mx-auto mt-5 max-w-md text-[17px] leading-relaxed text-ink/75">Your next client is posting about it somewhere right now.</p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/signup" className={buttonClass('primary', 'lg')}>
              Start listening free <ArrowRight className="h-4 w-4" weight="bold" />
            </Link>
          </div>
          <ul className="mx-auto mt-8 flex max-w-xl flex-wrap justify-center gap-x-6 gap-y-2 text-[13px] font-semibold text-ink/75">
            {['Free plan forever', 'No card needed', 'Cancel any time'].map((t) => (
              <li key={t} className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4" weight="bold" /> {t}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}

function Step({ n, title, body, bg, children }: { n: string; title: string; body: string; bg: string; children: React.ReactNode }) {
  return (
    <li className={cn('flex flex-col rounded-[28px] p-6 sm:p-7', bg)}>
      <span className="inline-block w-fit -rotate-6 font-marker text-[30px] leading-none" aria-hidden>
        {['first', 'then', 'finally'][Number(n) - 1]}
      </span>
      <h3 className="mt-3 font-display text-2xl font-extrabold tracking-[-0.018em]">
        <span className="sr-only">Step {n}: </span>
        {title}
      </h3>
      <p className="mt-2 text-[15px] leading-relaxed text-ink/80">{body}</p>
      <div className="mt-auto pt-7">{children}</div>
    </li>
  );
}
