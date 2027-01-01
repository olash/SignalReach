'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { safeNext } from '@/components/auth/oauth';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';

/** The second sign-in step for people who turned on an authenticator app. */
export function VerifyForm({ next }: { next?: string }) {
  const router = useRouter();
  const dest = safeNext(next);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) return setError('Enter the 6-digit code from your authenticator app.');
    setLoading(true);
    setError(null);
    const supabase = createClient();
    const { data, error: listError } = await supabase.auth.mfa.listFactors();
    const factor = data?.totp.find((f) => f.status === 'verified');
    if (listError || !factor) {
      setLoading(false);
      return setError('We could not find your authenticator. Sign in again.');
    }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: digits });
    if (error) {
      setLoading(false);
      setCode('');
      return setError('That code did not work. Codes change every 30 seconds; try the current one.');
    }
    router.replace(dest);
    router.refresh();
  }

  async function signOut() {
    await createClient().auth.signOut();
    router.replace('/login');
    router.refresh();
  }

  return (
    <div>
      <h1 className="font-display text-[34px] font-extrabold leading-[1.02] tracking-[-0.027em]">Enter your code</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">Open your authenticator app and enter the 6-digit code for SignalReach.</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
        <Field label="Authentication code" htmlFor="code">
          <Input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="123 456"
            className="font-mono tracking-[0.3em]"
          />
        </Field>
        {error && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={loading}>
          Continue
        </Button>
      </form>
      <button type="button" onClick={signOut} className="mt-4 w-full rounded-full py-2 text-center text-[13px] font-semibold text-muted hover:bg-ink/[0.05] hover:text-ink">
        Sign out
      </button>
    </div>
  );
}
