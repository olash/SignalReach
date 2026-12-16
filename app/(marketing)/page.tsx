import Link from 'next/link';
import { ArrowRight, Bell, Briefcase, Building2, Filter, Gauge, MessageSquareText, Rocket, ScanSearch, ShieldCheck, Users } from 'lucide-react';
import { Faq } from '@/components/marketing/faq';
import { ProductPreview } from '@/components/marketing/product-preview';
import { PlatformIcon } from '@/components/platform-icon';
import { PricingTable } from '@/components/pricing-table';
import { buttonClass } from '@/components/ui/button';
import { PLATFORMS, PLATFORM_META } from '@/lib/platforms';

const STEPS = [
  { icon: ScanSearch, title: 'Tell it what you sell', body: 'Paste your website. SignalReach reads it, writes your offer profile and suggests the phrases buyers actually use.' },
  { icon: Gauge, title: 'Get a scored inbox', body: 'Posts from five networks land in one inbox, scored 0–100 for buying intent with a reason you can check.' },
  { icon: MessageSquareText, title: 'Reply in your voice', body: 'One click drafts a helpful, platform-native reply. Edit it, copy it, post it. Then track it to won.' },
];

const FEATURES = [
  { icon: Filter, title: 'Noise filters that work', body: 'Negative keywords, excluded subreddits and a minimum score keep job-board spam and self-promo out.' },
  { icon: Bell, title: 'Instant alerts', body: 'Hot leads go to Slack or Discord the moment they are found. A daily email digest catches the rest.' },
  { icon: Rocket, title: 'Pipeline, not just a feed', body: 'Move conversations from saved to replied to won on a board, so you can see what actually converts.' },
  { icon: ShieldCheck, title: 'Safe by design', body: 'Nothing is posted for you. Drafts disclose when you mention your own product. No account bans.' },
];

const PERSONAS = [
  { icon: Briefcase, title: 'Freelancers', body: 'Find people hiring for your exact skill before the job hits a marketplace and 80 proposals pile up.' },
  { icon: Building2, title: 'Agencies', body: 'A workspace per client, each with its own voice. Prove value with a pipeline you can screenshot.' },
  { icon: Users, title: 'SaaS founders', body: 'Catch "what tool do you use for…" threads and frustrated competitor users while they are still deciding.' },
];

export default function Landing() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-x-0 -top-40 h-[480px] bg-[radial-gradient(ellipse_at_center,rgb(var(--accent)/0.10),transparent_60%)]" />
        <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-16 sm:pt-24">
          <div className="mx-auto max-w-3xl text-center">
            <Link href="/pricing" className="inline-flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1 text-2xs font-medium text-muted shadow-xs hover:text-ink">
              <span className="h-1.5 w-1.5 rounded-full bg-hot" /> Now with LinkedIn and Bluesky
              <ArrowRight className="h-3 w-3" />
            </Link>
            <h1 className="mt-6 text-balance text-4xl font-semibold tracking-tight text-ink sm:text-6xl">
              Find buyers who are already asking for you
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-balance text-[17px] leading-relaxed text-muted">
              SignalReach watches Reddit, X, LinkedIn, Hacker News and Bluesky for people asking for what you sell, scores their intent with AI and
              drafts a reply that sounds like you.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link href="/signup" className={buttonClass('primary', 'lg')}>
                Start free <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="#how" className={buttonClass('secondary', 'lg')}>
                See how it works
              </Link>
            </div>
            <p className="mt-3 text-xs text-faint">Free plan · no card · set up in about 2 minutes</p>
          </div>
          <div className="mx-auto mt-14 max-w-5xl">
            <ProductPreview />
          </div>
        </div>
      </section>

      <section id="platforms" className="scroll-mt-20 border-y border-line bg-panel">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-10 gap-y-4 px-5 py-8">
          <span className="text-xs font-medium uppercase tracking-wider text-faint">Listening on</span>
          {PLATFORMS.map((p) => (
            <span key={p} className="inline-flex items-center gap-2 text-sm font-medium text-ink">
              <PlatformIcon platform={p} size={20} />
              {PLATFORM_META[p].label}
              {PLATFORM_META[p].beta && <span className="rounded bg-subtle px-1.5 py-0.5 text-2xs font-medium text-muted">Beta</span>}
            </span>
          ))}
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20 sm:py-28">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">How it works</p>
          <h2 className="mt-2 text-balance text-3xl font-semibold tracking-tight">From &quot;someone online needs this&quot; to a booked call, in three steps</h2>
        </div>
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.title} className="rounded-2xl border border-line bg-panel p-6 shadow-card">
              <div className="flex items-center justify-between">
                <s.icon className="h-5 w-5 text-accent" />
                <span className="font-mono text-xs text-faint">0{i + 1}</span>
              </div>
              <h3 className="mt-5 text-[15px] font-semibold">{s.title}</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-muted">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-ink text-white">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:py-24">
          <h2 className="max-w-xl text-balance text-3xl font-semibold tracking-tight">Built for people who sell their expertise</h2>
          <div className="mt-10 grid gap-8 md:grid-cols-3">
            {PERSONAS.map((p) => (
              <div key={p.title}>
                <p.icon className="h-5 w-5 text-white/60" />
                <h3 className="mt-4 text-[15px] font-semibold">{p.title}</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-white/60">{p.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
        <div className="grid gap-x-10 gap-y-10 md:grid-cols-2">
          {FEATURES.map((f) => (
            <div key={f.title} className="flex gap-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-panel shadow-xs">
                <f.icon className="h-4 w-4 text-ink" />
              </div>
              <div>
                <h3 className="text-[15px] font-semibold">{f.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{f.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t border-line bg-panel/60">
        <div className="mx-auto max-w-5xl px-5 py-20 sm:py-24">
          <h2 className="text-center text-3xl font-semibold tracking-tight">Pricing</h2>
          <p className="mt-2 text-center text-sm text-muted">Start free. Upgrade when it starts paying for itself.</p>
          <div className="mt-10">
            <PricingTable
              renderCta={(plan) => (
                <Link href={plan === 'free' ? '/signup' : `/signup?plan=${plan}`} className={buttonClass(plan === 'pro' ? 'primary' : 'secondary', 'md', 'w-full')}>
                  {plan === 'free' ? 'Start free' : 'Get started'}
                </Link>
              )}
            />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-2xl px-5 py-20">
        <Faq />
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-24">
        <div className="flex flex-col items-center gap-5 rounded-3xl border border-line bg-panel px-6 py-14 text-center shadow-card">
          <h2 className="max-w-xl text-balance text-3xl font-semibold tracking-tight">Your next client is posting about it right now</h2>
          <Link href="/signup" className={buttonClass('primary', 'lg')}>
            Start listening free <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </>
  );
}
