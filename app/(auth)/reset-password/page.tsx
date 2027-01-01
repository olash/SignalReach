'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { PASSWORD_HINT, passwordProblem } from '@/lib/password';
import { createClient } from '@/lib/supabase/client';

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password);
    if (problem) return setError(problem);
    setLoading(true);
    setError(null);
    const { error } = await createClient().auth.updateUser({ password });
    setLoading(false);
    if (error) {
      return setError(error.message.includes('session') ? 'Your reset link has expired. Request a new one.' : error.message);
    }
    toast.success('Password updated');
    router.replace('/app');
    router.refresh();
  }

  return (
    <div>
      <h1 className="font-display text-[34px] font-extrabold leading-[1.02] tracking-[-0.027em]">Choose a new password</h1>
      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        <Field label="New password" htmlFor="password" hint={PASSWORD_HINT}>
          <Input id="password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading}>
          Update password
        </Button>
      </form>
    </div>
  );
}
