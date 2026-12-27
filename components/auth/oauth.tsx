'use client';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';

/** Google sign-in. Only rendered when NEXT_PUBLIC_AUTH_GOOGLE=1 (the provider must be enabled in Supabase). */
export function GoogleButton({ next }: { next: string }) {
  const [loading, setLoading] = useState(false);
  if (process.env.NEXT_PUBLIC_AUTH_GOOGLE !== '1') return null;
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="lg"
        className="w-full"
        loading={loading}
        onClick={async () => {
          setLoading(true);
          const { error } = await createClient().auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
          });
          if (error) {
            toast.error(error.message);
            setLoading(false);
          }
        }}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
          <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.4-.2-2H12v3.9h6c-.1 1-.8 2.5-2.3 3.5v2.8h3.7c2.1-2 3.2-4.9 3.2-8.2Z" />
          <path fill="#34A853" d="M12 23c3 0 5.6-1 7.4-2.7l-3.7-2.8c-1 .7-2.3 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2v2.9A11 11 0 0 0 12 23Z" />
          <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2a11 11 0 0 0 0 10l3.8-2.9Z" />
          <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2 7l3.8 2.9C6.7 7.3 9.1 5.4 12 5.4Z" />
        </svg>
        Continue with Google
      </Button>
      <div className="my-5 flex items-center gap-3 text-2xs font-semibold uppercase tracking-[0.1em] text-faint">
        <span className="h-px flex-1 bg-ink/10" /> or <span className="h-px flex-1 bg-ink/10" />
      </div>
    </>
  );
}

export function safeNext(next: string | null | undefined, fallback = '/app'): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : fallback;
}
