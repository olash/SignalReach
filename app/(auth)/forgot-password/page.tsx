import type { Metadata } from 'next';
import { ForgotPasswordForm } from './forgot-password-form';

export const metadata: Metadata = { title: 'Reset password' };

// ?error=browser is set by /auth/callback when a reset link is opened in another browser than
// the one that asked for it.
export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <ForgotPasswordForm browserError={error === 'browser'} />;
}
