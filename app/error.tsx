'use client';
import { useEffect } from 'react';
import { ArrowsClockwise, Warning } from '@phosphor-icons/react/ssr';
import { Button } from '@/components/ui/button';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-peach">
        <Warning className="h-7 w-7" weight="fill" aria-hidden />
      </span>
      <h1 className="mt-5 font-display text-[28px] font-extrabold tracking-[-0.022em]">Something went sideways</h1>
      <p className="mt-2 max-w-sm text-[15px] text-muted">An unexpected error got in the way. Try again, and if it keeps happening, tell us the reference below.</p>
      {error.digest && <code className="mt-3 rounded-full bg-ink/[0.06] px-3 py-1 font-mono text-xs text-muted">ref {error.digest}</code>}
      <Button className="mt-6" onClick={reset}>
        <ArrowsClockwise className="h-4 w-4" weight="bold" /> Try again
      </Button>
    </main>
  );
}
