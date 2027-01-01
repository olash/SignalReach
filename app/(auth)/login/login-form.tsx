'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { GoogleButton, safeNext } from '@/components/auth/oauth';
import { captchaReady, Turnstile } from '@/components/auth/turnstile';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';

export function LoginForm({ next, linkError, confirmed }: { next?: string; linkError?: boolean; confirmed?: boolean }) {
  const router = useRouter();
  const dest = safeNext(next);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(linkError ? 'That link is invalid or has expired. Sign in again.' : null);
  const [loading, setLoading] = useState(false);
  const [magicSent, setMagicSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!captchaReady(captcha)) return setError('Please wait for the security check to finish.');
    setLoading(true);
    setError(null);
    const { error } = await createClient().auth.signInWithPassword({ email: email.trim(), password, options: { captchaToken: captcha ?? undefined } });
    // Each security-check token works once.
    setCaptchaRound((n) => n + 1);
    if (error) {
      setError(error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message);
      setLoading(false);
      return;
    }
    // People who turned on an authenticator app enter its code next.
    const { data: aal } = await createClient().auth.mfa.getAuthenticatorAssuranceLevel();
    router.replace(aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2' ? `/verify?next=${encodeURIComponent(dest)}` : dest);
    router.refresh();
  }

  async function sendMagicLink() {
    if (!email.trim()) return setError('Enter your email first.');
    if (!captchaReady(captcha)) return setError('Please wait for the security check to finish.');
    setLoading(true);
    setError(null);
    const { error } = await createClient().auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(dest)}`, captchaToken: captcha ?? undefined },
    });
    setCaptchaRound((n) => n + 1);
    setLoading(false);
    if (error) return setError(error.message);
    setMagicSent(true);
  }

  if (magicSent) {
    return (
      <div>
        <h1 className="font-display text-[34px] font-extrabold leading-[1.02] tracking-[-0.027em]">Check your email</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">
          We sent a sign-in link to <span className="font-medium text-ink">{email}</span>. It expires in an hour.
        </p>
        <Button variant="ghost" className="mt-6 -ml-3" onClick={() => setMagicSent(false)}>
          Use a password instead
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-display text-[34px] font-extrabold leading-[1.02] tracking-[-0.027em]">Welcome <mark className="hl bg-transparent text-inherit">back</mark></h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">Sign in to see today&apos;s signals.</p>
      <div className="mt-8">
        <GoogleButton next={dest} />
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </Field>
          <Field
            label={
              <span className="flex items-center justify-between">
                Password
                <Link href="/forgot-password" className="text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline">
                  Forgot password?
                </Link>
              </span>
            }
            htmlFor="password"
          >
            <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {confirmed && !error && (
            <p role="status" className="rounded-xl bg-mint px-3.5 py-2.5 text-[13px] font-medium text-ink">
              Your email is confirmed. Sign in to continue.
            </p>
          )}
          <Turnstile action="login" onToken={setCaptcha} resetKey={captchaRound} />
          {error && (
            <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" loading={loading}>
            Sign in
          </Button>
        </form>
        <button type="button" onClick={sendMagicLink} className="mt-4 w-full rounded-full py-2 text-center text-[13px] font-semibold text-muted hover:bg-ink/[0.05] hover:text-ink">
          Email me a sign-in link instead
        </button>
      </div>
      <p className="mt-8 text-center text-[13px] text-muted">
        New to SignalReach?{' '}
        <Link href={`/signup${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-ink underline decoration-lemon decoration-[3px] underline-offset-4 hover:decoration-ink">
          Create an account
        </Link>
      </p>
    </div>
  );
}
