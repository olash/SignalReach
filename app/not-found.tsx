import Link from 'next/link';
import { MarkerNote } from '@/components/brand/scribbles';
import { LogoMark } from '@/components/logo';
import { buttonClass } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="dot-grid flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <LogoMark size={40} />
      <p className="mt-8 font-display text-[120px] font-extrabold leading-none tracking-[-0.045em] sm:text-[168px]">
        4<mark className="hl bg-transparent text-inherit">0</mark>4
      </p>
      <h1 className="mt-2 font-display text-[28px] font-extrabold tracking-[-0.022em]">This thread went quiet</h1>
      <p className="mt-2 max-w-sm text-[15px] text-muted">The page you&apos;re after doesn&apos;t exist, or you don&apos;t have access to it.</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Link href="/app" className={buttonClass('primary', 'md')}>
          Back to your inbox
        </Link>
        <Link href="/" className={buttonClass('ghost', 'md')}>
          Home
        </Link>
      </div>
      <MarkerNote rotate={-4} className="mt-8 text-2xl">
        happens to the best posts
      </MarkerNote>
    </main>
  );
}
