'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { GoogleButton, safeNext } from '@/components/auth/oauth';
import { captchaReady, Turnstile } from '@/components/auth/turnstile';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { PASSWORD_HINT, passwordProblem } from '@/lib/password';
import { createClient } from '@/lib/supabase/client';

export function SignupForm({ plan, next }: { plan?: 'pro' | 'agency'; next?: string }) {
  const router = useRouter();
  const dest = safeNext(next, plan ? `/onboarding?plan=${plan}` : '/onboarding');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmSent, setConfirmSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password);
    if (problem) return setError(problem);
    if (!captchaReady(captcha)) return setError('Please wait for the security check to finish.');
    setLoading(true);
    setError(null);
    const { data, error } = await createClient().auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { full_name: name.trim() },
        emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(dest)}`,
        captchaToken: captcha ?? undefined,
      },
    });
    // Each security-check token works once.
    setCaptchaRound((n) => n + 1);
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    if (data.session) {
      router.replace(dest);
      router.refresh();
    } else {
      setConfirmSent(true);
      setLoading(false);
    }
  }

  if (confirmSent) {
    return (
      <div>
        <h1 className="font-display text-[34px] font-extrabold leading-[1.02] tracking-[-0.027em]">Confirm your email</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">
          We sent a confirmation link to <span className="font-medium text-ink">{email}</span>. Click it to finish setting up your workspace.
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-display text-[34px] font-extrabold leading-[1.02] tracking-[-0.027em]">Start finding <mark className="hl bg-transparent text-inherit">warm leads</mark></h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">
        {plan ? `Create your account, set up a workspace, then upgrade to ${plan === 'pro' ? 'Pro' : 'Agency'}.` : 'Free plan. No card needed.'}
      </p>
      <div className="mt-8">
        <GoogleButton next={dest} />
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label="Your name" htmlFor="name">
            <Input id="name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" />
          </Field>
          <Field label="Work email" htmlFor="email">
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </Field>
          <Field label="Password" htmlFor="password" hint={PASSWORD_HINT}>
            <Input id="password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Turnstile action="signup" onToken={setCaptcha} resetKey={captchaRound} />
          {error && (
            <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" loading={loading}>
            Create account
          </Button>
        </form>
      </div>
      <p className="mt-8 text-center text-[13px] text-muted">
        Already have an account?{' '}
        <Link href="/login" className="font-semibold text-ink underline decoration-lemon decoration-[3px] underline-offset-4 hover:decoration-ink">
          Sign in
        </Link>
      </p>
    </div>
  );
}
