'use client';
import Link from 'next/link';
import { useState } from 'react';
import { captchaReady, Turnstile } from '@/components/auth/turnstile';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';

export function ForgotPasswordForm({ browserError }: { browserError?: boolean }) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);
  const [error, setError] = useState<string | null>(
    browserError ? 'Open the reset link in the same browser you requested it from, or send a new link below.' : null,
  );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!captchaReady(captcha)) return setError('Please wait for the security check to finish.');
    setLoading(true);
    setError(null);
    const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${location.origin}/auth/callback?next=/reset-password`,
      captchaToken: captcha ?? undefined,
    });
    setCaptchaRound((n) => n + 1);
    setLoading(false);
    if (error) return setError(error.message);
    setSent(true);
  }

  return (
    <div>
      <h1 className="font-display text-[34px] font-extrabold leading-[1.02] tracking-[-0.027em]">Reset your password</h1>
      {sent ? (
        <p className="mt-3 text-[15px] leading-relaxed text-muted">
          If an account exists for <span className="font-medium text-ink">{email}</span>, a reset link is on its way.
        </p>
      ) : (
        <>
          <p className="mt-2 text-[15px] leading-relaxed text-muted">We&apos;ll email you a link to choose a new one.</p>
          <form onSubmit={onSubmit} className="mt-8 space-y-4">
            <Field label="Email" htmlFor="email">
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Turnstile action="reset" onToken={setCaptcha} resetKey={captchaRound} />
            {error && <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger">{error}</p>}
            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Send reset link
            </Button>
          </form>
        </>
      )}
      <p className="mt-8 text-center text-[13px] text-muted">
        <Link href="/login" className="font-semibold text-ink underline decoration-lemon decoration-[3px] underline-offset-4 hover:decoration-ink">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
