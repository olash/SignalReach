import Link from 'next/link';
import { Logo } from '@/components/logo';
import { buttonClass } from '@/components/ui/button';
import { getSession } from '@/lib/auth';

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const { user } = await getSession();
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-40 border-b border-line/70 bg-canvas/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
          <Link href="/" aria-label="SignalReach home">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-6 text-[13px] text-muted sm:flex">
            <Link href="/#how" className="hover:text-ink">How it works</Link>
            <Link href="/#platforms" className="hover:text-ink">Platforms</Link>
            <Link href="/pricing" className="hover:text-ink">Pricing</Link>
            <Link href="/#faq" className="hover:text-ink">FAQ</Link>
          </nav>
          <div className="flex items-center gap-2">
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
      <main className="flex-1">{children}</main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-[13px] text-muted sm:flex-row sm:items-center sm:justify-between">
          <Logo className="text-sm" />
          <div className="flex gap-5">
            <Link href="/pricing" className="hover:text-ink">Pricing</Link>
            <Link href="/login" className="hover:text-ink">Sign in</Link>
            <a href="mailto:hello@signalreach.app" className="hover:text-ink">Contact</a>
          </div>
          <p className="text-faint">© {new Date().getFullYear()} SignalReach</p>
        </div>
      </footer>
    </div>
  );
}
