import { Copy, Sparkles } from 'lucide-react';
import { PlatformIcon } from '@/components/platform-icon';
import { ScoreBadge } from '@/components/score';
import type { Platform } from '@/lib/platforms';
import { cn } from '@/lib/utils';

const ROWS: { platform: Platform; score: number; title: string; meta: string; intent: string }[] = [
  { platform: 'reddit', score: 92, title: 'Looking for a freelance designer to redo our SaaS onboarding, budget ~$3k', meta: 'r/startups · 12m', intent: 'Hiring' },
  { platform: 'twitter', score: 81, title: 'Any recs for a Webflow dev who actually ships on time? Our agency ghosted us', meta: '@mayabuilds · 38m', intent: 'Unhappy with competitor' },
  { platform: 'linkedin', score: 74, title: 'We\'re evaluating tools to monitor brand mentions. What are people using in 2027?', meta: 'Head of Growth · 1h', intent: 'Wants recommendations' },
  { platform: 'hackernews', score: 58, title: 'Ask HN: How do you find your first 10 B2B customers?', meta: 'news.ycombinator.com · 2h', intent: 'Asking how-to' },
];

/** Static, decorative mock of the inbox for the landing page. */
export function ProductPreview() {
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-panel shadow-pop" aria-hidden>
      <div className="flex items-center gap-1.5 border-b border-line bg-subtle/60 px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
        <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
        <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
        <span className="ml-3 text-2xs text-faint">app.signalreach.com / inbox</span>
      </div>
      <div className="grid md:grid-cols-[1.1fr_1fr]">
        <div className="border-b border-line md:border-b-0 md:border-r">
          <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-2xs">
            <span className="rounded-md bg-panel px-2 py-1 font-medium shadow-xs ring-1 ring-line">New · 24</span>
            <span className="px-2 py-1 text-muted">Saved · 6</span>
            <span className="px-2 py-1 text-muted">Replied · 11</span>
          </div>
          {ROWS.map((r, i) => (
            <div key={r.title} className={cn('flex gap-3 border-b border-line px-4 py-3 last:border-b-0', i === 0 && 'bg-accent-soft/50')}>
              <PlatformIcon platform={r.platform} size={18} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-ink">{r.title}</p>
                <p className="mt-0.5 text-2xs text-muted">
                  {r.meta} · {r.intent}
                </p>
              </div>
              <ScoreBadge score={r.score} />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3 p-4">
          <div className="rounded-lg bg-subtle/70 p-3 text-[13px] leading-relaxed text-ink">
            <p className="font-medium">Looking for a freelance designer to redo our SaaS onboarding</p>
            <p className="mt-1 text-muted">Our trial-to-paid is stuck at 4%. We think onboarding is the problem. Budget is around $3k, need it in 3 weeks…</p>
          </div>
          <div className="rounded-lg border border-hot/20 bg-hot-soft/60 px-3 py-2 text-2xs text-hot">
            <span className="font-semibold">92 · Hiring.</span> Explicit budget and timeline for exactly your service.
          </div>
          <div className="rounded-lg border border-line p-3">
            <div className="mb-2 flex items-center gap-1.5 text-2xs font-medium text-accent">
              <Sparkles className="h-3 w-3" /> Draft · Friendly
            </div>
            <p className="text-[13px] leading-relaxed text-ink">
              4% usually means people never reach the &quot;aha&quot; moment. I&apos;d cut the setup to one step and show sample data first. I&apos;ve redone onboarding
              for two B2B tools this year (one went 4% → 9%). Happy to share the teardown if useful.
            </p>
            <div className="mt-3 flex gap-2">
              <span className="inline-flex h-7 items-center gap-1.5 rounded-md bg-ink px-2.5 text-2xs font-medium text-white">
                <Copy className="h-3 w-3" /> Copy &amp; open thread
              </span>
              <span className="inline-flex h-7 items-center rounded-md border border-line px-2.5 text-2xs font-medium">Rewrite</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
