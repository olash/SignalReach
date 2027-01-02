import Link from 'next/link';
import { Logo, Wordmark } from '@/components/logo';
import { buttonClass } from '@/components/ui/button';
import { getSession } from '@/lib/auth';

const NAV = [
  { href: '/#how', label: 'How it works' },
  { href: '/#platforms', label: 'Platforms' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/#faq', label: 'FAQ' },
];

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const { user } = await getSession();
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-white">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between gap-4 px-5">
          <Link href="/" aria-label="SignalReach home" className="rounded-lg">
            <Logo size={19} />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-1 rounded-full bg-panel p-1 shadow-card ring-1 ring-ink/[0.06] md:flex">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className="rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-muted transition-colors hover:bg-ink/[0.06] hover:text-ink">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-1.5">
            {user ? (
              <Link href="/app" className={buttonClass('primary', 'sm')}>
                Open app
              </Link>
            ) : (
              <>
                <Link href="/login" className={buttonClass('ghost', 'sm')}>
                  Sign in
                </Link>
                <Link href="/signup" className={buttonClass('primary', 'sm')}>
                  Start free
                </Link>
              </>
            )}
          </div>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="bg-ink text-white">
        <div className="mx-auto max-w-[1240px] px-5 pb-10 pt-16">
          <div className="grid gap-10 sm:grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
            <div>
              <p className="max-w-xs font-display text-2xl font-bold leading-tight tracking-[-0.018em]">
                Find the people already asking. <span className="text-lemon">Reply like a human.</span>
              </p>
            </div>
            <FooterCol title="Product" links={[['How it works', '/#how'], ['Platforms', '/#platforms'], ['Pricing', '/pricing']]} />
            <FooterCol title="Account" links={[['Start free', '/signup'], ['Sign in', '/login'], ['Reset password', '/forgot-password']]} />
            <FooterCol title="Company" links={[...(process.env.NEXT_PUBLIC_CONTACT_EMAIL ? [['Contact', `mailto:${process.env.NEXT_PUBLIC_CONTACT_EMAIL}`] as [string, string]] : []), ['FAQ', '/#faq']]} />
            <FooterCol title="Legal" links={[['Privacy Policy', '/privacy'], ['Terms of Service', '/terms'], ['Refund Policy', '/refunds']]} />
          </div>
          <div className="mt-16 overflow-hidden">
            <Wordmark tone="paper" height={200} className="h-auto w-full max-w-none opacity-[0.96]" />
          </div>
          <div className="mt-6 flex flex-col justify-between gap-2 text-xs text-white/55 sm:flex-row">
            <p>© {new Date().getFullYear()} SignalReach. Nothing is ever posted for you.</p>
            <p>Made for freelancers, agencies and SaaS founders.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <p className="text-sm font-semibold text-white/55">{title}</p>
      <ul className="mt-3 space-y-2 text-sm">
        {links.map(([label, href]) => (
          <li key={label}>
            {href.startsWith('mailto:') ? (
              <a href={href} className="text-white/80 hover:text-lemon">
                {label}
              </a>
            ) : (
              <Link href={href} className="text-white/80 hover:text-lemon">
                {label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
