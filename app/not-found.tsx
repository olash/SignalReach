import Link from 'next/link';
import { LogoMark } from '@/components/logo';
import { buttonClass } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <LogoMark size={32} />
      <h1 className="text-xl font-semibold tracking-tight">Page not found</h1>
      <p className="max-w-sm text-sm text-muted">The page you are looking for doesn&apos;t exist, or you don&apos;t have access to it.</p>
      <Link href="/app" className={buttonClass('secondary', 'md')}>
        Back to SignalReach
      </Link>
    </main>
  );
}
