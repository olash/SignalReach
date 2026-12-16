import type { Metadata } from 'next';
import { SignupForm } from './signup-form';

export const metadata: Metadata = { title: 'Create your account' };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ plan?: string; next?: string }> }) {
  const { plan, next } = await searchParams;
  const upgrade = plan === 'pro' || plan === 'agency' ? plan : undefined;
  return <SignupForm plan={upgrade} next={next} />;
}
