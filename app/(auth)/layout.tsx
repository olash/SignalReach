import Link from 'next/link';
import { Logo } from '@/components/logo';
import { PlatformIcon } from '@/components/platform-icon';
import { ScoreBadge } from '@/components/score';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <Link href="/" aria-label="SignalReach home" className="self-start">
          <Logo />
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">{children}</div>
        </div>
        <p className="text-center text-2xs text-faint">By continuing you agree to use SignalReach responsibly and follow each platform&apos;s rules.</p>
      </div>
      <aside className="relative hidden overflow-hidden border-l border-line bg-ink lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgb(var(--accent)/0.35),transparent_55%)]" />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <p className="max-w-sm text-balance text-2xl font-semibold leading-snug tracking-tight">
            &ldquo;Three of my last five clients came from threads SignalReach found before anyone else replied.&rdquo;
          </p>
          <div className="space-y-2.5">
            {[
              { p: 'reddit' as const, s: 94, t: 'Need a Shopify dev to fix checkout, paying well' },
              { p: 'twitter' as const, s: 86, t: 'Who do you use for B2B landing pages? Ours converts at 0.8%' },
              { p: 'bluesky' as const, s: 71, t: 'Is there a tool that watches Reddit for leads?' },
            ].map((r) => (
              <div key={r.t} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur">
                <PlatformIcon platform={r.p} size={18} />
                <span className="min-w-0 flex-1 truncate text-[13px] text-white/90">{r.t}</span>
                <ScoreBadge score={r.s} />
              </div>
            ))}
            <p className="pt-3 text-xs text-white/50">Freelance product designer, using SignalReach since beta</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
