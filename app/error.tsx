'use client';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="max-w-sm text-sm text-muted">An unexpected error occurred. Try again, and if it keeps happening let us know.</p>
      {error.digest && <code className="text-2xs text-faint">ref {error.digest}</code>}
      <Button variant="secondary" onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
