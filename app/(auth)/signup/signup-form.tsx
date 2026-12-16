'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { GoogleButton, safeNext } from '@/components/auth/oauth';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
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

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setError('Use at least 8 characters for your password.');
    setLoading(true);
    setError(null);
    const { data, error } = await createClient().auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { full_name: name.trim() },
        emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(dest)}`,
      },
    });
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
        <h1 className="text-2xl font-semibold tracking-tight">Confirm your email</h1>
        <p className="mt-2 text-sm text-muted">
          We sent a confirmation link to <span className="font-medium text-ink">{email}</span>. Click it to finish setting up your workspace.
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Start finding warm leads</h1>
      <p className="mt-1.5 text-sm text-muted">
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
          <Field label="Password" htmlFor="password" hint="At least 8 characters.">
            <Input id="password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">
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
        <Link href="/login" className="font-medium text-ink hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
