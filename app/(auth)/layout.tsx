import Link from 'next/link';
import { connection } from 'next/server';
import { MarkerNote, ScribbleArrow } from '@/components/brand/scribbles';
import { Logo } from '@/components/logo';
import { CONVOS, ConvoCard } from '@/components/marketing/board';

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // Rendered per request so the page's scripts carry the Content-Security-Policy nonce.
  await connection();
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1fr_1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <Link href="/" aria-label="SignalReach home" className="self-start rounded-lg">
          <Logo size={19} />
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[380px]">{children}</div>
        </div>
        <p className="text-center text-xs text-muted">
          By continuing you agree to the{' '}
          <Link href="/terms" className="font-semibold text-ink underline underline-offset-2">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="font-semibold text-ink underline underline-offset-2">
            Privacy Policy
          </Link>
          , and to follow each platform&apos;s rules.
        </p>
      </div>
      <aside className="relative hidden p-3 lg:block" aria-hidden>
        <div className="relative flex h-full flex-col overflow-hidden rounded-[32px] bg-ink px-12 pb-0 pt-14 text-white">
          <p className="max-w-[16ch] font-display text-[44px] font-extrabold leading-[0.98] tracking-[-0.03em] text-balance">
            People ask for help every minute. <span className="text-lemon">Be the one who answers.</span>
          </p>
          <div className="relative mt-auto">
            <div className="absolute -top-16 right-6 flex items-end gap-1 text-lemon">
              <MarkerNote rotate={-5} className="text-[24px] text-lemon">
                fresh this morning
              </MarkerNote>
              <ScribbleArrow variant="down" className="h-12 w-8 translate-y-6" />
            </div>
            <div className="relative mx-auto h-[360px] max-w-[460px]">
              <ConvoCard c={CONVOS[0]} compact className="absolute left-0 top-10 w-[78%] -rotate-[4deg]" />
              <ConvoCard c={CONVOS[4]} compact className="absolute right-0 top-32 w-[74%] rotate-[3deg]" />
              <ConvoCard c={CONVOS[6]} compact className="absolute left-8 top-[230px] w-[76%] -rotate-1" />
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
